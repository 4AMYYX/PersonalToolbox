import test from 'node:test';
import assert from 'node:assert/strict';
import * as crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { hmac } from '@noble/hashes/hmac.js';
import { keccak_256 } from '@noble/hashes/sha3.js';
import { EnvironmentStore } from '../src/main/environment/store.js';
import { resolveVariable, variableReference } from '../src/shared/environment.js';
import { ALGORITHMS } from '../src/shared/crypto/catalog.js';
import { executeStep } from '../src/main/crypto/engine.js';

test('HMAC fixed hashes match independent implementations', () => {
  const message = Buffer.from('hello 中文'), key = 'secret123';
  for (const algorithm of ALGORITHMS.filter(a => a.kind === 'hmac')) {
    const actual = executeStep(algorithm.id, message, { key, keyFormat: 'utf8' }).text;
    const name = algorithm.hash;
    const expected = name === 'keccak256' ? Buffer.from(hmac(keccak_256, Buffer.from(key), message)).toString('hex')
      : crypto.getHashes().includes(name) ? crypto.createHmac(name, key).update(message).digest('hex') : null;
    assert.equal(actual.length > 0, true, algorithm.id);
    if (expected) assert.equal(actual, expected, algorithm.id);
  }
  assert.throws(() => executeStep('hmac-sha256', message, { key: '' }), /密钥/);
  assert.equal(executeStep('hmac-sha256', message, { key: '736563726574313233', keyFormat: 'hex' }).text,
    crypto.createHmac('sha256', key).update(message).digest('hex'));
});

test('references resolve exactly and interpolate only when requested', () => {
  const values = new Map([['host', { value: 'example.com' }]]);
  assert.equal(variableReference('{"a":1}'), null);
  assert.equal(resolveVariable('{host}', k => values.get(k)), 'example.com');
  assert.equal(resolveVariable('https://{host}/a', k => values.get(k)), 'https://{host}/a');
  assert.equal(resolveVariable('https://{host}/a', k => values.get(k), { interpolate: true }), 'https://example.com/a');
  assert.throws(() => resolveVariable('{missing}', k => values.get(k)), /不存在/);
});

test('environment secrets are encrypted, isolated and preserved on edit', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'toolbox-env-test-'));
  const file = path.join(dir, 'env.json');
  const store = new EnvironmentStore({ file: () => file, available: async () => true,
    encrypt: async s => Buffer.from(s).toString('base64'), decrypt: async s => Buffer.from(s, 'base64').toString() });
  try {
    await store.dispatch('save-var', { envId: 'default', name: 'secret', secret: true, value: 'private-value' });
    const disk = await fs.readFile(file, 'utf8');
    assert.equal(disk.includes('private-value'), false);
    assert.equal(JSON.stringify(await store.snapshot()).includes('private-value'), false);
    await store.dispatch('save-var', { envId: 'default', oldName: 'secret', name: 'renamed', secret: true, keepValue: true });
    assert.equal((await store.values()).get('renamed').value, 'private-value');
    const result = await store.dispatch('save-env', { name: '测试' });
    await store.dispatch('select', { envId: result.environments.at(-1).id });
    assert.equal((await store.values()).size, 0);
    await store.dispatch('select', { envId: 'default' });
    assert.equal((await store.values()).get('renamed').value, 'private-value');
  } finally {
    await fs.unlink(file).catch(() => {});
    await fs.rmdir(dir);
  }
});
