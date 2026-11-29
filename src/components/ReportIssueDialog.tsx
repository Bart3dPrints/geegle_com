// Report an issue with a game or application through the existing Feedback
// form. The stable catalog identifier is included automatically in the copied
// summary, so a report can never be about the wrong entry. No new reporting
// platform is created and no internal role is named.

import { useState } from 'react';
import { Check, Copy, ExternalLink, X } from 'lucide-react';
import type { GameEntry } from '../types';

export function reportSummary(game: GameEntry): string {
  return [
    `Feedback about: ${game.title}`,
    `Identifier: ${game.id}`,
    `Type: ${game.kind}`,
    `Address: ${game.path || 'Geegle application'}`,
    '',
    'What happened:',
    'What you expected:',
  ].join('\n');
}

export function ReportIssueDialog({ game, onClose }: { game: GameEntry; onClose: () => void }) {
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const summary = reportSummary(game);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(summary);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setError('This browser did not allow copying. Select the text below and copy it manually.');
    }
  };

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center bg-neutral-950/60 p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={`Report an issue with ${game.title}`}
    >
      <div className="card w-full max-w-md p-4" onClick={(event) => event.stopPropagation()}>
        <div className="mb-2 flex items-center justify-between">
          <h2 className="text-base">Report an issue</h2>
          <button type="button" onClick={onClose} aria-label="Close report dialog">
            <X size={18} />
          </button>
        </div>
        <p className="mb-2 text-xs text-[var(--geegle-muted)]">
          This opens Geegle's existing feedback form. Copy the details first so the game identifier is included.
        </p>
        <textarea
          className="input mb-2 min-h-[120px] font-mono text-[11px]"
          readOnly
          value={summary}
          aria-label="Report details"
        />
        {error && <p className="mb-2 text-xs text-red-600 dark:text-red-400" role="alert">{error}</p>}
        <div className="flex flex-wrap gap-2">
          <button type="button" className="btn-secondary py-1.5 text-sm" onClick={() => void copy()}>
            {copied ? <Check size={14} /> : <Copy size={14} />} {copied ? 'Copied' : 'Copy details'}
          </button>
          <a
            className="btn-primary py-1.5 text-sm"
            href="/games/suggestions.html"
            target="_blank"
            rel="noopener noreferrer"
          >
            <ExternalLink size={14} /> Open feedback form
          </a>
        </div>
      </div>
    </div>
  );
}
