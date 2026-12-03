// Proxy safety notice. Shown on every launch, with no suppression option.
// The destination is not opened until the user confirms, and Cancel returns
// to the library without navigating.

import { useEffect, useRef, useState } from 'react';
import { motion, useReducedMotion } from 'motion/react';

export const PROXY_NOTICE_TEXT =
  'These are third-party sites outside Geegle’s control; ignore and exit any pop-ups or redirects. They cannot read your Geegle account or saves.';

export function ProxyNotice({
  destination,
  onConfirm,
  onCancel,
}: {
  /** The server address the player will open. */
  destination?: string;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const confirmRef = useRef<HTMLButtonElement>(null);
  const reduceMotion = useReducedMotion();
  const [armed, setArmed] = useState(false);

  // A double-click on Open otherwise lands on the newly rendered confirm
  // button and dismisses the safety notice before it can be read.
  useEffect(() => {
    const timer = window.setTimeout(() => setArmed(true), 650);
    return () => window.clearTimeout(timer);
  }, []);

  useEffect(() => {
    if (armed) confirmRef.current?.focus();
  }, [armed]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onCancel();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onCancel]);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-neutral-950/50 p-4">
      <motion.div
        role="dialog"
        aria-modal="true"
        aria-labelledby="proxy-notice-text"
        className="card w-full max-w-md p-6"
        initial={reduceMotion ? false : { opacity: 0, y: 6 }}
        animate={{ opacity: 1, y: 0 }}
        exit={reduceMotion ? { opacity: 1 } : { opacity: 0, y: 6 }}
        transition={{ duration: reduceMotion ? 0 : 0.16, ease: 'easeOut' }}
      >
        <p id="proxy-notice-text" className="mb-3 text-sm">
          {PROXY_NOTICE_TEXT}
        </p>
        {destination && (
          <p
            className="mb-5 break-all text-xs text-neutral-600 dark:text-neutral-400"
            data-proxy-destination
          >
            <span className="font-medium">Destination: </span>
            {destination}
          </p>
        )}
        <div className="flex justify-end gap-2">
          <button className="btn-secondary" onClick={onCancel}>
            Cancel
          </button>
          <button ref={confirmRef} className="btn-primary" onClick={onConfirm} disabled={!armed}>
            Got it
          </button>
        </div>
      </motion.div>
    </div>
  );
}
