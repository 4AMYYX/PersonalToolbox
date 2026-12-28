import test from 'node:test';
import assert from 'node:assert/strict';
import { generateJava } from '../src/shared/crypto/java-generator.js';
import { ALGORITHMS } from '../src/shared/crypto/catalog.js';

test('Java 示例包含步骤顺序和输入来源', () => {
  const code = generateJava({ input: 'abc', steps: [
    { algorithm: 'md5' }, { algorithm: 'base64-encrypt', source: 'text' }, { algorithm: 'sha256', source: 'bytes' }
  ] });
  assert.match(code, /public static void main/);
  assert.match(code, /MessageDigest\.getInstance\("MD5"\)\.digest\(inputBytes\)/);
  assert.doesNotMatch(code, /org\.bouncycastle/);
  assert.match(code, /encodeToString\(result1.getBytes\(UTF_8\)\)/);
  assert.match(code, /getInstance\("SHA-256"\).digest\(bytes2\)/);
  assert.match(code, /System.out.println\(result3\)/);
  assert.doesNotMatch(code, /SHA-384|SHA-512|SM3|Hmac|RSA/);
});
test('密钥默认使用环境变量，显式选择后才嵌入', () => {
  const config = { input: 'abc', steps: [{ algorithm: 'hmac-sha256', parameters: { key: 'private-key' } }] };
  assert.doesNotMatch(generateJava(config), /private-key/);
  assert.match(generateJava(config), /env\("STEP_1_KEY"\)/);
  assert.match(generateJava(config, { includeSecrets: true }), /private-key/);
  config.steps[0].parameters.key = '{apiSecret}';
  assert.match(generateJava(config), /env\("apiSecret"\)/);
});
test('所有算法都能生成 Java 示例，长输入分块', () => {
  for (const a of ALGORITHMS) assert.match(generateJava({ steps: [{ algorithm: a.id }] }), /System.out.println\(result1\)/, a.id);
  assert.match(generateJava({ input: '中'.repeat(5000), steps: [{ algorithm: 'md5' }] }), /new StringBuilder\(\).append/);
  assert.equal(generateJava({ steps: [] }), '');
});
