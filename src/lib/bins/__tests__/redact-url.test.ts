import { describe, it, expect } from 'vitest';
import { redactUrl } from '../parsing';

describe('redactUrl', () => {
  it('drops the query string', () => {
    expect(redactUrl('https://council.example/bins?postcode=ZZ1+1ZZ&uprn=123456789')).toBe(
      'https://council.example/bins',
    );
  });
  it('masks UPRN and postcode path segments', () => {
    expect(redactUrl('https://council.example/bins/lookup/123456789')).toBe(
      'https://council.example/bins/lookup/:id',
    );
    expect(redactUrl('https://council.example/address/ZZ1%201ZZ')).toBe(
      'https://council.example/address/:id',
    );
  });
  it('accepts URL objects and survives junk', () => {
    expect(redactUrl(new URL('https://council.example/a/b'))).toBe('https://council.example/a/b');
    expect(redactUrl('not a url')).toBe('<url>');
  });
});
