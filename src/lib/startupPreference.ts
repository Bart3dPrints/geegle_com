// Who owns the startup-animation switch while its account settings load.
//
// The device mirror is applied immediately; an account read may resolve much
// later. This state decides whether that late value still applies. It is pure
// so the orderings that matter (toggle before resolve, account switch, failed
// read, stale response) can be tested without a browser.

export interface StartupLoadState {
  owner: string | null | undefined;
  touched: boolean;
}

/** Start a load for `owner`; a new account resets the visitor's claim. */
export function beginStartupLoad(state: StartupLoadState, owner: string | null): StartupLoadState {
  return state.owner === owner ? state : { owner, touched: false };
}

/** The visitor used the switch: their choice owns the rest of this session. */
export function markStartupTouched(state: StartupLoadState): StartupLoadState {
  return state.touched ? state : { ...state, touched: true };
}

/**
 * Accept a loaded account value only when the response belongs to the current
 * account, the read succeeded and the visitor has not used the switch since
 * that account started loading. `null` means keep the current local value.
 */
export function acceptStartupValue(
  state: StartupLoadState,
  requestOwner: string | null,
  loaded: boolean,
  value: boolean,
): boolean | null {
  if (state.owner !== requestOwner || state.touched || !loaded) return null;
  return value;
}
