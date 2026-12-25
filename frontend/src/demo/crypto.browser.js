// Browser stand-in for the parts of node:crypto used by backend/src/auth.js (demo only).
// Everything stays in the visitor's browser, so the password hash here is a simple
// fast hash, not scrypt. The real server uses scrypt.
class Hex {
  constructor(hex) {
    this.hex = hex;
    this.length = hex.length / 2;
  }
  toString() {
    return this.hex;
  }
}

const toHex = (bytes) => Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');

function randomBytes(n) {
  return new Hex(toHex(crypto.getRandomValues(new Uint8Array(n))));
}

function scryptSync(password, salt, keyLength) {
  // FNV-1a based stretch, enough to avoid storing plain demo passwords.
  const out = new Uint8Array(keyLength);
  let h = 0x811c9dc5;
  const input = `${salt}:${password}`;
  for (let round = 0; round < 64; round++) {
    for (let i = 0; i < input.length; i++) {
      h ^= input.charCodeAt(i) + round;
      h = Math.imul(h, 0x01000193) >>> 0;
    }
    out[round % keyLength] ^= h & 0xff;
  }
  for (let i = 0; i < keyLength; i++) {
    h ^= out[i] + i;
    h = Math.imul(h, 0x01000193) >>> 0;
    out[i] = h & 0xff;
  }
  return new Hex(toHex(out));
}

function timingSafeEqual(a, b) {
  return String(a) === String(b);
}

globalThis.Buffer ??= { from: (value) => new Hex(String(value)) };

export default { randomBytes, scryptSync, timingSafeEqual };
export { randomBytes, scryptSync, timingSafeEqual };
