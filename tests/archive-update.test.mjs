import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { zipSync,unzipSync } from 'fflate';
import { UpdateBridge } from '../src/main/archive-update/bridge.js';
import { prepareUpdateFixtures,archiveEntries } from './helpers/archive-update-fixtures.mjs';

const root = await fs.mkdtemp(path.join(os.tmpdir(),'toolbox-update-tests-'));
const resources = path.resolve('resources/archive-update');
const core = JSON.parse(await fs.readFile(path.join(resources,'core.json'),'utf8'));
const bridge = new UpdateBridge({ java:path.join(resources,'runtime/bin/java.exe'),jar:path.join(resources,core.jar),resources,tempRoot:path.join(root,'snapshots') });
const hash = data => createHash('sha256').update(data).digest('hex');
const fixture = await prepareUpdateFixtures(root);
const plan = (sources,target) => bridge.request('plan',{sources,target});
try {
  await test('Java core handshake and local CFR availability',async()=>{ const result=await bridge.request('ping'); assert.equal(result.protocol,1);assert.equal(result.cfr.available,true); });
  await test('class identity comes from bytecode, not the imported filename',async()=>{
    const p=await plan([fixture.renamed],fixture.jar); assert.equal(p.items[0].fqn,'example.deep.Sample');assert.equal(p.items[0].action,'update-class');assert.equal(p.items[0].destination.entryPath,'example/deep/Sample.class');
  });
  await test('JAR update overwrites existing class, preserves other entries, and creates a new package by default',async()=>{
    const before=await fs.readFile(fixture.jar),p=await plan([fixture.new.file],fixture.jar);
    assert.ok(p.items.some(i=>i.autoCollected));
    const result=await bridge.request('execute',{planId:p.planId,mode:'patched'});
    assert.equal(result.verification.passed,true);assert.equal(hash(await fs.readFile(fixture.jar)),hash(before));
    const entries=await archiveEntries(result.outputPath);
    assert.deepEqual(Buffer.from(entries['example/deep/Sample.class']),await fs.readFile(fixture.new.file));
    assert.equal(new TextDecoder().decode(entries['keep/config.txt']),'unchanged');
    await assert.rejects(bridge.request('execute',{planId:p.planId,mode:'patched'}),/已执行/);
  });
  await test('overwrite preserves a byte-identical backup and old/new snapshots remain available after update',async()=>{
    const target=path.join(root,'overwrite.jar');await fs.copyFile(fixture.jar,target);
    const before=await fs.readFile(target),p=await plan([fixture.new.file],target);
    const result=await bridge.request('execute',{planId:p.planId,mode:'overwrite'});
    assert.equal(hash(await fs.readFile(result.backupPath)),hash(before));
    const diff=await bridge.request('diff',{planId:p.planId,itemId:p.items[0].id});
    assert.ok(diff.oldText.includes('old-'));assert.ok(diff.newText.includes('new-'));assert.ok(diff.oldText.length>1000);assert.equal(diff.hasOld,true);
  });
  await test('WAR class conflicts require explicit location; direct classes and inner JARs update correctly',async()=>{
    const p=await plan([fixture.new.file],fixture.war);
    assert.ok(p.summary.unresolved>0);await assert.rejects(bridge.request('execute',{planId:p.planId,mode:'patched'}),/冲突/);
    for(const item of p.items) await bridge.request('select-candidate',{planId:p.planId,itemId:item.id,candidateId:item.candidates.find(c=>c.container==='nested-jar').candidateId});
    const result=await bridge.request('execute',{planId:p.planId,mode:'patched'}),outer=await archiveEntries(result.outputPath),inner=unzipSync(outer['WEB-INF/lib/target-1.0.jar']);
    assert.deepEqual(Buffer.from(inner['example/deep/Sample.class']),await fs.readFile(fixture.new.file));
    assert.deepEqual(Buffer.from(outer['WEB-INF/classes/example/deep/Sample.class']),await fs.readFile(fixture.old.file));
    const direct=await plan([fixture.new.file],fixture.war);
    for(const item of direct.items) await bridge.request('select-candidate',{planId:direct.planId,itemId:item.id,candidateId:item.candidates.find(c=>c.container!=='nested-jar').candidateId});
    const output=await bridge.request('execute',{planId:direct.planId,mode:'patched'});
    assert.deepEqual(Buffer.from((await archiveEntries(output.outputPath))['WEB-INF/classes/example/deep/Sample.class']),await fs.readFile(fixture.new.file));
  });
  await test('whole JAR update matches versionless name and replaces the entire embedded JAR',async()=>{
    const p=await plan([fixture.newJar],fixture.war);assert.equal(p.items[0].action,'replace-jar');assert.equal(p.items[0].strategy,'basename');
    const result=await bridge.request('execute',{planId:p.planId,mode:'patched'});
    assert.deepEqual(Buffer.from((await archiveEntries(result.outputPath))['WEB-INF/lib/target-1.0.jar']),await fs.readFile(fixture.newJar));
    const diff=await bridge.request('diff',{planId:p.planId,itemId:p.items[0].id}); assert.ok(diff.oldText.includes('Sample.class')); assert.ok(diff.newText.includes('Sample.class'));
  });
  await test('unmatched JAR always blocks until user chooses add, including an empty WAR',async()=>{
    for(const target of [fixture.war,fixture.emptyWar]){
      const p=await plan([fixture.unmatched],target),item=p.items[0];assert.equal(item.manualJarDecision,true);assert.equal(p.canExecute,false);
      await assert.rejects(bridge.request('execute',{planId:p.planId,mode:'patched'}),/冲突/);
      await bridge.request('select-candidate',{planId:p.planId,itemId:item.id,candidateId:item.candidates.find(c=>c.strategy==='default-new').candidateId});
      const result=await bridge.request('execute',{planId:p.planId,mode:'patched'});
      assert.deepEqual(Buffer.from((await archiveEntries(result.outputPath))['WEB-INF/lib/completely-other.jar']),await fs.readFile(fixture.unmatched));
    }
  });
  await test('unmatched JAR can explicitly replace an existing JAR without adding a guessed path',async()=>{
    const p=await plan([fixture.unmatched],fixture.war),item=p.items[0];
    const chosen=await bridge.request('select-candidate',{planId:p.planId,itemId:item.id,candidateId:item.candidates.find(c=>c.strategy==='manual-replace').candidateId});
    assert.equal(chosen.items[0].action,'replace-jar');assert.equal(chosen.canExecute,true);
    const result=await bridge.request('execute',{planId:p.planId,mode:'patched'}),entries=await archiveEntries(result.outputPath);
    assert.deepEqual(Buffer.from(entries['WEB-INF/lib/target-1.0.jar']),await fs.readFile(fixture.unmatched));assert.ok(!entries['WEB-INF/lib/completely-other.jar']);
  });
  await test('signed packages, malformed sources, duplicate inputs and changed source fingerprints fail before writes',async()=>{
    const signed=await plan([fixture.new.file],fixture.signedJar);assert.ok(signed.items.every(i=>i.blocked));await assert.rejects(bridge.request('execute',{planId:signed.planId,mode:'patched'}),/签名/);
    await assert.rejects(plan([fixture.malformed],fixture.jar),/解析失败/);
    await assert.rejects(plan([fixture.new.file,fixture.renamed],fixture.jar),/重复/);
    const source=path.join(root,'Fingerprint.class');await fs.copyFile(fixture.new.file,source);const p=await plan([source],fixture.jar);await fs.appendFile(source,'x');
    await assert.rejects(bridge.request('execute',{planId:p.planId,mode:'patched'}),/源文件.*变化/);
  });
  await test('changed target fingerprints fail; released plans cannot be executed',async()=>{
    const target=path.join(root,'changed.jar');await fs.copyFile(fixture.jar,target);const p=await plan([fixture.new.file],target);await fs.appendFile(target,'x');
    await assert.rejects(bridge.request('execute',{planId:p.planId,mode:'patched'}),/目标包.*变化/);
    const q=await plan([fixture.new.file],fixture.jar);await bridge.request('release-plan',{planId:q.planId});await assert.rejects(bridge.request('diff',{planId:q.planId,itemId:q.items[0].id}),/不存在或已过期/);
  });
  for(const point of ['write','after-backup','after-commit']) await test(`transaction rollback preserves the original package on ${point} failure`,async()=>{
    const worker=new UpdateBridge({java:path.join(resources,'runtime/bin/java.exe'),jar:path.join(resources,core.jar),resources,tempRoot:path.join(root,`fault-${point}`),env:{CODEDIFF_FAULT_POINT:point,CODEDIFF_FAULT_AFTER_BYTES:'0'}});
    try {
      const target=path.join(root,`rollback-${point}.jar`);await fs.copyFile(fixture.jar,target);const before=hash(await fs.readFile(target));
      const p=await worker.request('plan',{sources:[fixture.new.file],target});
      await assert.rejects(worker.request('execute',{planId:p.planId,mode:'overwrite'}),/故障|中断/);
      assert.equal(hash(await fs.readFile(target)),before);
    }finally{await worker.stop();}
  });
  await test('provided JAR/WAR samples work on temporary copies; original archives remain byte-identical',async()=>{
    const samples='C:/Users/YYYYX/Desktop/test/jar-res';
    for(const name of await fs.readdir(samples)){
      if(!/\.(jar|war)$/i.test(name))continue;
      const original=path.join(samples,name),bytes=await fs.readFile(original),entries=unzipSync(bytes),kind=path.extname(name);
      const target=path.join(root,`real-sample${kind}`);await fs.writeFile(target,bytes);
      let source;
      if(kind==='.jar'){
        const className=Object.keys(entries).find(n=>n.endsWith('.class')&&!n.includes('$')&&!n.startsWith('META-INF/'));
        source=path.join(root,'RealSample.class');await fs.writeFile(source,entries[className]);
      }else{
        const nested=Object.keys(entries).find(n=>n.startsWith('WEB-INF/lib/')&&n.endsWith('.jar'));
        source=path.join(root,path.basename(nested));await fs.writeFile(source,entries[nested]);
      }
      const p=await plan([source],target);assert.ok(p.canExecute);
      const output=await bridge.request('execute',{planId:p.planId,mode:'patched'});assert.equal(output.verification.passed,true);
      assert.equal(hash(await fs.readFile(original)),hash(bytes));assert.equal(hash(await fs.readFile(target)),hash(bytes));
    }
  });
} finally { await bridge.stop(); await fs.rm(root,{recursive:true,force:true}); }
