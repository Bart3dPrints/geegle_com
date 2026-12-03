// Spotlight tutorial engine.
//
// The engine navigates the real shell to each step's destination, waits for the
// registered `data-tutorial` target, brings it into view and measures it. If the
// target never appears it either skips the step or falls back to a centred
// instruction, so a missing element can never break the page.

import { useCallback, useEffect, useRef, useState } from 'react';
import { filterTutorialSteps } from './select';
import { tutorialTargetSelector } from './select';
import type {
  TutorialNavigation,
  TutorialSectionId,
  TutorialStep,
} from './types';

export interface TutorialRun {
  section: TutorialSectionId | 'all';
  steps: TutorialStep[];
  index: number;
}

export interface UseTutorialOptions {
  signedIn: boolean;
  reduceMotion: boolean;
  onNavigate: (navigation: TutorialNavigation | undefined) => void;
  onStepComplete: (step: TutorialStep) => void;
}

const LOCATE_INTERVAL_MS = 60;
const LOCATE_ATTEMPTS = 70;

export function useTutorial({
  signedIn,
  reduceMotion,
  onNavigate,
  onStepComplete,
}: UseTutorialOptions) {
  const [run, setRun] = useState<TutorialRun | null>(null);
  const [rect, setRect] = useState<DOMRect | null>(null);
  const [centered, setCentered] = useState(false);
  const runRef = useRef(run);
  runRef.current = run;
  // A run request survives the registry import; a newer request wins so a
  // quick second click cannot open one tour and start another.
  const startRequest = useRef(0);

  const step = run ? run.steps[run.index] ?? null : null;

  const start = useCallback(
    (section: TutorialSectionId | 'all') => {
      const request = startRequest.current + 1;
      startRequest.current = request;
      // The step registry is only needed once a tour begins. Keeping it out of
      // the eager hook import saves its copy from the entry bundle.
      void import('./registry').then(({ TUTORIAL_STEPS }) => {
        if (startRequest.current !== request) return;
        const steps = filterTutorialSteps(TUTORIAL_STEPS, section, { signedIn });
        if (steps.length === 0) return;
        setRect(null);
        setCentered(false);
        setRun({ section, steps, index: 0 });
      });
    },
    [signedIn],
  );

  const close = useCallback(() => {
    startRequest.current += 1;
    setRun(null);
    setRect(null);
    setCentered(false);
  }, []);

  const advance = useCallback(
    (markCurrent = true) => {
      const current = runRef.current;
      if (!current) return;
      if (markCurrent) onStepComplete(current.steps[current.index]);
      if (current.index + 1 >= current.steps.length) {
        setRun(null);
        setRect(null);
        setCentered(false);
        return;
      }
      setRun({ ...current, index: current.index + 1 });
    },
    [onStepComplete],
  );

  const back = useCallback(() => {
    const current = runRef.current;
    if (!current || current.index === 0) return;
    setRun({ ...current, index: current.index - 1 });
    setRect(null);
    setCentered(false);
  }, []);

  const skip = close;

  // Navigate before searching for the new target.
  useEffect(() => {
    if (!step) return;
    onNavigate(step.navigate);
  }, [step, onNavigate]);

  // Locate, scroll into view and keep the spotlight aligned.
  useEffect(() => {
    if (!step) {
      setRect(null);
      setCentered(false);
      return;
    }
    if (!step.target) {
      setRect(null);
      setCentered(true);
      return;
    }

    let cancelled = false;
    let attempts = 0;
    let timer = 0;
    let scrolled = false;

    const findVisible = (): HTMLElement | null => {
      const matches = Array.from(
        document.querySelectorAll<HTMLElement>(tutorialTargetSelector(step.target)),
      );
      for (const element of matches) {
        const box = element.getBoundingClientRect();
        const style = window.getComputedStyle(element);
        if (
          box.width > 0 &&
          box.height > 0 &&
          style.visibility !== 'hidden' &&
          style.display !== 'none'
        ) {
          return element;
        }
      }
      return null;
    };

    const measure = (): HTMLElement | null => {
      const element = findVisible();
      if (!element) return null;
      setCentered(false);
      setRect(element.getBoundingClientRect());
      return element;
    };

    const attempt = () => {
      if (cancelled) return;
      const element = measure();
      if (!element) {
        attempts += 1;
        if (attempts > LOCATE_ATTEMPTS) {
          if (step.fallback === 'skip') advance(false);
          else setCentered(true);
          return;
        }
        timer = window.setTimeout(attempt, LOCATE_INTERVAL_MS);
        return;
      }
      if (!scrolled) {
        scrolled = true;
        const box = element.getBoundingClientRect();
        const outOfView =
          box.top < 64 || box.bottom > window.innerHeight - 64 || box.left < 0 || box.right > window.innerWidth;
        if (outOfView) {
          element.scrollIntoView({
            block: 'center',
            inline: 'center',
            behavior: reduceMotion ? 'auto' : 'smooth',
          });
          // Re-measure once the smooth scroll has had time to finish.
          window.setTimeout(() => {
            if (!cancelled) measure();
          }, reduceMotion ? 0 : 360);
        }
      }
    };

    attempt();

    let frame = 0;
    const onViewportChange = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        if (!cancelled) measure();
      });
    };
    window.addEventListener('scroll', onViewportChange, { passive: true, capture: true });
    window.addEventListener('resize', onViewportChange);
    const poll = window.setInterval(() => {
      if (!cancelled) measure();
    }, 500);
    // Dialog content can appear after navigation; keep looking a little longer.
    const retry = window.setTimeout(() => {
      if (!cancelled && !runRef.current) return;
      if (!cancelled) attempt();
    }, 500);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      window.clearTimeout(retry);
      window.clearInterval(poll);
      cancelAnimationFrame(frame);
      window.removeEventListener('scroll', onViewportChange, { capture: true } as EventListenerOptions);
      window.removeEventListener('resize', onViewportChange);
    };
  }, [step, advance, reduceMotion]);

  return {
    run,
    step,
    index: run?.index ?? 0,
    total: run?.steps.length ?? 0,
    rect,
    centered,
    active: Boolean(run && step),
    start,
    back,
    next: () => advance(true),
    finish: () => advance(true),
    skip,
  };
}
