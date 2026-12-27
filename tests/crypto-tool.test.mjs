import test from 'node:test';
import assert from 'node:assert/strict';
import { ALGORITHMS } from '../src/shared/crypto/catalog.js';
import { executeStep, runPipeline, decodeInput, generateKeys } from '../src/main/crypto/engine.js';

const step = (id, algorithm, parameters = {}, source = '') => ({ id, algorithm, parameters, source });
const run = (input, steps, inputFormat = 'utf8') => runPipeline({ input, steps, inputFormat });
const output = (id, text, p = {}) => executeStep(id, Buffer.from(text), p).text;

test('摘要标准向量与格式', () => {
  assert.equal(output('md5','hello'), '5d41402abc4b2a76b9719d911017c592');
  assert.equal(output('md5','hello',{ length: 16, letterCase: 'upper' }), 'BC4B2A76B9719D91');
  assert.equal(output('sha256','abc'), 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  assert.equal(output('sm3','abc'), '66c7f0f462eeedd9d1f2d46bdc10e4e24167c4875cf2f7a2297da02b8f4ba8e0');
  assert.equal(output('sha3-256',''), 'a7ffc6f8bf1ed76651c14756a061d662f580ff4de43b49fa82d80a4b80f8434a');
  assert.equal(output('keccak256',''), 'c5d2460186f7233c927e7db2dcc703c0e500b653ca82273b7bfad8045d85a470');
  for (const a of ALGORITHMS.filter(x => x.kind === 'digest')) assert.ok(output(a.id, '中文').length > 0, a.id);
  assert.equal(output('shake128','abc',{ length: 16 }).length, 32);
  assert.throws(() => output('shake256','abc',{ length: 0 }));
});
test('编码、严格校验和多步顺序', () => {
  const r = run('hello', [step(1,'md5'),step(2,'base64-encrypt')]);
  assert.equal(r.error, null);
  assert.equal(r.results[1].text, Buffer.from('5d41402abc4b2a76b9719d911017c592').toString('base64'));
  const decoded = run('5Lit5paH', [step(1,'base64-decrypt')]);
  assert.equal(decoded.results[0].text, '中文');
  assert.throws(() => decodeInput('abc','hex'));
  assert.throws(() => decodeInput('@@@','base64'));
  const error = run('bad!', [step(1,'base64-decrypt'),step(2,'hex-decrypt')]);
  assert.equal(error.error.id, 1); assert.equal(error.results.length, 0);
});
test('AES 模式与 SM4 模式往返', () => {
  for (const [kind, modes, key] of [
    ['aes',['gcm','cbc','ctr','ecb'],'11'.repeat(32)],
    ['sm4',['cbc','ctr','ecb'],'0123456789abcdeffedcba9876543210']
  ]) for (const mode of modes) {
    const p = { key, mode, keyFormat: 'hex', autoIv: true };
    const encrypted = output(kind + '-encrypt', '中文 hello', p);
    const decrypted = output(kind + '-decrypt', encrypted, p);
    assert.equal(decrypted, '中文 hello', kind + '-' + mode);
  }
  const vector = executeStep('sm4-encrypt', Buffer.from('0123456789abcdeffedcba9876543210','hex'),
    { key: '0123456789abcdeffedcba9876543210', mode: 'ecb', padding: 'none', format: 'hex' });
  assert.equal(JSON.parse(vector.text).ciphertext, '681edf34d206965e86b3e94f536e4246');
  const p = { key: '11'.repeat(32), mode: 'gcm' };
  const pack = JSON.parse(output('aes-encrypt','secret',p)); pack.tag = '00'.repeat(16);
  assert.throws(() => output('aes-decrypt',JSON.stringify(pack),p), /解密失败/);
});
test('RSA 加解密和验签', async () => {
  const keys = await generateKeys({ kind: 'rsa', bits: 2048 });
  const cipher = output('rsa-encrypt','hello',{ key: keys.publicKey });
  assert.equal(output('rsa-decrypt',cipher,{ key: keys.privateKey }), 'hello');
  const signature = output('rsa-sign','hello',{ key: keys.privateKey, padding: 'pss' });
  assert.equal(output('rsa-verify','hello',{ key: keys.publicKey, signature, padding: 'pss' }), 'true');
  assert.equal(output('rsa-verify','wrong',{ key: keys.publicKey, signature, padding: 'pss' }), 'false');
});
test('SM2 加解密和签名', async () => {
  const keys = await generateKeys({ kind: 'sm2' });
  for (const order of ['c1c3c2','c1c2c3']) {
    const cipher = output('sm2-encrypt','中文 hello',{ key: keys.publicKey, order });
    assert.equal(output('sm2-decrypt',cipher,{ key: keys.privateKey, order }), '中文 hello');
  }
  const signature = output('sm2-sign','hello',{ key: keys.privateKey });
  assert.equal(output('sm2-verify','hello',{ key: keys.publicKey, signature }), 'true');
  assert.equal(output('sm2-verify','wrong',{ key: keys.publicKey, signature }), 'false');
});
test('两个页面算法范围', () => {
  assert.ok(ALGORITHMS.filter(a => a.page === 'decrypt').every(a => a.kind !== 'digest'));
  assert.equal(new Set(ALGORITHMS.map(a => a.id)).size, ALGORITHMS.length);
});
