// A private-bucket avatar. Signed links are short-lived, so they are cached per
// path in memory and renewed when they expire.

import { useEffect, useState } from 'react';
import { avatarUrl } from '../lib/profile';
import { groupIconUrl } from '../lib/chat';

const cache = new Map<string, { url: string; at: number }>();
const TTL = 50 * 60 * 1000;

function useSignedImage(path: string | null, kind: 'avatar' | 'group'): string | null {
  const [url, setUrl] = useState<string | null>(() => {
    if (!path) return null;
    const hit = cache.get(`${kind}:${path}`);
    return hit && Date.now() - hit.at < TTL ? hit.url : null;
  });

  useEffect(() => {
    let cancelled = false;
    if (!path) {
      setUrl(null);
      return;
    }
    const key = `${kind}:${path}`;
    const hit = cache.get(key);
    if (hit && Date.now() - hit.at < TTL) {
      setUrl(hit.url);
      return;
    }
    void (kind === 'avatar' ? avatarUrl(path) : groupIconUrl(path)).then((next) => {
      if (cancelled) return;
      if (next) cache.set(key, { url: next, at: Date.now() });
      setUrl(next);
    });
    return () => {
      cancelled = true;
    };
  }, [path, kind]);

  return url;
}

export function Avatar({
  path,
  name,
  size = 28,
  group = false,
  className = '',
}: {
  path: string | null;
  name: string;
  size?: number;
  group?: boolean;
  className?: string;
}) {
  const url = useSignedImage(path, group ? 'group' : 'avatar');
  const initial = name.trim().slice(0, 1).toUpperCase() || '?';
  return (
    <span
      className={`inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full bg-neutral-200 text-xs font-semibold text-neutral-600 dark:bg-neutral-700 dark:text-neutral-200 ${className}`}
      style={{ width: size, height: size }}
      data-avatar={path ? 'image' : 'initial'}
      aria-hidden="true"
    >
      {url ? (
        <img src={url} alt="" className="h-full w-full object-cover" />
      ) : group ? (
        <span className="text-[10px]">#</span>
      ) : (
        initial
      )}
    </span>
  );
}
