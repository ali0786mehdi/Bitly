import { generateShortCode, isValidShortCode } from '../src/utils/base62';

describe('base62 short code generation', () => {
  it('generates a code of the requested length', () => {
    const code = generateShortCode(7);
    expect(code).toHaveLength(7);
  });

  it('generates only URL-safe base62 characters', () => {
    const code = generateShortCode(10);
    expect(code).toMatch(/^[0-9a-zA-Z]+$/);
  });

  it('accepts both length boundaries and rejects overlong codes', () => {
    expect(isValidShortCode('0')).toBe(true);
    expect(isValidShortCode('A'.repeat(16))).toBe(true);
    expect(isValidShortCode('A'.repeat(17))).toBe(false);
  });

  it('validates well-formed short codes', () => {
    expect(isValidShortCode('aZ3kP1x')).toBe(true);
    expect(isValidShortCode('')).toBe(false);
    expect(isValidShortCode('has spaces')).toBe(false);
    expect(isValidShortCode('has/slash')).toBe(false);
  });
});
