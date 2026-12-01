import { useEffect } from 'react';

/**
 * Escape closes a modal, matching Settings and every other Geegle dialog.
 * Panels that render conditionally only call this while open, so one listener
 * exists at a time and it is removed on close.
 */
export function useDialogDismiss(onClose: () => void) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      event.preventDefault();
      onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
}