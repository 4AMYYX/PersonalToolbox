import test from 'node:test';
import assert from 'node:assert/strict';
import { createGlassMap } from '../src/renderer/core/liquid-glass-map.js';

const pixel = (map, x, y) => [...map.data.slice((y * map.width + x) * 4, (y * map.width + x) * 4 + 4)];

test('玻璃位移图中心保持中性，文字中心区域不发生背景扭曲', () => {
  const map = createGlassMap(160, 100, 20);
  assert.deepEqual(pixel(map, 80, 50), [128, 128, 128, 255]);
  assert.deepEqual(pixel(map, 40, 40), [128, 128, 128, 255]);
});
test('玻璃四边具有相反方向的位移，边缘不是单纯模糊', () => {
  const map = createGlassMap(160, 100, 20);
  assert.ok(pixel(map, 5, 50)[0] < 128);
  assert.ok(pixel(map, 154, 50)[0] > 128);
  assert.ok(pixel(map, 80, 5)[1] < 128);
  assert.ok(pixel(map, 80, 94)[1] > 128);
});
test('圆角以双通道折射，玻璃外部保持中性', () => {
  const map = createGlassMap(160, 100, 20);
  assert.deepEqual(pixel(map, 0, 0), [128, 128, 128, 255]);
  assert.ok(pixel(map, 10, 10)[0] < 128 && pixel(map, 10, 10)[1] < 128);
});
test('大窗口纹理大小有界，不按屏幕像素无限分配', () => {
  const map = createGlassMap(7680, 4320, 28);
  assert.equal(map.width, 256);
  assert.ok(map.height <= 256);
  assert.equal(map.data.length, map.width * map.height * 4);
});
test('细长胶囊有最小采样精度，按钮折射与面板可区分', () => {
  const map = createGlassMap(1400, 32, 999, true);
  assert.equal(map.height, 16);
  assert.equal(map.scale, 18);
  assert.equal(createGlassMap(1400, 32, 999).scale, 26);
});
test('最小尺寸、方角和超大圆角都产生有效颜色通道', () => {
  for (const [w, h, r] of [[1, 1, 0], [40, 40, 999], [80, 24, 0]]) {
    const map = createGlassMap(w, h, r);
    assert.ok(map.data.every((value) => value >= 0 && value <= 255));
    for (let index = 3; index < map.data.length; index += 4) assert.equal(map.data[index], 255);
  }
});
test('拒绝非法玻璃尺寸，避免异常纹理分配', () => {
  for (const args of [[0, 2, 1], [-1, 3, 1], [2, Infinity, 1], [NaN, 2, 1], [2, 3, -1]]) {
    assert.throws(() => createGlassMap(...args), RangeError);
  }
});
