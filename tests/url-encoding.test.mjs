import test from 'node:test';
import assert from 'node:assert/strict';
import { runPipeline } from '../src/main/crypto/engine.js';
import { algorithmById, defaultParameters } from '../src/shared/crypto/catalog.js';

function run(input, algorithm, variant = 'component') {
  return runPipeline({ input, steps: [{ id: 1, algorithm, parameters: { variant } }] });
}
function value(input, algorithm, variant) {
  const result = run(input, algorithm, variant);
  assert.equal(result.error, null);
  return result.results[0].text;
}

test('URL 编解码卡片属于对应页面，默认使用组件模式', () => {
  assert.equal(algorithmById('url-encode').page, 'encrypt');
  assert.equal(algorithmById('url-decode').page, 'decrypt');
  assert.equal(defaultParameters('url-encode').variant, 'component');
});
test('URL 组件处理中文、保留字符和加号', () => {
  const input = '中文 a+b/&=%';
  const encoded = value(input, 'url-encode');
  assert.equal(encoded, '%E4%B8%AD%E6%96%87%20a%2Bb%2F%26%3D%25');
  assert.equal(value(encoded, 'url-decode'), input);
  assert.equal(value('a+b', 'url-decode'), 'a+b');
});
test('URL 表单处理空格和字面加号', () => {
  assert.equal(value('a b+c', 'url-encode', 'form'), 'a+b%2Bc');
  assert.equal(value('a+b%2Bc', 'url-decode', 'form'), 'a b+c');
});
test('完整 URI 保留分隔符', () => {
  const input = 'https://example.com/中文?q=你好&x=1#top';
  const encoded = value(input, 'url-encode', 'uri');
  assert.ok(encoded.startsWith('https://example.com/'));
  assert.equal(value(encoded, 'url-decode', 'uri'), input);
});
test('非法百分号和 UTF-8 报错，后续步骤停止', () => {
  for (const input of ['%', '%GG', '%E0%A4']) {
    const result = runPipeline({ input, steps: [{ id: 1, algorithm: 'url-decode' }, { id: 2, algorithm: 'md5' }] });
    assert.match(result.error.message, /URL 编码无效/);
    assert.equal(result.results.length, 0);
  }
});
test('URL 编码可与摘要组合', () => {
  const result = runPipeline({ input: '中文', steps: [{ id: 1, algorithm: 'url-encode' }, { id: 2, algorithm: 'md5' }] });
  assert.equal(result.error, null);
  assert.equal(result.results[0].text, '%E4%B8%AD%E6%96%87');
  assert.equal(result.results[1].text, value('%E4%B8%AD%E6%96%87', 'md5'));
});
