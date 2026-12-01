// Artwork lookup for the interface.
//
// The full provenance record lives in ./artwork (source, identity evidence,
// reuse evidence) and is deliberately not part of the application bundle: it is
// ~1.7 MB of source and the grid only needs a URL and an evidence tier. The
// compact ./artworkIndex map is generated from it by
// scripts/generate-artwork-index.mjs.
//
// Tiers, in order of strength of evidence:
//  - verified: licensed or explicitly reuse-cleared image.
//  - captured: artwork the game's own wrapper declares, or a title screen
//    captured from the copy this repository serves. Identity-checked, no
//    license claimed.
//  - unavailable: no permitted image found; the UI shows a neutral placeholder
//    instead of a broken or invented one.
import { ARTWORK_INDEX } from './artworkIndex';
import type { GameEntry } from '../types';

export type ArtworkStatus = 'verified' | 'captured' | 'unavailable';

export function artworkFor({ id, title }: Pick<GameEntry, 'id' | 'title'>) {
  const entry = Object.prototype.hasOwnProperty.call(ARTWORK_INDEX, id) ? ARTWORK_INDEX[id] : undefined;
  if (entry) {
    return {
      id,
      title,
      url: entry.url,
      status: entry.tier,
    } as const;
  }
  return { id, title, status: 'unavailable' as const, reason: 'No artwork available for this title yet.' };
}

export function artworkManifest(catalog: readonly GameEntry[]) {
  return catalog.map(artworkFor);
}
