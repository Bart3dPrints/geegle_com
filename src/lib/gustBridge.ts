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
  const prefix = (assetOrigin ?? '').replace(/\/+$/, '');
  if (!prefix) return url.href;
  // The app's asset host is replaced by Geegle's own path; everything else
  // (a site the visitor navigates to) stays direct.
  if (!/^(?:\w+\.)*everythingle\.com$/i.test(url.hostname)) return url.href;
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
  options: { assetOrigin?: string; fetch?: GustFetch; cache?: Map<string, GustReply> } = {},
): Promise<GustReply> {
  const { i } = request;
  const url = gustRequestUrl(request.url, options.assetOrigin);
  if (!url) return { t: 'r', i, e: 'Geegle cannot open that address.' };
  const key = request.opts?.method ? `${request.opts.method} ${url}` : url;
  const cached = options.cache?.get(key);
  if (cached) return { ...cached, i };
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
    const reply: GustReply = {
      t: 'r',
      i,
      s: response.status,
      h: headers,
      m: response.headers.get('content-type') ?? 'application/octet-stream',
      d: toBase64(buffer),
    };
    options.cache?.set(key, { ...reply, i: 0 });
    return reply;
  } catch (error) {
    return {
      t: 'r',
      i,
      e: error instanceof Error ? error.message : 'The request failed.',
    };
  }
}

/** True when the message came from this frame, so nothing else is answered. */
export function isGustFrameMessage(event: { source: unknown }, frame: HTMLIFrameElement | null): boolean {
  return Boolean(frame && event.source === frame.contentWindow);
}
