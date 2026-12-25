import { describe, expect, it } from 'vitest';
import { platform } from '@quad/core';
import { isValidHandle } from './names.js';

describe('the name an account is created with', () => {
  it('is user_ and ten hex digits, or six after a clash, in any case', () => {
    for (const handle of ['user_0123456789', 'user_abcdef0123', 'user_0a1b2c', 'USER_0A1B2C3D4E']) expect(platform.isPlaceholderHandle(handle), handle).toBe(true);
  });

  it('is not a name a player picked, even one that starts the same way', () => {
    for (const handle of ['ana', 'user', 'user_', 'user_friendly', 'user_12345', 'user_0123456789a', 'user_0123-4567', 'xuser_0123456789', 'superuser_012345']) {
      expect(platform.isPlaceholderHandle(handle), handle).toBe(false);
    }
  });
});

describe('a username', () => {
  it('is 3 to 24 letters, digits, underscores or hyphens', () => {
    for (const name of ['ana', 'scarlet_knight', 'a-b-c', 'x'.repeat(24)]) expect(isValidHandle(name), name).toBe(true);
    for (const name of ['', 'ab', 'x'.repeat(25), 'two words', 'ana!']) expect(isValidHandle(name), name).toBe(false);
  });

  it('is never a reserved word or the shape of the name an account is created with', () => {
    for (const name of ['admin', 'Afterclass', 'user_0123456789', 'USER_0a1b2c']) expect(isValidHandle(name), name).toBe(false);
    expect(isValidHandle('user_friendly')).toBe(true);
  });
});
