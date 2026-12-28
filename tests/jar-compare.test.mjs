import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { zipSync,strToU8 } from 'fflate';
import { UpdateBridge } from '../src/main/archive-update/bridge.js';
import { prepareUpdateFixtures } from './helpers/archive-update-fixtures.mjs';

const root = await fs.mkdtemp(path.join(os.tmpdir(),'toolbox-jar-compare-'));
const resources = path.resolve('resources/archive-update');
const core = JSON.parse(await fs.readFile(path.join(resources,'core.json'),'utf8'));
const bridge = new UpdateBridge({java:path.join(resources,'runtime/bin/java.exe'),jar:path.join(resources,core.jar),resources,tempRoot:path.join(root,'snapshots')});
const files = await prepareUpdateFixtures(root);
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const before = await Promise.all([files.compareLeft,files.compareRight].map(async p => hash(await fs.readFile(p))));
const compare = (left=files.compareLeft,right=files.compareRight) => bridge.request('compare-jars',{left,right});
const diff = (result,name) => bridge.request('compare-jar-file',{comparisonId:result.comparisonId,name});
try {
  await test('JAR comparison classifies exact content by full entry path including additions/deletions and unchanged resources',async()=>{
    const result = await compare();
    assert.deepEqual(result.summary,{added:1,removed:1,modified:4,equal:1});
    assert.equal(result.items.find(i=>i.name==='example/deep/Sample.class').status,'modified');
    assert.equal(result.items.find(i=>i.name==='keep/config.txt').status,'equal');
    assert.deepEqual(await Promise.all([files.compareLeft,files.compareRight].map(async p=>hash(await fs.readFile(p)))),before);
  });
  await test('selected Java 8 class displays actual old/new decompiled code with read-only labels',async()=>{
    const result=await compare(),data=await diff(result,'example/deep/Sample.class');
    assert.match(data.oldText,/old-0/);assert.match(data.newText,/new-0/);assert.equal(data.leftLabel,'左侧 JAR');assert.equal(data.comparison,true);
  });
  await test('selected changed/added/removed text file has correct side and no all-file expansion',async()=>{
    const result=await compare(),changed=await diff(result,'changed.txt');
    assert.equal(changed.oldText,'old config');assert.equal(changed.newText,'new config');
    const added=await diff(result,'added.txt');assert.equal(added.oldText,'');assert.equal(added.newText,'added');
    const removed=await diff(result,'removed.txt');assert.equal(removed.oldText,'removed');assert.equal(removed.newText,'');
    assert.equal(removed.title,'removed.txt');
  });
  await test('binary files show exact hash/size information and reject filenames absent from the result',async()=>{
    const result=await compare(),data=await diff(result,'image.bin');
    assert.match(data.oldText,/SHA-256/);assert.notEqual(data.oldText,data.newText);
    await assert.rejects(diff(result,'../../not-imported.class'),/不在当前/);
  });
  await test('non-JAR extension and fake/corrupt JAR are rejected for both sides',async()=>{
    for(const bad of [files.new.file,files.war,files.invalidJar]){
      await assert.rejects(bridge.request('validate-jar',{path:bad}),/jar|JAR/);
      await assert.rejects(compare(bad,files.compareRight),/jar|JAR/);
      await assert.rejects(compare(files.compareLeft,bad),/jar|JAR/);
    }
  });
  await test('same JAR is valid and returns only equal entries; empty JAR is valid',async()=>{
    const same=await compare(files.jar,files.jar);assert.equal(same.summary.modified,0);assert.equal(same.summary.equal,3);
    const empty=path.join(root,'empty.jar');await fs.writeFile(empty,zipSync({}));
    const result=await compare(empty,empty);assert.equal(result.items.length,0);
  });
  await test('duplicate entry names and corrupted entry CRC are rejected instead of producing ambiguous results',async()=>{
    const duplicate=path.join(root,'duplicate.jar');
    const zip=Buffer.from(zipSync({'a.txt':strToU8('first'),'b.txt':strToU8('second')}));
    await fs.writeFile(duplicate,Buffer.from(zip.toString('latin1').replaceAll('b.txt','a.txt'),'latin1'));
    await assert.rejects(bridge.request('validate-jar',{path:duplicate}),/重复/);
    const corrupt=path.join(root,'bad-crc.jar'),crcZip=Buffer.from(zipSync({'entry.txt':strToU8('valid payload')}));
    const central=crcZip.indexOf(Buffer.from([0x50,0x4b,0x01,0x02]));crcZip[central+16]^=1;
    await fs.writeFile(corrupt,crcZip);
    await assert.rejects(compare(corrupt,files.jar),/校验失败/);
  });
  await test('comparison uses immutable snapshots even if original JAR is replaced; release invalidates file access',async()=>{
    const left=path.join(root,'snapshot-left.jar');await fs.copyFile(files.compareLeft,left);
    const result=await compare(left,files.compareRight);await fs.writeFile(left,zipSync({'changed.txt':strToU8('changed after comparison')}));
    assert.equal((await diff(result,'changed.txt')).oldText,'old config');
    await bridge.request('release-comparison',{comparisonId:result.comparisonId});
    await assert.rejects(diff(result,'changed.txt'),/失效/);
  });
} finally { await bridge.stop();await fs.rm(root,{recursive:true,force:true}); }
