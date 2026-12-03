// Catalog artwork: one image per card, loaded only when the card is near the
// viewport, decoded off the main thread, and started through a global queue that
// keeps the number of simultaneous requests small.
//
// The card already reserves the image's box (the grid uses a fixed aspect
// ratio), so a late image never shifts layout: a neutral placeholder sits in the
// same space until the decoded image fades in.

import { Image } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { artworkFor } from '../data/artworkManifest';
import { scheduleArtworkLoad } from '../lib/artworkQueue';
import { resolvePublicPath } from '../lib/localFile';
import type { GameEntry } from '../types';

function ArtworkImage({ url, className }: { url?: string; className: string }) {
  const [failed, setFailed] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [ready, setReady] = useState(false);
  const slot = useRef<{ done: () => void; cancel: () => void } | null>(null);

  useEffect(() => {
    setFailed(false);
    setLoaded(false);
    setReady(false);
  }, [url]);

  // Start at most MAX_CONCURRENT images at a time; a queued card that unmounts
  // before its turn never issues a request at all.
  useEffect(() => {
    if (!url || failed || ready) return undefined;
    const current = scheduleArtworkLoad(() => setReady(true));
    slot.current = current;
    return () => {
      current.cancel();
      current.done();
      slot.current = null;
    };
  }, [url, failed, ready]);

  const settle = () => {
    slot.current?.done();
    slot.current = null;
  };

  if (!url || failed) {
    return (
      <span
        className={`flex items-center justify-center bg-neutral-100 text-neutral-400 ${className}`}
        aria-hidden="true"
      >
        <Image className="h-1/3 w-1/3 max-h-8 max-w-8" />
      </span>
    );
  }

  return (
    <img
      src={ready ? resolvePublicPath(url) : undefined}
      alt=""
      loading="lazy"
      decoding="async"
      draggable={false}
      data-loaded={loaded ? 'true' : 'false'}
      className={`geegle-art object-contain ${className}`}
      onLoad={() => {
        setLoaded(true);
        settle();
      }}
      onError={() => {
        setFailed(true);
        settle();
      }}
    />
  );
}

export function GameArt({ game, className = '' }: { game: GameEntry; className?: string }) {
  const artwork = artworkFor(game);
  const url = artwork.status === 'unavailable' ? undefined : artwork.url;
  return <ArtworkImage key={game.id + ':' + (url ?? '')} url={url} className={className} />;
}
