// Sunrise and sunset for Geegle's automatic day/night appearance.
//
// Manhasset, New York is fixed (the owner's location); no browser geolocation
// or sensor permission is requested. The calculation is the NOAA solar
// position algorithm (the same one behind the published sunrise tables),
// accurate to roughly a minute at this latitude. Instants are real UTC
// timestamps, so daylight saving time is handled by the caller's
// America/New_York formatting rather than by an offset baked in here.

export const MANHASSET = { latitude: 40.7979, longitude: -73.6996 } as const;
export const APP_TIME_ZONE = 'America/New_York';

export interface SolarEvents {
  /** Sunrise instant, or null when the sun does not rise that day. */
  sunrise: Date | null;
  /** Sunset instant, or null when the sun does not set that day. */
  sunset: Date | null;
}

export type Daylight = 'day' | 'night';

const DEG = Math.PI / 180;
const ZENITH = 90.833; // official sunrise/sunset refraction + solar radius

function normalize(value: number, range: number): number {
  return ((value % range) + range) % range;
}

/** The calendar date at the location, which can differ from the UTC date. */
export function localDateParts(date: Date): { year: number; month: number; day: number; hour: number; minute: number } {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: APP_TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(date);
  const read = (type: Intl.DateTimeFormatPartTypes) =>
    Number(parts.find((part) => part.type === type)?.value ?? 0);
  // "24" is midnight in some ICU versions; both mean hour 0.
  const hour = read('hour') % 24;
  return { year: read('year'), month: read('month'), day: read('day'), hour, minute: read('minute') };
}

function dayOfYear(year: number, month: number, day: number): number {
  const start = Date.UTC(year, 0, 1);
  const current = Date.UTC(year, month - 1, day);
  return Math.floor((current - start) / 86_400_000) + 1;
}

/**
 * One solar event in UTC hours after 00:00 UTC of the given calendar date.
 * Returns null when the sun stays above or below the horizon all day.
 */
function eventHours(
  rising: boolean,
  year: number,
  month: number,
  day: number,
  latitude: number,
  longitude: number,
): number | null {
  const n = dayOfYear(year, month, day);
  const lngHour = longitude / 15;
  const t = n + ((rising ? 6 : 18) - lngHour) / 24;
  const m = 0.9856 * t - 3.289;
  let l = m + 1.916 * Math.sin(m * DEG) + 0.020 * Math.sin(2 * m * DEG) + 282.634;
  l = normalize(l, 360);

  let ra = Math.atan(0.91764 * Math.tan(l * DEG)) / DEG;
  ra = normalize(ra, 360);
  // Right ascension must share the ecliptic longitude's quadrant.
  const lQuadrant = Math.floor(l / 90) * 90;
  const raQuadrant = Math.floor(ra / 90) * 90;
  ra = (ra + (lQuadrant - raQuadrant)) / 15;

  const sinDec = 0.39782 * Math.sin(l * DEG);
  const cosDec = Math.cos(Math.asin(sinDec));
  const cosH =
    (Math.cos(ZENITH * DEG) - sinDec * Math.sin(latitude * DEG)) /
    (cosDec * Math.cos(latitude * DEG));
  // Above 1 the sun never rises; below -1 it never sets.
  if (cosH > 1 || cosH < -1) return null;

  const h = rising ? 360 - Math.acos(cosH) / DEG : Math.acos(cosH) / DEG;
  const localMeanTime = h / 15 + ra - 0.06571 * t - 6.622;
  return localMeanTime - lngHour;
}

function instantAt(year: number, month: number, day: number, hours: number): Date {
  return new Date(Date.UTC(year, month - 1, day) + hours * 3_600_000);
}

/**
 * The formula yields UTC hours in a 24-hour window. In the Americas the sunset
 * value wraps to just after midnight, which belongs to the next UTC day; adding
 * the day back is what makes the sunset instant later than the sunrise.
 */
function sunsetHoursOf(raw: number | null): number | null {
  if (raw === null) return null;
  return raw < 12 ? raw + 24 : raw;
}

/** Sunrise and sunset for the local calendar date containing `date`. */
export function solarEvents(
  date: Date = new Date(),
  latitude: number = MANHASSET.latitude,
  longitude: number = MANHASSET.longitude,
): SolarEvents {
  const { year, month, day } = localDateParts(date);
  const sunriseHours = eventHours(true, year, month, day, latitude, longitude);
  const sunsetHours = sunsetHoursOf(eventHours(false, year, month, day, latitude, longitude));
  return {
    sunrise: sunriseHours === null ? null : instantAt(year, month, day, sunriseHours),
    sunset: sunsetHours === null ? null : instantAt(year, month, day, sunsetHours),
  };
}

/** Whether `date` falls between sunrise and sunset. */
export function daylightAt(date: Date, events: SolarEvents): Daylight {
  if (!events.sunrise || !events.sunset) return 'day';
  return date >= events.sunrise && date < events.sunset ? 'day' : 'night';
}

/** The instant the current daylight state next changes, for scheduling. */
export function nextTransition(date: Date, events: SolarEvents): Date | null {
  const state = daylightAt(date, events);
  if (state === 'day' && events.sunset) return events.sunset;
  if (state === 'night' && events.sunrise) {
    if (date < events.sunrise) return events.sunrise;
    // The next sunrise is one day after the one already stored, regardless of
    // which side of midnight UTC the current instant sits on.
    return new Date(events.sunrise.getTime() + 86_400_000);
  }
  return null;
}

/** Formats an instant as an Eastern Time clock string, e.g. "5:25 AM". */
export function formatEasternTime(date: Date | null): string {
  if (!date) return '—';
  return new Intl.DateTimeFormat('en-US', {
    timeZone: APP_TIME_ZONE,
    hour: 'numeric',
    minute: '2-digit',
  }).format(date);
}
