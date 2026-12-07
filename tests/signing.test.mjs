import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {
  buildHeaders,
  buildSignString,
  effectiveBody,
  md5HexUpper,
  signRequest,
  stripNewlines
} from '../src/renderer/tools/jos-tester/signing.js';

const VECTORS = [
  ['', 'D41D8CD98F00B204E9800998ECF8427E'],
  ['a', '0CC175B9C0F1B6A831C399E269772661'],
  ['abc', '900150983CD24FB0D6963F7D28E17F72'],
  ['message digest', 'F96B697D7CB7938D525A2F31AAF161D0'],
  ['abcdefghijklmnopqrstuvwxyz', 'C3FCD3D76192E4007DFB496CCA67E13B'],
  ['ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789', 'D174AB98D277D9F5A5611C2C9F419D9F'],
  [
    '12345678901234567890123456789012345678901234567890123456789012345678901234567890',
    '57EDF4A22BE3C955AC49DA2E2107B67A'
  ]
];

test('MD5 已知向量', () => {
  for (const [input, expected] of VECTORS) {
    assert.equal(md5HexUpper(input), expected, `MD5(${JSON.stringify(input)})`);
  }
});

test('MD5 与 Node crypto 对拍（含中文/emoji/长文本）', () => {
  const samples = ['中文签名', '😀 emoji 与 ünïcode', 'x'.repeat(10000), '}\n  "京东": "JOS"'];
  for (const sample of samples) {
    const expected = crypto.createHash('md5').update(sample, 'utf8').digest('hex').toUpperCase();
    assert.equal(md5HexUpper(sample), expected);
  }
});

test('签名串按官方顺序拼接，空 body 不带 body 段', () => {
  assert.equal(
    buildSignString({
      secret: 'sec',
      token: 'tok',
      appKey: 'key',
      timestamp: '1700000000000',
      body: '{"a":1}'
    }),
    'secX-JOS-Access-TokentokX-JOS-App-KeykeyX-JOS-Timestamp1700000000000body{"a":1}sec'
  );

  assert.equal(
    buildSignString({ secret: 'sec', token: 'tok', appKey: 'key', timestamp: '1', body: '' }),
    'secX-JOS-Access-TokentokX-JOS-App-KeykeyX-JOS-Timestamp1sec'
  );
});

test('报文换行剥离：空格与缩进保留，非法 JSON 原样返回', () => {
  const pretty = JSON.stringify({ waybillDTO: { weight: 1 } }, null, 2);
  assert.equal(stripNewlines('a\r\nb\nc'), 'abc');
  assert.equal(effectiveBody(pretty), pretty.replace(/[\r\n]/g, ''));
  assert.ok(!effectiveBody(pretty).includes('\n'));
  assert.ok(effectiveBody(pretty).includes('  '));

  const invalid = '{\n  "a": 1\n';
  assert.equal(effectiveBody(invalid), invalid);
});

test('signRequest：GET 不签名 body，时间戳固定时结果可复现', () => {
  const post = signRequest(
    { token: 't', appKey: 'k', secret: 's', method: 'POST', body: '{\n "a": 1\n}' },
    1700000000000
  );
  assert.equal(post.timestamp, '1700000000000');
  assert.equal(post.body, '{ "a": 1}');
  assert.equal(post.sign.length, 32);
  assert.match(post.sign, /^[0-9A-F]{32}$/);
  assert.equal(post.sign, md5HexUpper(post.signString));

  const get = signRequest(
    { token: 't', appKey: 'k', secret: 's', method: 'GET', body: '{"ignored":true}' },
    1700000000000
  );
  assert.equal(get.body, '');
  assert.ok(!get.signString.includes('body'));
  assert.equal(get.sign, md5HexUpper(get.signString));
});

test('请求头：9 个、顺序稳定、GET 不带 Content-Type', () => {
  const timestamp = '1700000000000';
  const headers = buildHeaders(
    { token: 'tok', appKey: 'key', identity: 'vender', body: '{"a":1}' },
    timestamp,
    'ABCDEF'
  );

  assert.deepEqual(Object.keys(headers), [
    'X-JOS-Access-Token',
    'X-JOS-App-Key',
    'X-JOS-Timestamp',
    'X-JOS-Sign',
    'X-JOS-Sign-Method',
    'X-JOS-Content-Type',
    'X-JOS-Request-Identity',
    'Accept',
    'Content-Type'
  ]);
  assert.equal(headers['X-JOS-Sign-Method'], 'md5');
  assert.equal(headers['X-JOS-Timestamp'], timestamp);
  assert.equal(headers['X-JOS-Request-Identity'], 'vender');

  const getHeaders = buildHeaders({ token: 'tok', appKey: 'key', identity: 'vender', body: '' }, timestamp, 'ABCDEF');
  assert.equal(getHeaders['Content-Type'], undefined);
  assert.equal(getHeaders['X-JOS-Content-Type'], undefined);
  assert.equal(Object.keys(getHeaders).length, 7);
});
