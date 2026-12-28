import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { generateKeyPairSync } from 'node:crypto';
import { generateJava } from '../src/shared/crypto/java-generator.js';
import { ALGORITHMS } from '../src/shared/crypto/catalog.js';
import { runPipeline, generateKeys } from '../src/main/crypto/engine.js';

const cp = process.env.JAVA_CRYPTO_CLASSPATH;
test('生成的 Java 代码与工具计算结果一致', { skip: !cp, timeout: 120000 }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'toolbox-java-test-'));
  const pair = generateKeyPairSync('rsa', { modulusLength: 2048,
    publicKeyEncoding: { type: 'spki', format: 'pem' }, privateKeyEncoding: { type: 'pkcs8', format: 'pem' } });
  const one = (algorithm, parameters = {}, input = 'abc') => ({ input, steps: [{ algorithm, parameters }] });
  const sm2 = await generateKeys({ kind: 'sm2' });
  const signed = runPipeline(one('sm2-sign', { key: sm2.privateKey })).results[0].text;
  const aes = { key: '11'.repeat(32), iv: '22'.repeat(12), autoIv: false, aad: 'test' };
  const aesCipher = runPipeline(one('aes-encrypt', aes)).results[0].text;
  const sm4 = { key: '11'.repeat(16), iv: '22'.repeat(16), autoIv: false };
  const sm4Cipher = runPipeline(one('sm4-encrypt', sm4)).results[0].text;
  const rsaCipher = runPipeline(one('rsa-encrypt', { key: pair.publicKey })).results[0].text;
  const sm2Cipher = runPipeline(one('sm2-encrypt', { key: sm2.publicKey })).results[0].text;
  const cases = [
    { input: '中文 a+b', steps: [{ algorithm: 'url-encode' }, { algorithm: 'md5' }, { algorithm: 'base64-encrypt' }] },
    one('md5', { length: 16, slice: 'last', letterCase: 'upper' }),
    one('sha256'), one('sha512-224'), one('sha3-256'), one('keccak256'), one('shake128', { length: 24 }), one('sm3'),
    one('hmac-sha256', { key: 'Jefe' }), one('hmac-sm3', { key: 'Jefe' }),
    one('hmac-sha256', { key: '{apiSecret}' }),
    one('hmac-keccak256', { key: 'Jefe' }),
    one('url-decode', { variant: 'form' }, 'a+b%2Bc'),
    one('aes-encrypt', { key: '11'.repeat(32), iv: '22'.repeat(12), autoIv: false, aad: 'test' }),
    one('sm4-encrypt', { key: '11'.repeat(16), iv: '22'.repeat(16), autoIv: false }),
    one('rsa-sign', { key: pair.privateKey, padding: 'pkcs1' }),
    one('aes-decrypt', aes, aesCipher),
    one('sm4-decrypt', sm4, sm4Cipher),
    one('rsa-decrypt', { key: pair.privateKey }, rsaCipher),
    one('sm2-decrypt', { key: sm2.privateKey }, sm2Cipher),
    one('sm2-verify', { key: sm2.publicKey, signature: signed }),
    one('sm2-sign', { key: sm2.privateKey })
  ];
  try {
    const files = cases.map((config, i) => {
      const name = 'Example' + i;
      const file = path.join(dir, name + '.java');
      fs.writeFileSync(file, generateJava(config, { includeSecrets: true }).replace('public class CryptoExample', 'public class ' + name));
      return file;
    });
    const catalogFiles = ALGORITHMS.map((algorithm, i) => {
      const name = 'Catalog' + i, file = path.join(dir, name + '.java');
      fs.writeFileSync(file, generateJava({ input: 'abc', steps: [{ algorithm: algorithm.id }] })
        .replace('public class CryptoExample', 'public class ' + name));
      return file;
    });
    const compiled = spawnSync('javac', ['-encoding', 'UTF-8', '-cp', cp, ...files, ...catalogFiles], { encoding: 'utf8' });
    assert.equal(compiled.status, 0, compiled.stderr);
    for (const [i, config] of cases.entries()) {
      const expectedConfig = structuredClone(config);
      if (expectedConfig.steps[0].parameters?.key === '{apiSecret}') expectedConfig.steps[0].parameters.key = 'Jefe';
      const expected = runPipeline(expectedConfig);
      assert.equal(expected.error, null, JSON.stringify(expected.error));
      const result = spawnSync('java', ['-Dfile.encoding=UTF-8', '-cp', dir + path.delimiter + cp, 'Example' + i],
        { encoding: 'utf8', env: { ...process.env, apiSecret: 'Jefe' } });
      assert.equal(result.status, 0, result.stderr);
      const output = result.stdout.replace(/\r?\n$/, '');
      if (config.steps[0].algorithm === 'sm2-sign') {
        const verified = runPipeline(one('sm2-verify', { key: sm2.publicKey, signature: output }));
        assert.equal(verified.results[0]?.text, 'true', 'Java SM2 签名由工具验签');
      } else assert.equal(output, expected.results.at(-1).text, 'case ' + i);
    }
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
