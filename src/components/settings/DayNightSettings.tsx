// Automatic daytime and nighttime appearance.
//
// Times come from the real NOAA calculation for Manhasset, New York in
// America/New_York (so daylight saving is automatic). Each period has its own
// theme and optional wallpaper. Turning the mode off restores the manual theme
// exactly, because these fields never overwrite it.

import { useEffect, useState } from 'react';
import { Moon, Sun } from 'lucide-react';
import type { AppearanceSettings } from '../../lib/userData';
import { THEME_PRESETS } from '../../theme/palette';
import { formatEasternTime, solarEvents } from '../../lib/sun';
import { prepareWallpaper } from '../../lib/wallpaper';
import { isWallpaperDataUrl } from '../../lib/personalization';

export function DayNightSettings({
  draft,
  applyDraft,
}: {
  draft: AppearanceSettings;
  applyDraft: (patch: Partial<AppearanceSettings>) => void;
}) {
  const auto = draft.advanced.autoTheme;
  const [now, setNow] = useState(() => new Date());
  const events = solarEvents(now);
  const daylight = now >= (events.sunrise ?? now) && (!events.sunset || now < events.sunset);
  const [working, setWorking] = useState<'day' | 'night' | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Refresh across minute boundaries and date changes.
  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  const patchAuto = (value: Partial<AppearanceSettings['advanced']['autoTheme']>) =>
    applyDraft({ advanced: { ...draft.advanced, autoTheme: { ...auto, ...value } } });

  const pick = async (period: 'day' | 'night', file: File | null) => {
    if (!file) return;
    setWorking(period);
    setError(null);
    const result = await prepareWallpaper(file);
    setWorking(null);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    if (!isWallpaperDataUrl(result.dataUrl)) {
      setError('That image could not be used as a wallpaper.');
      return;
    }
    patchAuto(period === 'day' ? { dayWallpaper: result.dataUrl } : { nightWallpaper: result.dataUrl });
  };

  return (
    <div className="rounded-md border border-[var(--geegle-border)] p-3" data-auto-theme>
      <label className="flex items-start justify-between gap-3">
        <span>
          <span className="block text-sm">Automatic day and night</span>
          <span className="block text-xs text-[var(--geegle-muted)]">
            Switches at real sunrise and sunset in Manhasset, New York. Daytime uses
            the light palette and nighttime the dark palette. No location access is
            requested.
          </span>
        </span>
        <input
          type="checkbox"
          className="mt-1"
          checked={auto.enabled}
          aria-label="Automatic day and night appearance"
          onChange={(event) => patchAuto({ enabled: event.target.checked })}
        />
      </label>

      <div className="mt-2 flex flex-wrap items-center gap-3 text-xs text-[var(--geegle-muted)]">
        <span className="inline-flex items-center gap-1"><Sun size={13} /> Sunrise {formatEasternTime(events.sunrise)}</span>
        <span className="inline-flex items-center gap-1"><Moon size={13} /> Sunset {formatEasternTime(events.sunset)}</span>
        <span className="badge border border-[var(--geegle-border)]">
          Now: {daylight ? 'daytime' : 'nighttime'}
        </span>
      </div>

      {auto.enabled && (
        <div className="mt-3 space-y-3">
          <div>
            <p className="mb-1 text-xs text-[var(--geegle-muted)]">Daytime theme</p>
            <select
              className="input py-1 text-sm"
              value={auto.dayTheme}
              aria-label="Daytime theme"
              onChange={(event) => patchAuto({ dayTheme: event.target.value })}
            >
              {THEME_PRESETS.map((preset) => (
                <option key={preset.id} value={preset.id}>{preset.name}</option>
              ))}
            </select>
          </div>
          <div>
            <p className="mb-1 text-xs text-[var(--geegle-muted)]">Nighttime theme</p>
            <select
              className="input py-1 text-sm"
              value={auto.nightTheme}
              aria-label="Nighttime theme"
              onChange={(event) => patchAuto({ nightTheme: event.target.value })}
            >
              {THEME_PRESETS.map((preset) => (
                <option key={preset.id} value={preset.id}>{preset.name}</option>
              ))}
            </select>
          </div>
          <div className="grid grid-cols-2 gap-2">
            {(['day', 'night'] as const).map((period) => {
              const value = period === 'day' ? auto.dayWallpaper : auto.nightWallpaper;
              return (
                <div key={period}>
                  <p className="mb-1 text-xs capitalize text-[var(--geegle-muted)]">{period} wallpaper</p>
                  <div className="flex items-center gap-1">
                    <span className="flex h-8 w-12 shrink-0 items-center justify-center overflow-hidden rounded border border-[var(--geegle-border)] bg-neutral-100">
                      {value ? <img src={value} alt="" className="h-full w-full object-cover" /> : null}
                    </span>
                    <label className="btn-secondary cursor-pointer px-1.5 py-1 text-[11px]">
                      {working === period ? '…' : 'Choose'}
                      <input
                        type="file"
                        accept="image/png,image/jpeg,image/webp"
                        className="sr-only"
                        disabled={working !== null}
                        onChange={(event) => {
                          void pick(period, event.target.files?.[0] ?? null);
                          event.target.value = '';
                        }}
                      />
                    </label>
                    {value && (
                      <button
                        type="button"
                        className="text-[11px] underline underline-offset-2"
                        onClick={() => patchAuto(period === 'day' ? { dayWallpaper: null } : { nightWallpaper: null })}
                      >
                        Clear
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
          <p className="text-[11px] text-[var(--geegle-muted)]">
            Turning this off restores the theme selected above, unchanged.
          </p>
        </div>
      )}
      {error && <p className="mt-2 text-[11px] text-red-600 dark:text-red-400" role="alert">{error}</p>}
    </div>
  );
}
