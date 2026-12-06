// Proxy library. One card per service; multi-endpoint services expose a
// server-selector. Labels are exactly Server 1..N for every provider.
// These are external services for authorized use only; Geegle account
// credentials, tokens and private data are never sent to them.

export interface ProxyEndpoint {
  label: string;
  url: string;
  verified: boolean;
  /** False when a normal check proved the endpoint unusable. */
  available?: boolean;
  unavailableReason?: string;
}

export interface ProxyService {
  id: string;
  name: string;
  endpoints: ProxyEndpoint[];
}

const remote = (label: string, url: string): ProxyEndpoint => ({ label, url, verified: false });

export const PROXY_SERVICES: ProxyService[] = [
  {
    id: 'helios',
    // The bundled copy is third-party proxy code. Serving it from Geegle's
    // origin would give it the same localStorage as the signed-in account, and
    // sandboxing it to an opaque origin breaks its CORS backend (Origin: null).
    // Use the operator's own deployment instead: cross-origin isolation is real
    // and the app keeps working.
    name: 'Helios Proxy',
    endpoints: [remote('Server 1', 'https://helios-browser.vercel.app/')],
  },
  {
    id: 'arctic',
    name: 'Arctic Proxy',
    endpoints: [remote('Server 1', 'https://storage.googleapis.com/arctic-games/arctic.html')],
  },
  {
    id: 'cherry',
    name: 'Cherry Proxy',
    endpoints: [
      remote('Server 1', 'https://chrivtx.s3.amazonaws.com/math.html'),
      remote('Server 2', 'https://s3.amazonaws.com/chrivtx/math.html'),
      remote('Server 3', 'https://chrivtx.s3.dualstack.us-east-1.amazonaws.com/math.html'),
      remote('Server 4', 'https://s3.us-east-1.amazonaws.com/chrivtx/math.html'),
      remote('Server 5', 'https://s3.dualstack.us-east-1.amazonaws.com/chrivtx/math.html'),
    ],
  },
  {
    id: 'soluos',
    name: 'Soluos Proxy',
    endpoints: [
      remote('Server 1', 'https://soluos.storage.googleapis.com/index.html'),
      remote('Server 2', 'https://apmath.storage.googleapis.com/index.html'),
      remote('Server 3', 'https://apenglish.storage.googleapis.com/index.html'),
      remote('Server 4', 'https://storage.googleapis.com/soluos/index.html'),
      remote('Server 5', 'https://storage.googleapis.com/apmath/index.html'),
      remote('Server 6', 'https://storage.googleapis.com/apenglish/index.html'),
    ],
  },
  {
    id: 'achroma',
    name: 'Achroma Proxy',
    endpoints: [
      remote('Server 1', 'https://d36l8uvdr9o0bm.cloudfront.net/'),
      remote('Server 2', 'https://d2nz5cnyijiuet.cloudfront.net/'),
      remote('Server 3', 'https://d3u0ui99s4kkgt.cloudfront.net/'),
      remote('Server 4', 'https://d1ljihqku73jk2.cloudfront.net/'),
      remote('Server 5', 'https://d239rcypmdrr3x.cloudfront.net/'),
      {
        ...remote('Server 6', 'https://d2gid9ydi5u955.cloudfront.net/nutrition80874.z13.web.core.windows.net/'),
        available: false,
        unavailableReason: 'This server returned 404 when checked on 2026-11-26.',
      },
      remote('Server 7', 'https://calculus91138.z13.web.core.windows.net/'),
      remote('Server 8', 'https://french79619.z13.web.core.windows.net/'),
      {
        ...remote('Server 9', 'https://geometry11765.z13.web.core.windows.net/'),
        available: false,
        unavailableReason: 'This server returned 404 when checked on 2026-11-30.',
      },
      remote('Server 10', 'https://worldhistory32749.z13.web.core.windows.net/'),
      remote('Server 11', 'https://speech21031.z13.web.core.windows.net/'),
      remote('Server 12', 'https://debate75633.z13.web.core.windows.net/'),
      remote('Server 13', 'https://robotics58512.z13.web.core.windows.net/'),
      remote('Server 14', 'https://writing80376.z13.web.core.windows.net/'),
    ],
  },
  // Bull-33 was withdrawn from the catalogue by the owner (Run 8): it is gone
  // from the service list, so it cannot appear in the grid, search results, a
  // server selector or a related launch control. A saved server preference for
  // its id is simply never read again; favourites and other stored ids are
  // untouched, so nothing else is lost.
  {
    id: 'backup',
    name: 'Backup Proxies',
    endpoints: [
      remote('Server 1', 'https://student-97259e62b0.anko.rest/'),
      remote('Server 2', 'https://student-cedbcb7b3e.meowd.rest/'),
      remote('Server 3', 'https://student-0d10d67a28.anko.lol/'),
      {
        ...remote('Server 4', 'https://trucks-motorcycles-controlled-audience.trycloudflare.com/'),
        available: false,
        unavailableReason: 'This temporary tunnel did not resolve when checked on 2026-11-30.',
      },
      remote('Server 5', 'https://ckt.decipherindia.com/'),
      {
        ...remote('Server 6', 'https://ckt.goldis.com/'),
        available: false,
        unavailableReason: 'This server did not resolve when checked on 2026-11-30.',
      },
      remote('Server 7', 'https://ckt.sagarshrestha1999.com.np/'),
      remote('Server 8', 'https://ckt.suryanath.com.np/'),
      remote('Server 9', 'https://ddidd.eglobaltravelmedia.asia/'),
      remote('Server 10', 'https://c00lkid.ansoft.cl/'),
      remote('Server 11', 'https://c00lkid.manoahinvest.com/'),
      remote('Server 12', 'https://c00lkid.scarboroughgymelites.ca/'),
      {
        ...remote('Server 13', 'https://c00lkid.latinliturgy.com/'),
        available: false,
        unavailableReason: 'This server did not resolve when checked on 2026-11-30.',
      },
      remote('Server 14', 'https://weslack.govt.hu/'),
      remote('Server 15', 'https://we-slack.tribeoftwo.com/'),
      remote('Server 16', 'https://haven-learning.dikpalkc.com.np/'),
      remote('Server 17', 'https://essay-writing.govt.hu/'),
      remote('Server 18', 'https://essay-writing-test.govt.hu/'),
      {
        ...remote('Server 19', 'https://galaxystars.twilightparadox.com/'),
        available: false,
        unavailableReason: 'This server did not resolve when checked on 2026-11-30.',
      },
    ],
  },
  {
    id: 'gust',
    // Run 12.3: GUST Browser is a proxy, not an application. The old hosted
    // address now serves the GUST Patcher, a build tool, so it is not offered
    // at all; the bundled GUST.html is the only endpoint. It runs in the
    // player's own frame like every other proxy, so it holds no Geegle storage,
    // session or account data. Upstream is AGPL-3.0 and the bundled build
    // excludes the upstream Discord user-token client.
    name: 'GUST Browser',
    endpoints: [remote('Server 1', '/apps/gust/GUST.html')],
  },
];

export function proxyUrl(service: ProxyService, endpointIndex: number): string {
  const ep = service.endpoints[endpointIndex] ?? service.endpoints[0];
  return ep?.url ?? '';
}
