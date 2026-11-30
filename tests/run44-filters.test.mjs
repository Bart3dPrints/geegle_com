// Run 4.4 advanced filters: tri-state metadata, combined facets and the
// explicit opt-in for entries whose details are unverified.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  EMPTY_FILTERS,
  activeFilterCount,
  applyAdvancedFilters,
  countFacets,
  filtersActive,
} from '../src/lib/catalogFilters.ts';

const entries = [
  { id: 'single', title: 'Single', path: '/games/single.html', categories: ['puzzle'], kind: 'game' },
  { id: 'couch', title: 'Couch', path: '/games/couch.html', categories: ['party'], kind: 'game' },
  { id: 'online', title: 'Online', path: '/games/online.html', categories: ['action'], kind: 'game' },
  { id: 'unknown', title: 'Unknown', path: '/games/unknown.html', categories: ['arcade'], kind: 'game' },
];

const caps = (id) => ({
  platform: id === 'unknown' ? 'unknown' : 'html5',
  inputs: id === 'unknown' ? null : id === 'couch' ? ['keyboard'] : ['mouse'],
  players: id === 'single' ? { min: 1, max: 1 } : id === 'couch' ? { min: 1, max: 4 } : null,
  singleplayer: id === 'unknown' ? null : true,
  multiplayer: id === 'couch' || id === 'online' ? true : id === 'unknown' ? null : false,
  localMultiplayer: id === 'couch' ? true : id === 'unknown' ? null : false,
  onlineMultiplayer: id === 'online' ? true : id === 'unknown' ? null : false,
  coop: id === 'couch' ? true : null,
  competitive: id === 'online' ? true : null,
});

const ids = (list) => list.map((entry) => entry.id);

test('empty filters change nothing and are not "active"', () => {
  assert.equal(filtersActive(EMPTY_FILTERS), false);
  assert.deepEqual(ids(applyAdvancedFilters(entries, EMPTY_FILTERS, caps)), ids(entries));
});

test('a positive capability filter excludes unknown instead of calling it unsupported', () => {
  const filters = { ...EMPTY_FILTERS, modes: ['multiplayer'] };
  assert.deepEqual(ids(applyAdvancedFilters(entries, filters, caps)), ['couch', 'online']);
  const withUnknown = { ...filters, includeUnknown: true };
  assert.deepEqual(ids(applyAdvancedFilters(entries, withUnknown, caps)), ['couch', 'online', 'unknown']);
});

test('player count matches a supported range', () => {
  assert.deepEqual(
    ids(applyAdvancedFilters(entries, { ...EMPTY_FILTERS, players: 4 }, caps)),
    ['couch']
  );
  assert.deepEqual(
    ids(applyAdvancedFilters(entries, { ...EMPTY_FILTERS, players: 2 }, caps)),
    ['couch']
  );
  assert.deepEqual(ids(applyAdvancedFilters(entries, { ...EMPTY_FILTERS, players: 1 }, caps)), [
    'single',
    'couch',
  ]);
});

test('values inside a facet are OR, facets combine with AND', () => {
  const orFilters = { ...EMPTY_FILTERS, inputs: ['keyboard', 'mouse'] };
  assert.deepEqual(ids(applyAdvancedFilters(entries, orFilters, caps)), ['single', 'couch', 'online']);

  const andFilters = {
    ...EMPTY_FILTERS,
    modes: ['multiplayer'],
    scopes: ['local'],
    inputs: ['keyboard'],
  };
  assert.deepEqual(ids(applyAdvancedFilters(entries, andFilters, caps)), ['couch']);
  assert.equal(activeFilterCount(andFilters), 3);
});

test('platform filtering keeps unknown out unless requested', () => {
  const web = { ...EMPTY_FILTERS, platforms: ['html5'] };
  assert.deepEqual(ids(applyAdvancedFilters(entries, web, caps)), ['single', 'couch', 'online']);
  assert.deepEqual(
    ids(applyAdvancedFilters(entries, { ...web, includeUnknown: true }, caps)),
    ['single', 'couch', 'online', 'unknown']
  );
});

test('facet counts describe the current view', () => {
  const counts = countFacets(entries, caps);
  assert.equal(counts.modes.multiplayer, 2);
  assert.equal(counts.scopes.local, 1);
  assert.equal(counts.scopes.online, 1);
  assert.equal(counts.players[1], 2);
  assert.equal(counts.players[4], 1);
  assert.equal(counts.inputs.keyboard, 1);
  assert.equal(counts.features.coop, 1);
});
