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
  {
    // Bull-33 endpoints were previously listed under an Astra card; Astra is no
    // longer offered, and only the endpoints that identify themselves as Bull-33
    // are kept here rather than relabelled as another provider.
    id: 'bull-33',
    name: 'Bull-33',
    endpoints: [
      remote('Server 1', 'https://bull33.gcranjit.com.np/'),
      {
        ...remote('Server 2', 'https://playbull.stockfun.net/'),
        available: false,
        unavailableReason: 'This server did not resolve when checked on 2026-11-30.',
      },
      remote('Server 3', 'https://bull-site.thevoiceexchange.com/'),
      remote('Server 4', 'https://bull.education.veranda.co.id/'),
    ],
  },
  {
    // Xylora's only known address stopped resolving (NXDOMAIN on 2026-11-27),
    // so the endpoint is disabled rather than launched into a dead host. The
    // card and its artwork stay in place.
    id: 'xylora',
    name: 'Xylora',
    endpoints: [{
      label: 'Server 1',
      url: '/games/xylora.html',
      verified: true,
      available: false,
      unavailableReason: 'This service’s address no longer resolves (checked 2026-11-27).',
    }],
  },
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
    // The hosted address stopped serving the GUST browser: it now serves the
    // GUST Patcher, a build tool. Do not label a builder as a browser. The card
    // and stable id stay so the change is explicit instead of silently
    // replacing the destination with an unrelated mirror.
    //
    // GUST is not bundled or hosted here. Upstream is AGPL-3.0, and running it
    // would mean operating an unrestricted forwarding service with a bundled
    // Discord user-token client. Direct destination iframes are the supported
    // path; see docs/run7/7B.md.
    name: 'GUST',
    endpoints: [{
      ...remote('Server 1', 'https://gust-browser.vercel.app/'),
      available: false,
      unavailableReason:
        'This address now serves the GUST Patcher, a build tool, not a browser. Geegle does not host GUST: it is an unrestricted proxy with an AGPL-3.0 licence and a bundled Discord token client. See docs/run7/7B.md.',
    }],
  },
];

export function proxyUrl(service: ProxyService, endpointIndex: number): string {
  const ep = service.endpoints[endpointIndex] ?? service.endpoints[0];
  return ep?.url ?? '';
}
