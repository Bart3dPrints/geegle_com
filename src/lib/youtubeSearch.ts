// YouTube search for the Play YouTube Video application.
//
// Search uses the official YouTube Data API v3 with the deployment owner's key
// (VITE_YOUTUBE_API_KEY). The key is a restricted, public-by-nature quota key;
// it is never a private credential. When it is absent the app clearly says so
// and URL playback keeps working. Quota exhaustion and invalid keys are
// reported as distinct, accurate messages instead of a generic failure.
//
// Results are parsed defensively: missing fields never produce blank cards, and
// only 11-character video ids reach the embed.

export interface VideoResult {
  videoId: string;
  title: string;
  channel: string;
  thumbnail: string | null;
  /** Null when the API did not supply a parseable duration. */
  durationSeconds: number | null;
  embeddable: boolean | null;
}

export type YouTubeErrorCode = 'quota' | 'auth' | 'network' | 'invalid';

export class YouTubeSearchError extends Error {
  code: YouTubeErrorCode;
  constructor(code: YouTubeErrorCode, message: string) {
    super(message);
    this.name = 'YouTubeSearchError';
    this.code = code;
  }
}

const VIDEO_ID = /^[a-zA-Z0-9_-]{11}$/;

export function parseDuration(value: unknown): number | null {
  if (typeof value !== 'string') return null;
  const match = /^P(?:(\d+)D)?T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/.exec(value);
  if (!match) return null;
  const [, d, h, m, s] = match;
  const seconds = Number(d ?? 0) * 86400 + Number(h ?? 0) * 3600 + Number(m ?? 0) * 60 + Number(s ?? 0);
  return seconds > 0 ? seconds : null;
}

export function formatDuration(seconds: number | null): string {
  if (seconds === null || !Number.isFinite(seconds) || seconds <= 0) return '';
  const total = Math.round(seconds);
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  return hours > 0
    ? `${hours}:${String(minutes).padStart(2, '0')}:${String(secs).padStart(2, '0')}`
    : `${minutes}:${String(secs).padStart(2, '0')}`;
}

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

/** Maps a search response; every item must have a valid id, title and channel. */
export function parseSearchResponse(json: unknown): VideoResult[] {
  const row = json as { items?: unknown } | null;
  if (!row || !Array.isArray(row.items)) return [];
  const out: VideoResult[] = [];
  for (const item of row.items) {
    const entry = item as Record<string, unknown>;
    const id = entry.id as Record<string, unknown> | undefined;
    const videoId = text(id?.videoId);
    const snippet = entry.snippet as Record<string, unknown> | undefined;
    const title = text(snippet?.title);
    const channel = text(snippet?.channelTitle);
    if (!VIDEO_ID.test(videoId) || !title || !channel) continue;
    const thumbs = snippet?.thumbnails as Record<string, { url?: unknown }> | undefined;
    const thumbnail =
      text(thumbs?.medium?.url) || text(thumbs?.high?.url) || text(thumbs?.default?.url) || null;
    out.push({ videoId, title, channel, thumbnail, durationSeconds: null, embeddable: null });
  }
  return out;
}

/** Duration and embeddability come from a videos.list lookup on the same ids. */
export function parseVideosResponse(json: unknown): Map<string, { durationSeconds: number | null; embeddable: boolean | null }> {
  const out = new Map<string, { durationSeconds: number | null; embeddable: boolean | null }>();
  const row = json as { items?: unknown } | null;
  if (!row || !Array.isArray(row.items)) return out;
  for (const item of row.items) {
    const entry = item as Record<string, unknown>;
    const id = text(entry.id);
    if (!VIDEO_ID.test(id)) continue;
    const content = entry.contentDetails as Record<string, unknown> | undefined;
    const status = entry.status as Record<string, unknown> | undefined;
    out.set(id, {
      durationSeconds: parseDuration(content?.duration),
      embeddable: typeof status?.embeddable === 'boolean' ? status.embeddable : null,
    });
  }
  return out;
}

/** Converts an API failure into an accurate, actionable error. */
export function describeYouTubeError(status: number, body: unknown): YouTubeSearchError {
  const payload = body as { error?: { errors?: { reason?: string }[]; message?: string } } | null;
  const reason = payload?.error?.errors?.[0]?.reason ?? '';
  if (status === 403 && (reason === 'quotaExceeded' || reason === 'dailyLimitExceeded')) {
    return new YouTubeSearchError(
      'quota',
      "YouTube's search quota is used up for today. Paste a video link to keep watching; search returns tomorrow.",
    );
  }
  if (status === 400 && (reason === 'keyInvalid' || reason === 'badRequest' || reason === 'API_KEY_INVALID')) {
    return new YouTubeSearchError('auth', 'YouTube search is not configured correctly. URL playback still works.');
  }
  if (status === 401 || status === 403) {
    return new YouTubeSearchError('auth', 'YouTube search is unavailable for this deployment. URL playback still works.');
  }
  if (status >= 500) {
    return new YouTubeSearchError('network', 'YouTube is not responding right now. Try again in a moment.');
  }
  return new YouTubeSearchError(
    'invalid',
    payload?.error?.message ? `YouTube search failed: ${payload.error.message}` : 'YouTube search failed.',
  );
}

async function readJson(response: Response): Promise<{ ok: boolean; status: number; body: unknown }> {
  let body: unknown = null;
  try {
    body = await response.json();
  } catch {
    body = null;
  }
  return { ok: response.ok, status: response.status, body };
}

export interface SearchOptions {
  apiKey: string | null;
  signal?: AbortSignal;
  fetchImpl?: typeof fetch;
}

/**
 * Searches by title, keyword or channel. Two API calls at most: `search.list`
 * (100 quota units) and `videos.list` (1 unit) for durations.
 */
export async function searchYouTube(query: string, { apiKey, signal, fetchImpl }: SearchOptions): Promise<VideoResult[]> {
  const term = query.replace(/\s+/g, ' ').trim();
  if (!term) return [];
  if (!apiKey) {
    throw new YouTubeSearchError('auth', 'Video search needs a YouTube API key on this deployment. Paste a link to play a video.');
  }
  const doFetch = fetchImpl ?? fetch;
  const endpoint = new URL('https://www.googleapis.com/youtube/v3/search');
  endpoint.searchParams.set('part', 'snippet');
  endpoint.searchParams.set('type', 'video');
  endpoint.searchParams.set('maxResults', '12');
  endpoint.searchParams.set('safeSearch', 'moderate');
  endpoint.searchParams.set('q', term);
  endpoint.searchParams.set('key', apiKey);

  let response: Response;
  try {
    response = await doFetch(endpoint.toString(), { signal });
  } catch (error) {
    if ((error as Error)?.name === 'AbortError') throw error;
    throw new YouTubeSearchError('network', 'Could not reach YouTube. Check your connection and try again.');
  }
  const search = await readJson(response);
  if (!search.ok) throw describeYouTubeError(search.status, search.body);
  const results = parseSearchResponse(search.body);
  if (results.length === 0) return results;

  const details = new URL('https://www.googleapis.com/youtube/v3/videos');
  details.searchParams.set('part', 'contentDetails,status');
  details.searchParams.set('id', results.map((result) => result.videoId).join(','));
  details.searchParams.set('key', apiKey);
  try {
    const detailResponse = await doFetch(details.toString(), { signal });
    const parsed = await readJson(detailResponse);
    if (parsed.ok) {
      const meta = parseVideosResponse(parsed.body);
      return results.map((result) => {
        const extra = meta.get(result.videoId);
        return extra ? { ...result, ...extra } : result;
      });
    }
  } catch (error) {
    if ((error as Error)?.name === 'AbortError') throw error;
    // Durations are optional; a failed second call must not discard results.
  }
  return results;
}

/** Parses a shared video; identifiers are validated before use. */
export interface SharedVideoPayload {
  kind: 'video';
  videoId: string;
  title: string;
  channel: string;
}

export function videoSharePayload(result: { videoId: string; title: string; channel: string }): SharedVideoPayload {
  return {
    kind: 'video',
    videoId: result.videoId,
    title: result.title.slice(0, 120),
    channel: result.channel.slice(0, 80),
  };
}

export function parseSharedVideo(value: unknown): SharedVideoPayload | null {
  if (!value || typeof value !== 'object') return null;
  const row = value as Record<string, unknown>;
  if (row.kind !== 'video') return null;
  const videoId = text(row.videoId);
  if (!VIDEO_ID.test(videoId)) return null;
  return {
    kind: 'video',
    videoId,
    title: text(row.title).slice(0, 120),
    channel: text(row.channel).slice(0, 80),
  };
}
