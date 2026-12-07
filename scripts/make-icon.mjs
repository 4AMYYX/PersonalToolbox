/**
 * 由 build/icon.svg 生成 build/icon.png 与多尺寸 build/icon.ico。
 * 依赖 sharp（仅图标生成时需要）：
 *   npm install --no-save sharp
 *   node scripts/make-icon.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const svg = path.join(root, 'build', 'icon.svg');
const png = path.join(root, 'build', 'icon.png');
const ico = path.join(root, 'build', 'icon.ico');
const SIZES = [16, 24, 32, 48, 64, 128, 256];

const source = fs.readFileSync(svg);
await sharp(source, { density: 384 }).resize(1024, 1024, { fit: 'contain' }).png({ compressionLevel: 9 }).toFile(png);

const images = await Promise.all(
  SIZES.map((size) => sharp(source, { density: 384 }).resize(size, size, { fit: 'contain' }).png().toBuffer())
);

const header = Buffer.alloc(6);
header.writeUInt16LE(0, 0);
header.writeUInt16LE(1, 2);
header.writeUInt16LE(SIZES.length, 4);

const entries = [];
let offset = 6 + 16 * SIZES.length;
for (let index = 0; index < SIZES.length; index += 1) {
  const size = SIZES[index];
  const data = images[index];
  const entry = Buffer.alloc(16);
  entry.writeUInt8(size === 256 ? 0 : size, 0);
  entry.writeUInt8(size === 256 ? 0 : size, 1);
  entry.writeUInt8(0, 2);
  entry.writeUInt8(0, 3);
  entry.writeUInt16LE(1, 4);
  entry.writeUInt16LE(32, 6);
  entry.writeUInt32LE(data.length, 8);
  entry.writeUInt32LE(offset, 12);
  entries.push(entry);
  offset += data.length;
}

fs.writeFileSync(ico, Buffer.concat([header, ...entries, ...images]));

const meta = await sharp(png).metadata();
console.log(`[icon] ${png} ${meta.width}x${meta.height} ${meta.channels} channels`);
console.log(`[icon] ${ico} ${SIZES.join('/')} · ${fs.statSync(ico).size} bytes`);
