import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { zipSync, strToU8 } from 'fflate';
import { parseCsv, writeCsv, compareTables } from '../src/shared/tabular/csv.js';
import { readRes, buildRes, decodeText } from '../src/main/res/archive.js';
import { resSecret } from '../src/main/res/md5-crypt.js';

test('CSV preserves quoted fields, multiline, BOM, empty trailing fields and line endings', () => {
  const text = '\ufeffname,value,empty\r\n"a,b","line 1\r\nline 2",\r\n';
  const doc = parseCsv(text);
  assert.deepEqual(doc.values[1], ['a,b', 'line 1\r\nline 2', '']);
  assert.equal(writeCsv(doc, []), text);
  const changed = writeCsv(doc, [{ row: 1, column: 1, value: 'x,"y"\nnext' }]);
  assert.deepEqual(parseCsv(changed).values[1], ['a,b', 'x,"y"\nnext', '']);
  assert.deepEqual(parseCsv('a,b,').values, [['a','b','']]);
  assert.throws(() => parseCsv('"unfinished'));
  assert.throws(() => writeCsv(doc, [{ row: 0, column: 0, value: 'bad' }]));
});

test('Datahub tab suffix and metadata survive edits', () => {
  const text = ['"#1\t"', '"#1\t","#2\t"', '"#1\t","#2\t","#3\t"', '"#1\t","#2\t","#3\t","#4\t"',
    '"# 序号\t","名称\t"', '"SEQNUM\t","name\t"', '"1\t","old\t"'].join('\r\n');
  const doc = parseCsv(text);
  assert.equal(doc.dataStart, 6);
  assert.equal(doc.tabSuffix, true);
  const changed = writeCsv(doc, [{ row: 6, column: 1, value: '新,"值"' }]);
  assert.equal(parseCsv(changed).values[6][1], '新,"值"');
  assert.equal(changed.split('\r\n').slice(0, 6).join('\r\n'), text.split('\r\n').slice(0, 6).join('\r\n'));
});

test('compare by row or composite key and report duplicate/missing keys', () => {
  const a = parseCsv('id,value\n1,A\n2,B');
  const b = parseCsv('id,value\n2,C\n1,A\n3,D');
  assert.equal(compareTables(a,b).length, 3);
  const pairs = compareTables(a,b,[0]);
  assert.deepEqual(pairs[0].different, [false,false]);
  assert.deepEqual(pairs[1].different, [false,true]);
  assert.equal(pairs[2].left, null);
  assert.throws(() => compareTables(a,parseCsv('id,value\n1,A\n1,B'),[0]), /重复/);
  assert.throws(() => compareTables(a,parseCsv('id,value\n,A'),[0]), /缺少/);
});

test('RES round trip preserves unrelated entries and updates secret', () => {
  const inner = zipSync({ 'a.csv': strToU8('id,value\r\n1,old'), 'other.bin': new Uint8Array([0,255,7]) });
  const outer = zipSync({ 'adapter.cfg': inner, 'res.config': strToU8('type : STANDARD_CONFIGS\r\nsecret : old\r\n'),
    'extra.bin': new Uint8Array([8,9]) });
  const archive = readRes(outer);
  const output = readRes(buildRes(archive, [{ table: 'a.csv', row: 1, column: 1, value: '新,"值"' }]));
  assert.equal(parseCsv(decodeText(output.inner['a.csv'])).values[1][1], '新,"值"');
  assert.deepEqual(output.inner['other.bin'], archive.inner['other.bin']);
  assert.deepEqual(output.outer['extra.bin'], archive.outer['extra.bin']);
  assert.ok(output.config.includes(resSecret(output.outer['adapter.cfg'])));
  assert.throws(() => buildRes(archive, [{ table: 'missing.csv', row: 1, column: 0, value: 'x' }]));
});

const fixtureDir = process.env.RES_FIXTURE_DIR || 'C:/Users/YYYYX/Desktop/test/diff-res';
const fixtures = fs.existsSync(fixtureDir) ? fs.readdirSync(fixtureDir).filter(n => n.toLowerCase().endsWith('.res')) : [];
test('local RES fixtures match legacy secret and survive edits', { skip: !fixtures.length }, () => {
  for (const name of fixtures) {
    const archive = readRes(fs.readFileSync(path.join(fixtureDir, name)));
    const stored = archive.config.split(/\r?\n/).find(line => /^\s*secret\s*:/i.test(line))?.split(':').slice(1).join(':').trim();
    assert.equal(stored, resSecret(archive.outer['adapter.cfg']), name);
    for (const table of archive.tables) {
      const doc = parseCsv(decodeText(archive.inner[table]));
      assert.equal(writeCsv(doc, []), doc.source);
      if (!doc.rows[doc.dataStart]?.length) continue;
      const output = readRes(buildRes(archive, [{ table, row: doc.dataStart, column: 0, value: '测试,"值"' }]));
      assert.equal(parseCsv(decodeText(output.inner[table])).values[doc.dataStart][0], '测试,"值"');
      for (const other of archive.tables.filter(n => n !== table)) assert.deepEqual(output.inner[other], archive.inner[other]);
    }
  }
});
