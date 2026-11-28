import { hash, verify } from '@node-rs/argon2';
import crypto from 'node:crypto';

// Argon2id with OWASP-recommended parameters.
const opts = { memoryCost: 19456, timeCost: 2, parallelism: 1 };

export const hashPassword = (plain: string) => hash(plain, opts);
export async function verifyPassword(hashStr: string, plain: string) {
  try {
    return await verify(hashStr, plain);
  } catch {
    return false;
  }
}

/** A hash of a random password, used to keep timing equal when a user does not exist. */
let dummyHash: Promise<string> | undefined;
export const getDummyHash = () => (dummyHash ??= hashPassword(crypto.randomBytes(16).toString('hex')));

export const randomToken = (bytes = 32) => crypto.randomBytes(bytes).toString('base64url');
export const sha256 = (s: string) => crypto.createHash('sha256').update(s).digest('hex');
export function safeEqual(a: string, b: string) {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  return ab.length === bb.length && crypto.timingSafeEqual(ab, bb);
}
