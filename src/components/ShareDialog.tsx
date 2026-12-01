// Sharing through the existing messaging backend.
//
// A shared item is sent as a compact, stable payload (`geegle-game:<id>` or
// `geegle-collection:<id>`), never a description the recipient cannot resolve.
// Chat renders those payloads as cards with real artwork and names, so a click
// opens the exact game or collection.

import { useEffect, useState } from 'react';
import { Loader2, Send, X } from 'lucide-react';
import { loadConversations, sendMessage, type ChatConversation } from '../lib/chat';
import { useDialogDismiss } from '../lib/useDialogDismiss';

export function ShareDialog({
  title,
  body,
  onClose,
}: {
  title: string;
  /** Stable payload understood by Chat. */
  body: string;
  onClose: () => void;
}) {
  const [conversations, setConversations] = useState<ChatConversation[]>([]);
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState<string | null>(null);
  useDialogDismiss(onClose);

  useEffect(() => {
    let cancelled = false;
    void loadConversations().then((result) => {
      if (cancelled) return;
      setLoading(false);
      if (result.ok) setConversations(result.data ?? []);
      else setError(result.error ?? 'Could not load your conversations.');
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const send = async (conversation: ChatConversation) => {
    setSending(conversation.id);
    setError(null);
    const result = await sendMessage(conversation.id, body);
    setSending(null);
    if (result.ok) {
      setSent(conversation.kind === 'public' ? 'public chat' : conversation.title || 'chat');
      window.setTimeout(onClose, 900);
    } else {
      setError(result.error ?? 'The message could not be sent.');
    }
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(body);
      setSent('copied to the clipboard');
      window.setTimeout(onClose, 900);
    } catch {
      setError('This browser did not allow copying. Select the text and copy it manually.');
    }
  };

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center bg-neutral-950/60 p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={`Share ${title}`}
    >
      <div className="card w-full max-w-md p-4" onClick={(event) => event.stopPropagation()}>
        <div className="mb-2 flex items-center justify-between">
          <h2 className="text-base">Share {title}</h2>
          <button type="button" onClick={onClose} aria-label="Close share dialog">
            <X size={18} />
          </button>
        </div>
        <p className="mb-3 text-xs text-[var(--geegle-muted)]">
          Send it to a conversation, or copy the stable reference for elsewhere.
        </p>
        <button type="button" className="btn-secondary mb-3 w-full text-sm" onClick={() => void copy()}>
          Copy reference
        </button>
        {loading && (
          <p className="flex items-center gap-2 text-sm text-[var(--geegle-muted)]">
            <Loader2 className="animate-spin" size={14} /> Loading conversations…
          </p>
        )}
        {error && (
          <p className="mb-2 text-sm text-red-600 dark:text-red-400" role="alert">
            {error}
          </p>
        )}
        {sent && <p className="mb-2 text-sm" role="status">Sent to {sent}.</p>}
        <ul className="max-h-64 space-y-1 overflow-y-auto" aria-label="Conversations">
          {conversations.map((conversation) => (
            <li key={conversation.id}>
              <button
                type="button"
                className="flex w-full items-center justify-between gap-2 rounded px-2 py-1.5 text-left text-sm hover:bg-[var(--geegle-elevated)]"
                disabled={sending !== null}
                onClick={() => void send(conversation)}
              >
                <span className="truncate">{conversation.kind === 'public' ? 'Public chat' : conversation.title || 'Direct message'}</span>
                {sending === conversation.id ? <Loader2 size={14} className="animate-spin" /> : <Send size={14} />}
              </button>
            </li>
          ))}
        </ul>
        {!loading && conversations.length === 0 && !error && (
          <p className="text-sm text-[var(--geegle-muted)]">No conversations yet. Open Chat to start one.</p>
        )}
      </div>
    </div>
  );
}
