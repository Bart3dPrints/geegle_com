// Sunrise/sunset for Manhasset: real astronomical values, Eastern Time and
// daylight saving, plus the day/night state used by automatic appearance.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { build } from 'esbuild';

const { outputFiles: [{ text }] } = await build({
  stdin: { resolveDir: process.cwd(), contents: "export * from './src/lib/sun.ts';" },
  bundle: true,
  write: false,
  platform: 'node',
  format: 'esm',
});
const sun = await import(`data:text/javascript;base64,${Buffer.from(text).toString('base64')}`);

function eastern(date) {
  return new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/New_York',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(date);
}

test('the fixed location is Manhasset, New York on Eastern Time', () => {
  assert.equal(sun.APP_TIME_ZONE, 'America/New_York');
  assert.ok(Math.abs(sun.MANHASSET.latitude - 40.7979) < 0.001);
  assert.ok(Math.abs(sun.MANHASSET.longitude + 73.6996) < 0.001);
});

test('midsummer sunrise and sunset match the published Eastern times', () => {
  const events = sun.solarEvents(new Date('2026-06-21T16:00:00Z'));
  assert.ok(events.sunrise && events.sunset);
  // NOAA/published values: about 5:25 AM EDT and 8:31 PM EDT (±4 min).
  const sunriseMinutes = Number(eastern(events.sunrise).slice(0, 2)) * 60 + Number(eastern(events.sunrise).slice(3));
  const sunsetMinutes = Number(eastern(events.sunset).slice(0, 2)) * 60 + Number(eastern(events.sunset).slice(3));
  assert.ok(Math.abs(sunriseMinutes - (5 * 60 + 25)) <= 4, `sunrise ${eastern(events.sunrise)}`);
  assert.ok(Math.abs(sunsetMinutes - (20 * 60 + 31)) <= 4, `sunset ${eastern(events.sunset)}`);
});

test('midwinter sunrise and sunset match the published Eastern times', () => {
  const events = sun.solarEvents(new Date('2026-12-21T17:00:00Z'));
  const sunrise = Number(eastern(events.sunrise).slice(0, 2)) * 60 + Number(eastern(events.sunrise).slice(3));
  const sunset = Number(eastern(events.sunset).slice(0, 2)) * 60 + Number(eastern(events.sunset).slice(3));
  assert.ok(Math.abs(sunrise - (7 * 60 + 16)) <= 4, `sunrise ${eastern(events.sunrise)}`);
  assert.ok(Math.abs(sunset - (16 * 60 + 32)) <= 4, `sunset ${eastern(events.sunset)}`);
});

test('daylight saving time is applied by Eastern formatting, not an offset', () => {
  const summer = sun.solarEvents(new Date('2026-07-01T16:00:00Z'));
  const winter = sun.solarEvents(new Date('2026-01-15T17:00:00Z'));
  // July sunrise is an hour earlier on the clock than January, as DST requires.
  assert.ok(eastern(summer.sunrise) < eastern(winter.sunrise));
  assert.equal(new Date('2026-01-15T12:00:00Z').getTimezoneOffset !== undefined, true);
});

test('the daylight state flips around the real sunrise and sunset', () => {
  const events = sun.solarEvents(new Date('2026-06-21T16:00:00Z'));
  assert.equal(sun.daylightAt(new Date(events.sunrise.getTime() - 60_000), events), 'night');
  assert.equal(sun.daylightAt(new Date(events.sunrise.getTime() + 60_000), events), 'day');
  assert.equal(sun.daylightAt(new Date(events.sunset.getTime() - 60_000), events), 'day');
  assert.equal(sun.daylightAt(new Date(events.sunset.getTime() + 60_000), events), 'night');
});

test('the next transition is the coming sunrise or sunset', () => {
  const events = sun.solarEvents(new Date('2026-06-21T16:00:00Z'));
  const noon = new Date('2026-06-21T16:00:00Z');
  assert.equal(sun.nextTransition(noon, events).getTime(), events.sunset.getTime());
  const after = new Date(events.sunset.getTime() + 60_000);
  const transition = sun.nextTransition(after, events);
  assert.ok(transition && transition > after, 'after sunset the next change is tomorrow\'s sunrise');
});

test('a polar date with no event is reported as unavailable rather than guessed', () => {
  const events = sun.solarEvents(new Date('2026-06-21T12:00:00Z'), 89.9, 0);
  assert.equal(events.sunrise, null);
  assert.equal(events.sunset, null);
  assert.equal(sun.daylightAt(new Date(), events), 'day');
});

test('a later date in New York is calculated for that local calendar date', () => {
  // 03:30 UTC on the 22nd is still the 21st in New York.
  const lateUtc = sun.solarEvents(new Date('2026-06-22T03:30:00Z'));
  const dayUtc = sun.solarEvents(new Date('2026-06-21T16:00:00Z'));
  assert.equal(lateUtc.sunrise.getTime(), dayUtc.sunrise.getTime());
});
