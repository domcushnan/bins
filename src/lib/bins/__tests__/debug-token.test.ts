import { describe, expect, it } from 'vitest';
import { hasDebugToken } from '../debug-token';

const h = (v?: string) => new Headers(v === undefined ? {} : { 'x-bins-debug-token': v });

describe('hasDebugToken', () => {
  it('is false when no token is configured, even if a header is sent', () => {
    expect(hasDebugToken(h('anything'), undefined)).toBe(false);
    expect(hasDebugToken(h(''), '')).toBe(false);
  });
  it('matches only the exact token', () => {
    expect(hasDebugToken(h('test-token'), 'test-token')).toBe(true);
    expect(hasDebugToken(h('test-toke'), 'test-token')).toBe(false);
    expect(hasDebugToken(h('test-token-x'), 'test-token')).toBe(false);
    expect(hasDebugToken(h(), 'test-token')).toBe(false);
  });
});
