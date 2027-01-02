'use strict';
// Exercise the normal file-open, restore and backup UI in two tabs sharing IndexedDB.
// The fixture contains a real PPTX for each of three divergent saved versions.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {pathToFileURL} = require('node:url');
const {chromium} = require('playwright');
const fixture = 'test/fixtures/merge-lineage.pptxvc';
const main = 'refs/heads/main', other = 'refs/heads/audit-incoming';
const tip = (backup, branch) => backup.refs.find(r => r.name === branch)?.commitId;
const rows = p => p.locator('#historyList .history-row');
async function confirmRestore(page) {
  await page.locator('#historyTab').click();
  await page.locator('[data-version-details]').last().click();
  await page.locator('#versionRevertButton').click();
  await page.locator('#confirmRevertButton').click();
}
async function exportBackup(page) {
  const button = page.locator('#exportProjectButton');
  if (!await button.isVisible()) await page.locator('#projectTools > summary').click();
  const [download] = await Promise.all([page.waitForEvent('download'),button.click()]);
  return JSON.parse(fs.readFileSync(await download.path(),'utf8'));
}
async function checkBranchHistory(file='dist/index.html') {
  const browser = await chromium.launch();
  try {
    const ctx = await browser.newContext({locale:'en-US',acceptDownloads:true});
    ctx.setDefaultTimeout(12000);
    const url = pathToFileURL(path.resolve(file)).href, errors=[];
    const tab = async () => {const p=await ctx.newPage();p.on('pageerror',e=>errors.push(e.message));await p.goto(url);return p;};
    const a=await tab();
    await a.locator('#projectImportInput').setInputFiles(fixture);
    await rows(a).nth(1).waitFor({state:'attached'});
    // Imports may remap project-scoped commit IDs. Use the actual local lineage.
    const original=await exportBackup(a);
    const openPeer = async () => {const b=await tab();await b.locator('[data-open-project]').click();await rows(b).nth(1).waitFor({state:'attached'});return b;};
    const b=await openPeer(), stale=await openPeer();
    await b.locator('#branchSelect').selectOption(other);
    await b.locator('.history-message',{hasText:'Incoming synthetic version'}).waitFor({state:'attached'});
    assert.equal(await a.locator('#branchSelect').inputValue(), main);
    await confirmRestore(a);
    await rows(a).nth(2).waitFor({state:'attached'});
    await a.waitForFunction(()=>!document.querySelector('#confirmRevertButton').disabled);
    const saved=await exportBackup(a),byId=new Map(saved.commits.map(c=>[c.id,c]));
    const restored=byId.get(tip(saved,main));
    assert.deepEqual(restored.parents,[tip(original,main)]);
    assert.equal(restored.tree,original.commits.find(c=>c.parents.length===0).tree);
    assert.equal(tip(saved,other),tip(original,other));
    for(const c of original.commits) assert.ok(byId.has(c.id),c.message);
    assert.equal(saved.project.versionCount,saved.commits.length);
    // Same visible main tip as tab A had before restoring. A second restore must
    // report the stale view, not append to the wrong head or discard A's change.
    await confirmRestore(stale);
    await stale.locator('#appToastMessage',{hasText:'History changed in another tab'}).waitFor();
    await stale.locator('#cancelRevertButton').click();
    const after=await exportBackup(stale);
    assert.equal(tip(after,main),restored.id);
    assert.equal(after.commits.length,saved.commits.length);
    // The export is actually importable; the original second version is in its lineage.
    const c=await tab();
    const baseId=original.commits.find(c=>c.parents.length===0).id;
    await c.locator('#projectImportInput').setInputFiles({name:'roundtrip.pptxvc',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(after))});
    await rows(c).nth(2).waitFor({state:'attached'});
    const labels=await c.locator('.history-message').allTextContents();
    assert.ok(labels.some(s=>s.includes('Revised synthetic version')));
    assert.deepEqual(byId.get(tip(original,main)).parents,[baseId]);
    // A fresh version on a different branch remains possible, and its count
    // is based on the persisted project, not tab B's pre-restore copy.
    await b.locator('#pptxInput').setInputFiles('examples/sample-presentation.pptx');
    await b.locator('#commitMessageInput').fill('Independent incoming edit');
    await b.locator('#saveVersionButton').click();
    await b.locator('.history-message',{hasText:'Independent incoming edit'}).waitFor({state:'attached'});
    const parallel=await exportBackup(b);
    const branchTip=parallel.commits.find(c=>c.id===tip(parallel,other));
    assert.deepEqual(branchTip.parents,[tip(original,other)]);
    assert.equal(tip(parallel,main),restored.id);
    assert.equal(parallel.project.versionCount,parallel.commits.length);
    // The stale main tab can still read its input and note when a normal save is rejected.
    await stale.locator('#pptxInput').setInputFiles('examples/sample-presentation.pptx');
    await stale.locator('#commitMessageInput').fill('Keep my draft note');
    await stale.locator('#saveVersionButton').click();
    await stale.locator('#appToastMessage',{hasText:'History changed in another tab'}).waitFor();
    assert.equal(await stale.locator('#commitMessageInput').inputValue(),'Keep my draft note');
    const stillSaved=await exportBackup(b);
    assert.deepEqual(stillSaved.refs,parallel.refs);
    assert.deepEqual(stillSaved.commits,parallel.commits);
    assert.deepEqual(errors,[]);
    console.log('PASS: two-tab restore targets visible branch, stale restore is rejected, both histories survive backup/reopen; stale draft note and other branch preserved');
  } finally {await browser.close();}
}
module.exports={checkBranchHistory};
if(require.main===module)checkBranchHistory(process.argv[2]).catch(error=>{console.error(error);process.exitCode=1;});
