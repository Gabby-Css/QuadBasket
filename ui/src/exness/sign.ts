/**
 * Signs requests the way the Exness Trading API asks: Ed25519 over a small JSON description of the request.
 * Pure arithmetic, so it works the same in every shell. The private key never leaves the device.
 */
import * as ed from '@noble/ed25519';
import { sha256, sha512 } from '@noble/hashes/sha2.js';

ed.hashes.sha512 = sha512;

export interface ApiKey { id: string; seed: Uint8Array }

const utf8 = (s: string) => new TextEncoder().encode(s);
export const base64url = (b: Uint8Array) => btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const fromHex = (s: string) => Uint8Array.from(s.match(/../g)!, (h) => parseInt(h, 16));
/** The fixed first 16 bytes of an Ed25519 private key in PKCS#8 form. */
const PKCS8 = '302e020100300506032b657004220420';

/**
 * Takes the private key as Exness shows it (128 hex characters), or as a PEM file for a key made by hand.
 * Returns the 32 secret bytes, or throws with a sentence a person can act on.
 */
export function readKey(text: string): Uint8Array {
  const hex = text.replace(/\s+/g, '').toLowerCase();
  if (/^[0-9a-f]{128}$/.test(hex)) {
    const seed = fromHex(hex.slice(0, 64));
    // The second half is the matching public key, which catches a mistyped or half-copied key
    if (base64url(ed.getPublicKey(seed)) !== base64url(fromHex(hex.slice(64)))) throw new Error('This private key is damaged. Copy it again in full.');
    return seed;
  }
  if (/^[0-9a-f]{64}$/.test(hex)) return fromHex(hex);
  const body = text.replace(/-----[A-Z ]+-----/g, '').replace(/\s+/g, '');
  try {
    const raw = Uint8Array.from(atob(body), (c) => c.charCodeAt(0));
    const head = Array.from(raw.slice(0, 16), (b) => b.toString(16).padStart(2, '0')).join('');
    if (raw.length === 48 && head === PKCS8) return raw.slice(16);
  } catch { /* not base64 */ }
  throw new Error('This does not look like an Exness private key. It is 128 letters and numbers.');
}

/** A new key for each request that changes something, so a repeat on the way can never trade twice. */
export function requestKey(): string {
  return 'qb-' + Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(16).padStart(2, '0')).join('');
}

/** `path` includes the query, exactly as it is sent. `time` is in milliseconds. */
export function signedHeaders(key: ApiKey, method: string, path: string, body: string, idempotency: string, time: number): Record<string, string> {
  const data = utf8(JSON.stringify({
    api_key: key.id, idempotency_key: idempotency, timestamp: time, sign_version: 1, method, path, body_hash: base64url(sha256(utf8(body))),
  }));
  return {
    'EXN-API-KEY': key.id,
    'EXN-IDEMPOTENCY-KEY': idempotency,
    'EXN-TIMESTAMP': String(time),
    'EXN-SIGN-VERSION': '1',
    'EXN-DATA': base64url(data),
    'EXN-SIGN': base64url(ed.sign(data, key.seed)),
  };
}
