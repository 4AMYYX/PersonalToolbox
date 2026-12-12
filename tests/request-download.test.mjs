import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequestDownloadOptions } from '../src/renderer/tools/jos-tester/request-download.js';

test('请求报文下载保留当前显示文本并识别 JSON、XML、文本扩展名', () => {
  const formattedJson = '{\n  "ready": true\n}';
  const json = createRequestDownloadOptions({ apiId: 'postWaybill', body: formattedJson, now: 123 });
  assert.equal(json.title, '保存请求报文');
  assert.equal(json.defaultName, 'postWaybill-123.json');
  assert.equal(json.content, formattedJson);

  const xml = createRequestDownloadOptions({ apiId: 'listCarriers', body: '\n<root/>', now: 456 });
  assert.equal(xml.defaultName, 'listCarriers-456.xml');
  assert.equal(xml.content, '\n<root/>');

  const text = createRequestDownloadOptions({ body: 'not json or xml', now: 789 });
  assert.equal(text.defaultName, 'request-789.txt');
  assert.equal(text.content, 'not json or xml');
});

test('空白请求报文不会创建下载对话框参数', () => {
  assert.equal(createRequestDownloadOptions({ body: ' \n\t' }), null);
});
