import { customAlphabet } from 'nanoid';

// The database enforces uniqueness. Random codes can collide even with
// 62^7 possible values, so the creation service retries duplicate inserts.
const ALPHABET = '0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ';

export function generateShortCode(length: number): string {
  const nanoid = customAlphabet(ALPHABET, length);
  return nanoid();
}

export function isValidShortCode(code: string): boolean {
  return /^[0-9a-zA-Z]{1,16}$/.test(code);
}
