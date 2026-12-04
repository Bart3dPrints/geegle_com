// The account's startup switch may resolve after the visitor has already used
// the local control. These are the orderings that decide who wins, exercised as
// real functions rather than source-text assertions.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  acceptStartupValue,
  beginStartupLoad,
  markStartupTouched,
} from '../src/lib/startupPreference.ts';

const fresh = (owner = 'account-a') => beginStartupLoad({ owner: undefined, touched: false }, owner);

test('a fresh account load may apply its value', () => {
  assert.equal(acceptStartupValue(fresh(), 'account-a', true, false), false);
  assert.equal(acceptStartupValue(fresh(), 'account-a', true, true), true);
});

test('a value that lands after the visitor used the switch is ignored', () => {
  const touched = markStartupTouched(fresh());
  assert.equal(acceptStartupValue(touched, 'account-a', true, true), null);
});

test('a failed read never writes or re-enables anything', () => {
  assert.equal(acceptStartupValue(fresh(), 'account-a', false, true), null);
});

test('switching accounts resets the claim and accepts the new account value', () => {
  const touched = markStartupTouched(fresh('account-a'));
  const switched = beginStartupLoad(touched, 'account-b');
  assert.deepEqual(switched, { owner: 'account-b', touched: false });
  assert.equal(acceptStartupValue(switched, 'account-b', true, true), true);
});

test('a stale response from the previous account is rejected', () => {
  const switched = beginStartupLoad(markStartupTouched(fresh('account-a')), 'account-b');
  assert.equal(acceptStartupValue(switched, 'account-a', true, false), null);
});

test('re-running the same account load keeps the visitor claim', () => {
  const touched = markStartupTouched(fresh('account-a'));
  assert.equal(beginStartupLoad(touched, 'account-a'), touched);
  assert.equal(acceptStartupValue(beginStartupLoad(touched, 'account-a'), 'account-a', true, false), null);
});

test('guest state is an owner too', () => {
  const guest = beginStartupLoad({ owner: undefined, touched: false }, null);
  assert.equal(acceptStartupValue(guest, null, true, false), false);
  assert.equal(acceptStartupValue(markStartupTouched(guest), null, true, true), null);
});

test('touching twice is idempotent', () => {
  const once = markStartupTouched(fresh());
  assert.equal(markStartupTouched(once), once);
});

