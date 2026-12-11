import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createJsonFoldController,
  describeJsonValue,
  getJsonEntries
} from '../src/renderer/core/json-tree.js';

test('object summaries count direct properties and preserve JSON property order', () => {
  const value = JSON.parse('{"first":1,"nested":{"child":true},"last":null}');
  const description = describeJsonValue(value);

  assert.equal(description.kind, 'object');
  assert.equal(description.count, 3);
  assert.equal(description.summary, 'Object · 3 项');
  assert.deepEqual(getJsonEntries(value).map((entry) => entry.key), ['first', 'nested', 'last']);
});

test('array summaries count all element types and expose stable indices', () => {
  const value = JSON.parse('[null,true,7,"text",[],{}]');
  const description = describeJsonValue(value);

  assert.equal(description.kind, 'array');
  assert.equal(description.count, 6);
  assert.equal(description.summary, 'Array · 6 项');
  assert.deepEqual(getJsonEntries(value).map((entry) => entry.index), [0, 1, 2, 3, 4, 5]);
  assert.deepEqual(getJsonEntries(value, 2, 5).map((entry) => entry.value), [7, 'text', []]);
});

test('empty objects and arrays render as non-foldable containers', () => {
  for (const [json, kind, open, close] of [
    ['{}', 'object', '{', '}'],
    ['[]', 'array', '[', ']']
  ]) {
    const description = describeJsonValue(JSON.parse(json));
    assert.equal(description.kind, kind);
    assert.equal(description.count, 0);
    assert.equal(description.collapsible, false);
    assert.equal(description.open, open);
    assert.equal(description.close, close);
  }
});

test('all JSON primitives retain valid display text', () => {
  const cases = [
    ['"line\\n\\"quoted\\""', 'string'],
    ['0', 'number'],
    ['-12.5', 'number'],
    ['1e+30', 'number'],
    ['true', 'boolean'],
    ['false', 'boolean'],
    ['null', 'null']
  ];

  for (const [json, kind] of cases) {
    const value = JSON.parse(json);
    const description = describeJsonValue(value);
    assert.equal(description.kind, kind);
    assert.equal(description.text, JSON.stringify(value));
    assert.equal(description.collapsible, false);
  }
});

test('special and Unicode property names remain ordinary own properties', () => {
  const value = JSON.parse('{"__proto__":{"safe":true},"constructor":1,"quote\\\"key":2,"空 格":3}');
  const entries = getJsonEntries(value);

  assert.equal(describeJsonValue(value).count, 4);
  assert.deepEqual(entries.map((entry) => entry.key), ['__proto__', 'constructor', 'quote"key', '空 格']);
  assert.deepEqual(entries[0].value, { safe: true });
});

test('strings containing markup remain JSON text for safe text-node rendering', () => {
  const value = '<img src=x onerror=alert(1)>&"';
  const description = describeJsonValue(value);

  assert.equal(description.kind, 'string');
  assert.equal(description.text, JSON.stringify(value));
  assert.match(description.text, /^"<img/);
});

test('fold state defaults to every container expanded and supports manual reversible toggling', () => {
  const root = { data: [{ details: { value: 1 } }] };
  const original = JSON.stringify(root);
  const rootFold = createJsonFoldController(root, 0);
  const arrayFold = createJsonFoldController(root.data, 1);
  const objectFold = createJsonFoldController(root.data[0], 2);
  const deeplyNestedFold = createJsonFoldController(root.data[0].details, 3);

  assert.equal(rootFold.expanded, true);
  assert.equal(arrayFold.expanded, true);
  assert.equal(objectFold.expanded, true);
  assert.equal(deeplyNestedFold.expanded, true);
  assert.equal(objectFold.toggle(), false);
  assert.equal(objectFold.toggle(), true);
  assert.equal(JSON.stringify(root), original);
});

test('large payloads also start expanded and expose the complete detail count', () => {
  const value = { data: [1, 2, 3], ok: true };
  const fold = createJsonFoldController(value, 0);

  assert.equal(fold.expanded, true);
  assert.equal(describeJsonValue(value).summary, 'Object · 2 项');
  assert.equal(fold.toggle(), false);
});

test('empty containers cannot be toggled', () => {
  const objectFold = createJsonFoldController({}, 0);
  const arrayFold = createJsonFoldController([], 0);

  assert.equal(objectFold.expanded, false);
  assert.equal(objectFold.toggle(), false);
  assert.equal(arrayFold.toggle(), false);
});

test('wide arrays preserve stable slices for indexed expansion', () => {
  const value = Array.from({ length: 10_000 }, (_, index) => index);
  const description = describeJsonValue(value);
  const firstPage = getJsonEntries(value, 0, 100);
  const nextPage = getJsonEntries(value, 100, 200);

  assert.equal(description.count, 10_000);
  assert.equal(firstPage.length, 100);
  assert.equal(firstPage[0].index, 0);
  assert.equal(firstPage[99].index, 99);
  assert.equal(nextPage[0].index, 100);
  assert.equal(nextPage[99].value, 199);
});

test('deep nested structures remain open at every level without recursive traversal', () => {
  let value = 0;
  for (let depth = 0; depth < 15_000; depth += 1) value = { next: value };

  let node = value;
  let inspected = 0;
  while (node && typeof node === 'object') {
    const description = describeJsonValue(node);
    assert.equal(description.count, 1);
    assert.equal(createJsonFoldController(node, inspected).expanded, true);
    node = getJsonEntries(node, 0, 1)[0].value;
    inspected += 1;
  }
  assert.equal(inspected, 15_000);
});

test('duplicate object keys follow JSON.parse semantics', () => {
  const value = JSON.parse('{"key":1,"key":2}');
  const entries = getJsonEntries(value);

  assert.equal(describeJsonValue(value).count, 1);
  assert.deepEqual(entries, [{ index: 0, key: 'key', value: 2 }]);
});
