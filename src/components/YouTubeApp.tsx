// YouTube app using the official privacy-enhanced embed
// (youtube-nocookie.com) and the official Data API for search.
//
// URL playback is unchanged. Search is genuine: title, keyword or channel, with
// thumbnails, channels and durations from the API. No YouTube homepage or
// recommendation feed is embedded. Missing keys and exhausted quotas are stated
// accurately, and playback errors are reported rather than hidden.
//
// The Geegle-owned chrome follows the active theme; only the player surface is
// black, because video needs a neutral backdrop.

import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, Search, Play, Loader2, Maximize2, ExternalLink } from 'lucide-react';
import { normalizeExternalUrl } from '../lib/externalUrl';
import {
  YouTubeSearchError,
  formatDuration,
  searchYouTube,
  type VideoResult,
} from '../lib/youtubeSearch';

const NOCODDIE = 'https://www.youtube-nocookie.com';
const API_KEY = (import.meta.env.VITE_YOUTUBE_API_KEY as string | undefined) ?? null;

function videoIdFromInput(input: string): string | null {
  const trimmed = input.trim();
  if (!trimmed) return null;

  // Direct 11-character video id.
  if (/^[a-zA-Z0-9_-]{11}$/.test(trimmed)) return trimmed;

  // Watch URLs: youtube.com/watch?v=…, youtu.be/<id>, /embed/<id>, /shorts/<id>.
  // The address is normalized once (exactly one https:// scheme), and only
  // YouTube hosts are accepted rather than being redirected elsewhere.
  const normalized = normalizeExternalUrl(trimmed);
  if (!normalized || normalized.startsWith('/')) return null;
  try {
    const u = new URL(normalized);
    const host = u.hostname.toLowerCase().replace(/^www\.|^m\./, '');
    if (!['youtube.com', 'youtu.be', 'youtube-nocookie.com', 'music.youtube.com'].includes(host)) {
      return null;
    }
    if (u.hostname.includes('youtu.be')) {
      const id = u.pathname.split('/').filter(Boolean)[0] ?? '';
      if (/^[a-zA-Z0-9_-]{11}$/.test(id)) return id;
    }
    const v = u.searchParams.get('v');
    if (v && /^[a-zA-Z0-9_-]{11}$/.test(v)) return v;
    const m = u.pathname.match(/\/(?:embed|shorts|live)\/([a-zA-Z0-9_-]{11})/);
    if (m) return m[1];
  } catch {
    return null;
  }
  return null;
}

export function YouTubeApp({ onExit }: { onExit: () => void }) {
  const [input, setInput] = useState('');
  const [videoId, setVideoId] = useState<string | null>(null);
  const [videoTitle, setVideoTitle] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [embedFailed, setEmbedFailed] = useState(false);
  const [results, setResults] = useState<VideoResult[]>([]);
  const [searching, setSearching] = useState(false);
  const [searchNotice, setSearchNotice] = useState<string | null>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const abortRef = useRef<AbortController | null>(null);

  // A frame the provider refuses to embed never fires onError; report it after
  // a bounded wait instead of spinning forever.
  useEffect(() => {
    if (!videoId || !loading) return;
    const timer = window.setTimeout(() => {
      setEmbedFailed(true);
      setLoading(false);
    }, 8000);
    return () => window.clearTimeout(timer);
  }, [videoId, loading]);

  useEffect(() => () => abortRef.current?.abort(), []);

  const play = (id: string, title: string | null = null) => {
    setLoading(true);
    setEmbedFailed(false);
    setError(null);
    setVideoTitle(title);
    setVideoId(id);
    setResults([]);
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSearchNotice(null);
    const id = videoIdFromInput(input);
    if (id) {
      play(id);
      return;
    }
    const term = input.trim();
    if (!term) {
      setError('Enter a video link, a video id, or words to search for.');
      return;
    }

    // Search by title, keyword or channel through the official API.
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setSearching(true);
    setResults([]);
    try {
      const found = await searchYouTube(term, { apiKey: API_KEY, signal: controller.signal });
      setResults(found);
      if (found.length === 0) setSearchNotice('No videos matched that search.');
    } catch (caught) {
      if ((caught as Error)?.name === 'AbortError') return;
      const message =
        caught instanceof YouTubeSearchError
          ? caught.message
          : 'YouTube search is unavailable right now. Pasting a video link still works.';
      setSearchNotice(message);
    } finally {
      setSearching(false);
    }
  };

  const chromeButton =
    'rounded-md border border-[var(--geegle-border)] bg-[var(--geegle-card)] p-2 text-[var(--geegle-text)] shadow-sm transition-colors hover:bg-[var(--geegle-elevated)]';

  return (
    <div className="fixed inset-0 z-50 bg-[var(--geegle-bg)] text-[var(--geegle-text)]">
      <div className="absolute inset-0 flex flex-col">
        <form onSubmit={submit} className="z-20 mx-auto flex w-full max-w-2xl flex-wrap items-center justify-center gap-2 px-4 pb-2 pt-3" role="search">
          <div className="relative">
            <Search size={14} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-[var(--geegle-muted)]" />
            <input
              className="input w-64 py-1.5 pl-8 text-sm"
              placeholder="Search YouTube or paste a link…"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              aria-label="YouTube search or video URL"
              data-youtube-search
              data-tutorial="youtube-search"
            />
          </div>
          <button className="btn-primary py-1.5" type="submit" disabled={searching}>
            {searching ? <Loader2 size={14} className="animate-spin" /> : <Search size={14} />} Search
          </button>
        </form>

        {error && (
          <div className="z-20 mx-auto mb-2 max-w-md rounded-lg border border-[var(--geegle-border)] bg-[var(--geegle-card)] px-4 py-2 text-sm" role="alert">
            {error}
          </div>
        )}

        <div ref={stageRef} className="relative flex min-h-0 flex-1 items-center justify-center px-4 pb-16">
          {videoId ? (
            <div className="w-full max-w-5xl">
              <div className="relative mx-auto aspect-video w-full overflow-hidden rounded-lg bg-black">
                {loading && (
                  <div className="absolute inset-0 flex items-center justify-center text-neutral-400">
                    <Loader2 className="animate-spin" size={28} />
                  </div>
                )}
                <iframe
                  key={videoId}
                  className="absolute inset-0 h-full w-full"
                  src={`${NOCODDIE}/embed/${videoId}?rel=0`}
                  title={videoTitle ? `YouTube: ${videoTitle}` : 'YouTube video player'}
                  allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
                  allowFullScreen
                  referrerPolicy="strict-origin-when-cross-origin"
                  onLoad={() => {
                    setLoading(false);
                    setEmbedFailed(false);
                  }}
                />
              </div>
              {videoTitle && <p className="mt-2 truncate text-center text-sm">{videoTitle}</p>}
              {embedFailed && (
                <p className="mx-auto mt-2 max-w-xl text-center text-sm text-[var(--geegle-muted)]" role="alert">
                  This video can't be played inside Geegle.{' '}
                  <a
                    className="underline underline-offset-2"
                    href={`https://www.youtube.com/watch?v=${videoId}`}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    Open it on YouTube
                  </a>
                  .
                </p>
              )}
              <div className="mt-2 text-center">
                <button type="button" className="text-xs text-[var(--geegle-muted)] underline underline-offset-2" onClick={() => { setVideoId(null); setVideoTitle(null); }}>
                  Back to search
                </button>
              </div>
            </div>
          ) : (
            <div className="w-full max-w-4xl self-start overflow-y-auto pb-8">
              {searchNotice && (
                <p className="mx-auto mb-3 max-w-xl rounded border border-[var(--geegle-border)] bg-[var(--geegle-card)] p-3 text-sm text-[var(--geegle-muted)]" role="status">
                  {searchNotice}
                </p>
              )}
              {!searchNotice && results.length === 0 && !searching && (
                <p className="text-center text-sm text-[var(--geegle-muted)]">
                  Paste a YouTube video link above, or search by title, keyword or channel.
                </p>
              )}
              <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3" aria-label="YouTube search results">
                {results.map((result) => (
                  <li key={result.videoId}>
                    <button
                      type="button"
                      className="card flex w-full flex-col overflow-hidden text-left"
                      onClick={() => play(result.videoId, result.title)}
                    >
                      <span className="relative block aspect-video w-full bg-neutral-200">
                        {result.thumbnail && (
                          <img src={result.thumbnail} alt="" loading="lazy" decoding="async" className="h-full w-full object-cover" />
                        )}
                        {result.durationSeconds !== null && (
                          <span className="absolute bottom-1 right-1 rounded bg-black/80 px-1 py-0.5 text-[10px] text-white">
                            {formatDuration(result.durationSeconds)}
                          </span>
                        )}
                        <span className="absolute inset-0 flex items-center justify-center opacity-0 transition-opacity hover:opacity-100">
                          <Play size={26} className="text-white drop-shadow" />
                        </span>
                      </span>
                      <span className="p-2">
                        <span className="line-clamp-2 block text-sm font-medium">{result.title}</span>
                        <span className="mt-0.5 block truncate text-xs text-[var(--geegle-muted)]">{result.channel}</span>
                        {result.embeddable === false && (
                          <span className="mt-0.5 block text-[11px] text-[var(--geegle-muted)]">Not embeddable · opens on YouTube</span>
                        )}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      </div>

      <div className="absolute bottom-3 left-3 z-20">
        <button className={chromeButton} onClick={onExit} aria-label="Back to Apps">
          <ArrowLeft size={16} />
        </button>
      </div>
      <div className="absolute right-3 top-3 z-20 flex gap-2">
        {videoId && (
          <a
            className={chromeButton}
            href={`https://www.youtube.com/watch?v=${videoId}`}
            target="_blank"
            rel="noopener noreferrer"
            aria-label="Open on YouTube"
          >
            <ExternalLink size={16} />
          </a>
        )}
        <button
          className={chromeButton}
          onClick={() => stageRef.current?.requestFullscreen?.()}
          aria-label="Fullscreen"
        >
          <Maximize2 size={16} />
        </button>
      </div>
    </div>
  );
}
