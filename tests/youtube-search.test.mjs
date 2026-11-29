// YouTube search: no key means an honest message, API results are validated,
// durations parse, and quota/auth failures are distinct from generic errors.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { build } from 'esbuild';

const { outputFiles: [{ text }] } = await build({
  stdin: { resolveDir: process.cwd(), contents: "export * from './src/lib/youtubeSearch.ts';" },
  bundle: true,
  write: false,
  platform: 'node',
  format: 'esm',
});
const yt = await import(`data:text/javascript;base64,${Buffer.from(text).toString('base64')}`);

const searchBody = {
  items: [
    {
      id: { videoId: 'dQw4w9WgXcQ' },
      snippet: {
        title: 'A real title',
        channelTitle: 'A real channel',
        thumbnails: { medium: { url: 'https://i.ytimg.com/vi/dQw4w9WgXcQ/mqdefault.jpg' } },
      },
    },
    { id: { videoId: 'too-short' }, snippet: { title: 'Bad', channelTitle: 'Bad' } },
    { id: {}, snippet: {} },
  ],
};

test('search results keep only genuine, complete videos', () => {
  const results = yt.parseSearchResponse(searchBody);
  assert.equal(results.length, 1);
  assert.equal(results[0].videoId, 'dQw4w9WgXcQ');
  assert.equal(results[0].channel, 'A real channel');
  assert.match(results[0].thumbnail, /^https:\/\/i\.ytimg\.com\//);
  assert.deepEqual(yt.parseSearchResponse(null), []);
  assert.deepEqual(yt.parseSearchResponse({ items: 'nope' }), []);
});

test('durations parse from ISO 8601 and format accurately', () => {
  assert.equal(yt.parseDuration('PT1H2M3S'), 3723);
  assert.equal(yt.parseDuration('PT12M'), 720);
  assert.equal(yt.parseDuration('PT45S'), 45);
  assert.equal(yt.parseDuration('garbage'), null);
  assert.equal(yt.parseDuration('PT0S'), null);
  assert.equal(yt.formatDuration(3723), '1:02:03');
  assert.equal(yt.formatDuration(720), '12:00');
  assert.equal(yt.formatDuration(null), '');
});

test('video details add duration and embedding permission', () => {
  const meta = yt.parseVideosResponse({
    items: [
      { id: 'dQw4w9WgXcQ', contentDetails: { duration: 'PT3M33S' }, status: { embeddable: true } },
      { id: 'bad', contentDetails: { duration: 'PT1M' } },
    ],
  });
  assert.deepEqual(meta.get('dQw4w9WgXcQ'), { durationSeconds: 213, embeddable: true });
  assert.equal(meta.has('bad'), false);
});

test('quota exhaustion and invalid keys are reported distinctly', () => {
  const quota = yt.describeYouTubeError(403, { error: { errors: [{ reason: 'quotaExceeded' }] } });
  assert.equal(quota.code, 'quota');
  assert.match(quota.message, /quota/i);
  const auth = yt.describeYouTubeError(400, { error: { errors: [{ reason: 'keyInvalid' }] } });
  assert.equal(auth.code, 'auth');
  const down = yt.describeYouTubeError(503, null);
  assert.equal(down.code, 'network');
});

test('without a key search refuses honestly instead of faking results', async () => {
  await assert.rejects(
    () => yt.searchYouTube('zelda', { apiKey: null }),
    (error) => error.code === 'auth' && /Paste a link/.test(error.message),
  );
});

test('search issues two API calls and merges durations', async () => {
  const calls = [];
  const fetchImpl = async (url) => {
    calls.push(url);
    if (url.includes('/search')) {
      return new Response(JSON.stringify(searchBody), { status: 200 });
    }
    return new Response(
      JSON.stringify({ items: [{ id: 'dQw4w9WgXcQ', contentDetails: { duration: 'PT2M' }, status: { embeddable: true } }] }),
      { status: 200 },
    );
  };
  const results = await yt.searchYouTube('  retro   games ', { apiKey: 'test-key', fetchImpl });
  assert.equal(calls.length, 2);
  assert.match(calls[0], /type=video/);
  assert.equal(results[0].durationSeconds, 120);
  assert.equal(results[0].embeddable, true);
});

test('a failed details lookup still returns search results without durations', async () => {
  let count = 0;
  const fetchImpl = async (url) => {
    count += 1;
    if (url.includes('/search')) return new Response(JSON.stringify(searchBody), { status: 200 });
    return new Response('{}', { status: 500 });
  };
  const results = await yt.searchYouTube('x', { apiKey: 'k', fetchImpl });
  assert.equal(count, 2);
  assert.equal(results[0].durationSeconds, null);
});

test('shared video payloads validate the identifier', () => {
  const payload = yt.videoSharePayload({ videoId: 'dQw4w9WgXcQ', title: 'T', channel: 'C' });
  assert.deepEqual(yt.parseSharedVideo(payload), payload);
  assert.equal(yt.parseSharedVideo({ ...payload, videoId: 'nope' }), null);
});
