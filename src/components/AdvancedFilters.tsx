// Advanced filter panel for the games library (Run 4.4).
//
// Facets are built from verified metadata: player count, single/multiplayer,
// local/online play, input methods, platform and gameplay characteristics.
// Unknown metadata is never presented as "not supported": it only appears when
// the visitor explicitly opts into unverified entries.

import { X } from 'lucide-react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import type { InputMethod, Platform } from '../data/metadataTypes';
import {
  INPUT_LABELS,
  PLATFORM_FAMILIES,
  PLATFORM_LABELS,
} from '../data/metadataTypes';
import {
  PLAYER_COUNT_OPTIONS,
  activeFilterCount,
  familyPlatforms,
  filtersActive,
  type AdvancedFilters as Filters,
  type FacetCounts,
  type GameMode,
  type GameplayFeature,
  type MultiplayerScope,
} from '../lib/catalogFilters';

function toggle<T>(list: T[], value: T): T[] {
  return list.includes(value) ? list.filter((item) => item !== value) : [...list, value];
}

interface ActiveChip {
  key: string;
  label: string;
  clear: () => void;
}

export function AdvancedFilters({
  filters,
  counts,
  open,
  resultCount,
  onChange,
}: {
  filters: Filters;
  counts: FacetCounts;
  open: boolean;
  resultCount: number;
  onChange: (next: Filters) => void;
}) {
  const reduceMotion = useReducedMotion();

  const chips: ActiveChip[] = [];
  if (filters.players) {
    chips.push({
      key: 'players',
      label: `${filters.players} player${filters.players === 1 ? '' : 's'}`,
      clear: () => onChange({ ...filters, players: null }),
    });
  }
  for (const mode of filters.modes) {
    chips.push({
      key: `mode-${mode}`,
      label: mode === 'singleplayer' ? 'Singleplayer' : 'Multiplayer',
      clear: () => onChange({ ...filters, modes: filters.modes.filter((m) => m !== mode) }),
    });
  }
  for (const scope of filters.scopes) {
    chips.push({
      key: `scope-${scope}`,
      label: scope === 'local' ? 'Local multiplayer' : 'Online multiplayer',
      clear: () => onChange({ ...filters, scopes: filters.scopes.filter((s) => s !== scope) }),
    });
  }
  for (const input of filters.inputs) {
    chips.push({
      key: `input-${input}`,
      label: INPUT_LABELS[input],
      clear: () => onChange({ ...filters, inputs: filters.inputs.filter((i) => i !== input) }),
    });
  }
  for (const platform of filters.platforms) {
    chips.push({
      key: `platform-${platform}`,
      label: PLATFORM_LABELS[platform],
      clear: () => onChange({ ...filters, platforms: filters.platforms.filter((p) => p !== platform) }),
    });
  }
  for (const feature of filters.features) {
    chips.push({
      key: `feature-${feature}`,
      label: feature === 'coop' ? 'Co-op' : 'Competitive',
      clear: () => onChange({ ...filters, features: filters.features.filter((f) => f !== feature) }),
    });
  }
  if (filters.includeUnknown) {
    chips.push({
      key: 'unknown',
      label: 'Including unverified',
      clear: () => onChange({ ...filters, includeUnknown: false }),
    });
  }

  const reset = () =>
    onChange({
      players: null,
      modes: [],
      scopes: [],
      inputs: [],
      platforms: [],
      features: [],
      includeUnknown: false,
    });

  const togglePlatformFamily = (platforms: Platform[]) => {
    const allSelected = platforms.every((platform) => filters.platforms.includes(platform));
    onChange({
      ...filters,
      platforms: allSelected
        ? filters.platforms.filter((platform) => !platforms.includes(platform))
        : [...new Set([...filters.platforms, ...platforms])],
    });
  };

  return (
    <div>
      <AnimatePresence initial={false}>
        {open && (
          <motion.div
            id="geegle-filter-panel"
            className="overflow-hidden"
            initial={reduceMotion ? false : { height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={reduceMotion ? { opacity: 1 } : { height: 0, opacity: 0 }}
            transition={{ duration: reduceMotion ? 0 : 0.2, ease: 'easeOut' }}
          >
            <div className="space-y-3 pt-2 text-xs" data-advanced-filters="">
              <fieldset>
                <legend className="mb-1 font-medium text-[var(--geegle-muted)]">Players</legend>
                <div className="flex flex-wrap gap-1.5">
                  {PLAYER_COUNT_OPTIONS.map((n) => {
                    const selected = filters.players === n;
                    return (
                      <button
                        key={n}
                        type="button"
                        aria-pressed={selected}
                        className={selected ? 'chip-active' : 'chip'}
                        onClick={() => onChange({ ...filters, players: selected ? null : n })}
                      >
                        {n === 4 ? '4+' : n}
                        <span className="ml-1 opacity-60">{counts.players[n] ?? 0}</span>
                      </button>
                    );
                  })}
                </div>
              </fieldset>

              <fieldset>
                <legend className="mb-1 font-medium text-[var(--geegle-muted)]">Play mode</legend>
                <div className="flex flex-wrap gap-1.5">
                  {(
                    [
                      ['singleplayer', 'Singleplayer', counts.modes.singleplayer],
                      ['multiplayer', 'Multiplayer', counts.modes.multiplayer],
                    ] as [GameMode, string, number][]
                  ).map(([value, label, count]) => {
                    const selected = filters.modes.includes(value);
                    return (
                      <button
                        key={value}
                        type="button"
                        aria-pressed={selected}
                        className={selected ? 'chip-active' : 'chip'}
                        onClick={() => onChange({ ...filters, modes: toggle(filters.modes, value) })}
                      >
                        {label}
                        <span className="ml-1 opacity-60">{count}</span>
                      </button>
                    );
                  })}
                  {(
                    [
                      ['local', 'Local', counts.scopes.local],
                      ['online', 'Online', counts.scopes.online],
                    ] as [MultiplayerScope, string, number][]
                  ).map(([value, label, count]) => {
                    const selected = filters.scopes.includes(value);
                    return (
                      <button
                        key={value}
                        type="button"
                        aria-pressed={selected}
                        className={selected ? 'chip-active' : 'chip'}
                        onClick={() => onChange({ ...filters, scopes: toggle(filters.scopes, value) })}
                      >
                        {label}
                        <span className="ml-1 opacity-60">{count}</span>
                      </button>
                    );
                  })}
                </div>
              </fieldset>

              <fieldset>
                <legend className="mb-1 font-medium text-[var(--geegle-muted)]">Input</legend>
                <div className="flex flex-wrap gap-1.5">
                  {(Object.keys(INPUT_LABELS) as InputMethod[]).map((input) => {
                    const selected = filters.inputs.includes(input);
                    return (
                      <button
                        key={input}
                        type="button"
                        aria-pressed={selected}
                        className={selected ? 'chip-active' : 'chip'}
                        onClick={() => onChange({ ...filters, inputs: toggle(filters.inputs, input) })}
                      >
                        {INPUT_LABELS[input]}
                        <span className="ml-1 opacity-60">{counts.inputs[input]}</span>
                      </button>
                    );
                  })}
                </div>
              </fieldset>

              <fieldset>
                <legend className="mb-1 font-medium text-[var(--geegle-muted)]">Platform</legend>
                <div className="flex flex-wrap gap-1.5">
                  {PLATFORM_FAMILIES.map((family) => {
                    const available = familyPlatforms(family, counts);
                    if (available.length === 0) return null;
                    const selected = available.every((platform) => filters.platforms.includes(platform));
                    return (
                      <button
                        key={family.key}
                        type="button"
                        aria-pressed={selected}
                        className={selected ? 'chip-active' : 'chip'}
                        onClick={() => togglePlatformFamily(available)}
                        title={available.map((platform) => PLATFORM_LABELS[platform]).join(', ')}
                      >
                        {family.label}
                        <span className="ml-1 opacity-60">
                          {available.reduce((total, platform) => total + (counts.platforms[platform] ?? 0), 0)}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </fieldset>

              <fieldset>
                <legend className="mb-1 font-medium text-[var(--geegle-muted)]">Gameplay</legend>
                <div className="flex flex-wrap gap-1.5">
                  {(
                    [
                      ['coop', 'Co-op', counts.features.coop],
                      ['competitive', 'Competitive', counts.features.competitive],
                    ] as [GameplayFeature, string, number][]
                  ).map(([value, label, count]) => {
                    const selected = filters.features.includes(value);
                    return (
                      <button
                        key={value}
                        type="button"
                        aria-pressed={selected}
                        className={selected ? 'chip-active' : 'chip'}
                        onClick={() => onChange({ ...filters, features: toggle(filters.features, value) })}
                      >
                        {label}
                        <span className="ml-1 opacity-60">{count}</span>
                      </button>
                    );
                  })}
                  <label className="ml-1 inline-flex cursor-pointer items-center gap-1.5 text-[var(--geegle-muted)]">
                    <input
                      type="checkbox"
                      className="h-3.5 w-3.5 accent-neutral-700"
                      checked={filters.includeUnknown}
                      onChange={(event) =>
                        onChange({ ...filters, includeUnknown: event.target.checked })
                      }
                    />
                    Include games with unverified details
                  </label>
                </div>
              </fieldset>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {filtersActive(filters) && (
        <div className="flex flex-wrap items-center gap-1.5 pb-1.5 pt-1" data-active-filters="">
          <span className="text-[11px] uppercase tracking-wide text-[var(--geegle-muted)]">
            {resultCount} {resultCount === 1 ? 'result' : 'results'}
          </span>
          {chips.map((chip) => (
            <button
              key={chip.key}
              type="button"
              onClick={chip.clear}
              className="chip inline-flex items-center gap-1"
              aria-label={`Remove filter: ${chip.label}`}
            >
              {chip.label}
              <X size={11} aria-hidden="true" />
            </button>
          ))}
          <button
            type="button"
            className="rounded px-1.5 py-1 text-xs text-[var(--geegle-muted)] underline-offset-2 hover:underline"
            onClick={reset}
          >
            Clear all
          </button>
          <span className="text-[11px] text-[var(--geegle-muted)]">
            {activeFilterCount(filters)} active
          </span>
        </div>
      )}
    </div>
  );
}
