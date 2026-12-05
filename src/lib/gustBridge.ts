/**
 * The bundled GUST application pages do not fetch their own network resources.
 * Each one posts `{ t: 'q', i, url, opts }` to its parent and waits for a
 * `{ t: 'r', i, ... }` reply, with a 45 s timeout if nobody answers. In the
 * application these pages came from, the parent was GUST's own browser shell,
 * which carried libcurl over WISP. Geegle now answers that bridge itself.
 *
 * It is a first-party integration: only http(s) is allowed, credentials are
 * never forwarded, redirects are followed by the browser, and a failure is
 * reported honestly instead of leaving the page waiting for the timeout.
 */

export type GustRequest = {
  t: 'q';
  i: number;
  url: string;
  opts?: { method?: string; headers?: Record<string, string>; body?: string };
};

export type GustReply = {
  t: 'r';
  i: number;
  s?: number;
  h?: Record<string, string>;
  m?: string;
  d?: string;
  e?: string;
};

/**
 * The application's own host. The pages fetch only this host (their artwork,
 * categories and marquee); everything else in their request stream is an ad
 * badge from another host, which their own browser answered with an empty
 * response. Keeping the bridge to this host also means a message from a
 * different window can never turn Geegle into an open fetch proxy.
 */
export function isApplicationAssetHost(hostname: string, extra?: string): boolean {
  const name = hostname.toLowerCase();
  if (extra) {
    try {
      if (new URL(extra).hostname.toLowerCase() === name) return true;
    } catch {
      /* not a host */
    }
  }
  return /^(?:\w+\.)*everythingle\.com$/.test(name);
}

/** A request the player should answer, or null for anything else. */
export function asGustRequest(data: unknown): GustRequest | null {
  if (!data || typeof data !== 'object') return null;
  const message = data as Partial<GustRequest>;
  if (message.t !== 'q') return null;
  if (typeof message.i !== 'number' || !Number.isFinite(message.i)) return null;
  if (typeof message.url !== 'string' || !message.url) return null;
  return message as GustRequest;
}

/**
 * Where a request is actually read from.
 *
 * `assetOrigin` is the optional first-party path (for example `/gust-assets`)
 * that serves the application's own asset host from Geegle's origin. Without
 * it the request goes direct, which the browser only allows when the host
 * answers with CORS — the app's host does not, so deployments configure the
 * path instead.
 */
export function gustRequestUrl(value: string, assetOrigin?: string): string | null {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
  if (url.username || url.password) return null;
  if (!isApplicationAssetHost(url.hostname)) return null;
  const prefix = (assetOrigin ?? '').replace(/\/+$/, '');
  if (!prefix) return url.href;
  // The app's own host is replaced by Geegle's path; it sends no CORS header,
  // so a direct fetch from Geegle's origin cannot read its bytes.
  return `${prefix}${url.pathname}${url.search}`;
}

const MAX_BODY = 8 * 1024 * 1024;

function toBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  // Chunked so a large image cannot exhaust the argument list.
  for (let index = 0; index < bytes.length; index += 8192) {
    binary += String.fromCharCode(...bytes.subarray(index, index + 8192));
  }
  return btoa(binary);
}

export type GustFetch = (input: string, init: RequestInit) => Promise<Response>;

/**
 * Answer one bridge request. The reply carries status, headers, MIME type and
 * a base64 body, which is what the page's own parent sent.
 */
export async function answerGustRequest(
  request: GustRequest,
  options: { assetOrigin?: string; fetch?: GustFetch } = {},
): Promise<GustReply> {
  const { i } = request;
  let requested: URL | null = null;
  try {
    requested = new URL(request.url);
  } catch {
    requested = null;
  }
  // Anything that is not this application's own host is answered the way its
  // own browser answered an ad request: an empty, successful response.
  if (!requested || !isApplicationAssetHost(requested.hostname)) {
    return { t: 'r', i, s: 200, h: {}, m: 'text/plain', d: '' };
  }
  const url = gustRequestUrl(request.url, options.assetOrigin);
  if (!url) return { t: 'r', i, e: 'Geegle cannot open that address.' };
  const fetchImpl = options.fetch ?? ((input, init) => fetch(input, init));
  try {
    const response = await fetchImpl(url, {
      method: request.opts?.method ?? 'GET',
      headers: request.opts?.headers,
      body: request.opts?.body,
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      redirect: 'follow',
    });
    const buffer = await response.arrayBuffer();
    if (buffer.byteLength > MAX_BODY) {
      return { t: 'r', i, e: 'That file is too large to open here.' };
    }
    const headers: Record<string, string> = {};
    response.headers.forEach((value, name) => {
      headers[name] = value;
    });
    return {
      t: 'r',
      i,
      s: response.status,
      h: headers,
      m: response.headers.get('content-type') ?? 'application/octet-stream',
      d: toBase64(buffer),
    };
  } catch (error) {
    return {
      t: 'r',
      i,
      e: error instanceof Error ? error.message : 'The request failed.',
    };
  }
}

/**
 * True when the bridge is answered for this player.
 *
 * The page that asks is not always the frame's top document: measured in the
 * built player, all 24 requests came from a nested window inside the app, so
 * identity against the top frame rejected every one of them and nothing was
 * answered. The decision is therefore: the direct frame, or a window sending
 * from the destination's own origin (a sandboxed frame is the opaque origin
 * `'null'`). Whichever sends, the reply goes back to that exact window, and
 * the host allowlist in `answerGustRequest` keeps the bridge from becoming
 * a general-purpose fetch proxy.
 */
export function isGustFrameMessage(
  event: { source: unknown; origin?: string },
  frame: HTMLIFrameElement | null,
  destinationOrigin?: string,
): boolean {
  if (!frame) return false;
  if (event.source === frame.contentWindow) return true;
  if (event.origin === 'null') return true;
  return Boolean(destinationOrigin && event.origin === destinationOrigin);
}

/**
 * The asset path a deployment serves for this application's own host, or
 * empty when it serves none (the request then goes direct, which the host's
 * missing CORS headers do not allow). Development uses its Vite proxy.
 */
export function resolveAssetOrigin(): string {
  const configured = (import.meta as ImportMeta & { env?: { VITE_GUST_ASSET_ORIGIN?: string; DEV?: boolean } }).env ?? {};
  if (configured.VITE_GUST_ASSET_ORIGIN) return configured.VITE_GUST_ASSET_ORIGIN;
  return configured.DEV ? '/gust-assets' : '';
}

/** The origin of the destination this player mounted, or '' when unknown. */
export function destinationOrigin(src: string): string {
  try {
    return new URL(src, window.location.href).origin;
  } catch {
    return '';
  }
}
