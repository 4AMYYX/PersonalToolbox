import { createHash } from 'node:crypto';

// Compatibility with the existing Commons Codec Md5Crypt writer.
const ALPHABET = './0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
const LEGACY_SALT = 'EJASH192';
const md5 = (...parts) => {
  const hash = createHash('md5');
  for (const part of parts) hash.update(part);
  return hash.digest();
};

export function resSecret(input) {
  const password = Buffer.from(input), salt = Buffer.from(LEGACY_SALT);
  const alternate = md5(password, salt, password);
  const chunks = [password, Buffer.from('$1$'), salt];
  for (let n = password.length; n > 0; n -= 16) chunks.push(alternate.subarray(0, Math.min(n, 16)));
  for (let n = password.length; n > 0; n >>= 1) chunks.push(Buffer.from([n & 1 ? 0 : password[0]]));
  let digest = md5(...chunks);
  for (let i = 0; i < 1000; i++) {
    const parts = [i & 1 ? password : digest];
    if (i % 3) parts.push(salt);
    if (i % 7) parts.push(password);
    parts.push(i & 1 ? digest : password);
    digest = md5(...parts);
  }
  const encode = (a, b, c, count) => {
    let value = (a << 16) | (b << 8) | c, result = '';
    while (count--) { result += ALPHABET[value & 63]; value >>>= 6; }
    return result;
  };
  const d = digest;
  return '$1$' + LEGACY_SALT + '$' + [
    encode(d[0], d[6], d[12], 4), encode(d[1], d[7], d[13], 4),
    encode(d[2], d[8], d[14], 4), encode(d[3], d[9], d[15], 4),
    encode(d[4], d[10], d[5], 4), encode(0, 0, d[11], 2)
  ].join('');
}
