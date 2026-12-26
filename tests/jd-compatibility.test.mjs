import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { prepareJdRequest } from '../src/main/signers/jd.js';

// Captured from the original d1392fa signer, not calculated by the new code.
const vectors = JSON.parse(fs.readFileSync(new URL('./fixtures/jd-1.0.2-compatibility.json', import.meta.url)));
for (const vector of vectors) {
  test(`v1.0.2 老接口逐字段兼容：${vector.name}`, () => {
    assert.deepEqual(prepareJdRequest(structuredClone(vector.payload)), vector.expected);
  });
}
