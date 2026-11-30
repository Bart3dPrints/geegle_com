// Spotlight overlay for the real interface.
//
// The surrounding area is covered by four dimmed, blurred panels that stop at
// the target's edges, so the highlighted element itself is never blurred. The
// instruction card sits beside the target, repositions when the target changes
// and always stays inside the viewport. Skip sits bottom-left; Back and Next or
// Finish sit together bottom-right.

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { clampToViewport, tutorialNavigation } from '../../tutorials/logic';
import type { TutorialStep, TutorialSectionId } from '../../tutorials/types';

const PAD = 8;
const CARD_MARGIN = 12;
const CARD_MAX = 320;

export function TutorialOverlay({
  section,
  step,
  index,
  total,
  rect,
  centered,
  onSkip,
  onBack,
  onNext,
  onFinish,
}: {
  section: TutorialSectionId | 'all';
  step: TutorialStep;
  index: number;
  total: number;
  rect: DOMRect | null;
  centered: boolean;
  onSkip: () => void;
  onBack: () => void;
  onNext: () => void;
  onFinish: () => void;
}) {
  const reduceMotion = useReducedMotion();
  const cardRef = useRef<HTMLDivElement>(null);
  const restoreFocus = useRef<HTMLElement | null>(null);
  const [cardSize, setCardSize] = useState({ width: CARD_MAX, height: 180 });
  const nav = tutorialNavigation(index, total);
  const titleId = `tutorial-step-${step.id}`;
  const bodyId = `tutorial-body-${step.id}`;

  useEffect(() => {
    restoreFocus.current = document.activeElement as HTMLElement | null;
    return () => {
      const previous = restoreFocus.current;
      if (previous?.isConnected) {
        previous.focus?.();
        return;
      }
      // A tour started from Settings closes that dialog, so its Replay button
      // is gone by the time the tour ends. Return focus to a stable header
      // control instead of dropping it on the document body.
      document
        .querySelector<HTMLElement>('[data-tutorial="settings-open"]')
        ?.focus();
    };
  }, []);

  useEffect(() => {
    cardRef.current?.focus();
  }, [step.id]);

  useLayoutEffect(() => {
    const element = cardRef.current;
    if (!element) return;
    const update = () => {
      const box = element.getBoundingClientRect();
      setCardSize({ width: box.width, height: box.height });
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(element);
    return () => observer.disconnect();
  }, [step.id]);

  const onKeyDown = useCallback(
    (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onSkip();
        return;
      }
      if (event.key === 'ArrowRight' && nav.right.includes('next')) {
        event.preventDefault();
        onNext();
        return;
      }
      if (event.key === 'ArrowLeft' && nav.right.includes('back')) {
        event.preventDefault();
        onBack();
        return;
      }
      if (event.key === 'Tab') {
        const focusable = cardRef.current?.querySelectorAll<HTMLElement>(
          'button:not([disabled]), a[href], input, [tabindex]:not([tabindex="-1"])',
        );
        if (!focusable || focusable.length === 0) return;
        const list = Array.from(focusable);
        const current = document.activeElement as HTMLElement | null;
        const at = current ? list.indexOf(current) : -1;
        if (event.shiftKey && at <= 0) {
          event.preventDefault();
          list[list.length - 1].focus();
        } else if (!event.shiftKey && (at === list.length - 1 || at === -1)) {
          event.preventDefault();
          list[0].focus();
        }
      }
    },
    [nav.right, onBack, onNext, onSkip],
  );

  useEffect(() => {
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onKeyDown]);

  const viewport = {
    width: typeof window === 'undefined' ? 1280 : window.innerWidth,
    height: typeof window === 'undefined' ? 800 : window.innerHeight,
  };
  const width = Math.min(CARD_MAX, viewport.width - CARD_MARGIN * 2);
  const showSpotlight = Boolean(rect) && !centered;

  // Place the card beside the target without covering it.
  let cardStyle: { top: number; left: number } | null = null;
  if (showSpotlight && rect) {
    const below = rect.bottom + PAD + CARD_MARGIN;
    const above = rect.top - PAD - CARD_MARGIN - cardSize.height;
    const right = rect.right + PAD + CARD_MARGIN;
    const left = rect.left - PAD - CARD_MARGIN - cardSize.width;
    if (below + cardSize.height <= viewport.height - CARD_MARGIN) {
      cardStyle = {
        top: below,
        left: clampToViewport(rect.left, cardSize.width, viewport.width),
      };
    } else if (above >= CARD_MARGIN) {
      cardStyle = {
        top: above,
        left: clampToViewport(rect.left, cardSize.width, viewport.width),
      };
    } else if (right + cardSize.width <= viewport.width - CARD_MARGIN) {
      cardStyle = {
        top: clampToViewport(rect.top, cardSize.height, viewport.height),
        left: right,
      };
    } else if (left >= CARD_MARGIN) {
      cardStyle = {
        top: clampToViewport(rect.top, cardSize.height, viewport.height),
        left: Math.max(CARD_MARGIN, left),
      };
    } else {
      cardStyle = {
        top: clampToViewport(
          Math.max(rect.bottom + CARD_MARGIN, CARD_MARGIN),
          cardSize.height,
          viewport.height,
        ),
        left: clampToViewport(rect.left, cardSize.width, viewport.width),
      };
    }
  }

  const sectionLabel =
    section === 'all' ? 'Tutorial' : labelForSection(section);

  const panels = showSpotlight && rect ? (
    <>
      <Panel style={{ left: 0, right: 0, top: 0, height: Math.max(0, rect.top - PAD) }} />
      <Panel
        style={{
          left: 0,
          right: 0,
          top: rect.bottom + PAD,
          height: Math.max(0, viewport.height - rect.bottom - PAD),
        }}
      />
      <Panel
        style={{
          left: 0,
          top: Math.max(0, rect.top - PAD),
          width: Math.max(0, rect.left - PAD),
          height: rect.height + PAD * 2,
        }}
      />
      <Panel
        style={{
          left: rect.right + PAD,
          top: Math.max(0, rect.top - PAD),
          width: Math.max(0, viewport.width - rect.right - PAD),
          height: rect.height + PAD * 2,
        }}
      />
      <div
        aria-hidden="true"
        className="pointer-events-none fixed z-[71] rounded-md border-2 border-[var(--geegle-accent)]"
        style={{
          left: rect.left - PAD,
          top: rect.top - PAD,
          width: rect.width + PAD * 2,
          height: rect.height + PAD * 2,
          boxShadow: '0 0 0 1px rgba(255,255,255,0.35)',
        }}
      />
    </>
  ) : (
    <div className="fixed inset-0 z-[70] bg-black/45 backdrop-blur-[3px]" aria-hidden="true" />
  );

  return (
    <div className="pointer-events-none fixed inset-0 z-[70]">
      {panels}
      <motion.div
        ref={cardRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={bodyId}
        data-tutorial-card=""
        className="pointer-events-auto fixed z-[72] rounded-lg border border-[var(--geegle-border)] bg-[var(--geegle-card)] p-3 text-[var(--geegle-text)] shadow-[0_2px_4px_rgba(0,0,0,0.12),0_12px_28px_-12px_rgba(0,0,0,0.35)] outline-none"
        style={
          showSpotlight && cardStyle
            ? { ...cardStyle, width }
            : {
                left: '50%',
                top: '50%',
                width,
                // Centring uses the standalone translate property so the
                // Motion entrance animation, which owns `transform`, cannot
                // override it and push the fallback card off-centre.
                translate: '-50% -50%',
              }
        }
        initial={reduceMotion ? false : { opacity: 0, y: 6 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: reduceMotion ? 0 : 0.16, ease: 'easeOut' }}
      >
        <p className="text-[11px] uppercase tracking-wide text-[var(--geegle-muted)]">
          {sectionLabel} · {index + 1} of {total}
        </p>
        <h3 id={titleId} className="mt-0.5 text-sm font-semibold">
          {step.title}
        </h3>
        <p id={bodyId} className="mt-1 text-[13px] leading-5 text-[var(--geegle-muted)]">
          {step.instruction}
        </p>
        <p className="sr-only" aria-live="polite">
          Step {index + 1} of {total}: {step.title}
        </p>
        <div className="mt-3 flex items-center justify-between gap-4">
          <button
            type="button"
            className="-mx-1 inline-flex min-h-6 items-center px-1 text-xs text-[var(--geegle-muted)] underline underline-offset-2 hover:text-[var(--geegle-text)]"
            onClick={onSkip}
          >
            Skip
          </button>
          <div className="flex items-center gap-2">
            {nav.right.includes('back') && (
              <button type="button" className="btn-secondary px-2.5 py-1 text-xs" onClick={onBack}>
                Back
              </button>
            )}
            {nav.right.includes('next') && (
              <button type="button" className="btn-primary px-2.5 py-1 text-xs" onClick={onNext}>
                Next
              </button>
            )}
            {nav.right.includes('finish') && (
              <button type="button" className="btn-primary px-2.5 py-1 text-xs" onClick={onFinish}>
                Finish
              </button>
            )}
          </div>
        </div>
      </motion.div>
    </div>
  );
}

function Panel({ style }: { style: React.CSSProperties }) {
  return (
    <div
      aria-hidden="true"
      className="pointer-events-auto fixed z-[70] bg-black/45 backdrop-blur-[3px]"
      style={style}
      onClick={(event) => event.stopPropagation()}
    />
  );
}

function labelForSection(section: TutorialSectionId): string {
  switch (section) {
    case 'getting-started':
      return 'Getting started';
    case 'library':
      return 'Games library';
    case 'apps':
      return 'Apps and servers';
    case 'accounts':
      return 'Accounts';
    case 'friends':
      return 'Friends';
    case 'chat':
      return 'Chat';
    case 'notifications':
      return 'Notifications';
    case 'appearance':
      return 'Appearance';
    case 'new-features':
      return 'New in this release';
    default:
      return 'Tutorial';
  }
}
