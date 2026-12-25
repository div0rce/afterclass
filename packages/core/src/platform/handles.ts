// @quad/core — the name an account carries before its player picks one.

/**
 * Every account is created with a name nobody chose: `user_` and ten hex digits (six after a clash).
 * Until the player picks their own, the account plays nothing and nobody else is shown it
 * (docs/API.md "A name first"). The shape is reserved: no player can pick a name that looks like one.
 */
export const PLACEHOLDER_HANDLE = /^user_[0-9a-f]{6,10}$/;

/** Whether this is the name an account was created with, not one its player chose. Any case. */
export const isPlaceholderHandle = (handle: string): boolean => PLACEHOLDER_HANDLE.test(handle.toLowerCase());

/** `error.details.reason` when a write is refused because the account has not picked its name yet. */
export const NAME_REQUIRED = 'name_required';
