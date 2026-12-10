// Owner announcement for the library.
//
// No heading, title, label or icon: only the exact owner message, a small X in
// the top-right corner, and the two dismissal buttons. It is a modal so it
// cannot be missed, but it never covers a game: App mounts it only while the
// library is the visible surface and the startup sequence has finished.

import { useEffect, useRef } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { X } from 'lucide-react';
import { OWNER_ANNOUNCEMENT_TEXT, OWNER_ANNOUNCEMENT_VERSION } from '../lib/ownerAnnouncement';

export function OwnerAnnouncement({
  onClose,
  onNeverShow,
}: {
  /** Closes the announcement for this tab session. */
  onClose: () => void;
  /** Remembers the dismissal in this browser for this announcement version. */
  onNeverShow: () => void;
}) {
  const reduceMotion = useReducedMotion();
  const dialogRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    closeRef.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
        return;
      }
      if (event.key !== 'Tab' || !dialogRef.current) return;
      const focusable = dialogRef.current.querySelectorAll<HTMLElement>(
        'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])'
      );
      if (focusable.length === 0) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      previous?.focus();
    };
  }, [onClose]);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-neutral-950/55 p-3 sm:p-4"
      data-owner-announcement={OWNER_ANNOUNCEMENT_VERSION}
      onClick={onClose}
    >
      <motion.div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label="Owner announcement"
        aria-describedby="owner-announcement-text"
        className="card relative w-full max-w-md p-5 pr-10 sm:p-6 sm:pr-10"
        style={{ backgroundColor: 'var(--geegle-card)' }}
        initial={reduceMotion ? false : { opacity: 0, y: 10, scale: 0.985 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        exit={reduceMotion ? { opacity: 1 } : { opacity: 0, y: 8, scale: 0.985 }}
        transition={{ duration: reduceMotion ? 0 : 0.2, ease: [0.22, 1, 0.36, 1] }}
        onClick={(event) => event.stopPropagation()}
      >
        <button
          type="button"
          className="absolute right-2 top-2 rounded p-1 text-[var(--geegle-muted)] transition-colors hover:bg-[var(--geegle-elevated)] hover:text-[var(--geegle-text)]"
          onClick={onClose}
          aria-label="Close announcement"
        >
          <X size={15} />
        </button>

        <p id="owner-announcement-text" className="text-sm leading-6 text-[var(--geegle-text)]">
          {OWNER_ANNOUNCEMENT_TEXT}
        </p>

        <div className="mt-4 flex flex-wrap items-center justify-end gap-2">
          <button
            ref={closeRef}
            type="button"
            className="btn-secondary px-3 py-1.5 text-xs"
            onClick={onClose}
          >
            Close
          </button>
          <button
            type="button"
            className="btn-primary px-3 py-1.5 text-xs"
            onClick={onNeverShow}
          >
            Never show again
          </button>
        </div>
      </motion.div>
    </div>
  );
}
