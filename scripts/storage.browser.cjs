'use strict';
// Serve only the built file. Use a fresh origin and never touch a user's history.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { chromium, webkit, devices } = require('playwright');
const url = 'https://pptx-storage.invalid/';
const pptx = 'examples/sample-presentation.pptx';
const html = process.argv[2] || 'dist/index.html';

async function inspect(page) {
  return page.evaluate(async () => {
    function read(request) {
      return new Promise((resolve, reject) => {
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
    }
    const db = await read(indexedDB.open('pptx-version-control-local-repository'));
    try {
      const stores = ['projects', 'commits', 'refs', 'objects'];
      const tx = db.transaction(stores);
      const rows = await Promise.all(stores.map(name => read(tx.objectStore(name).getAll())));
      return { counts: rows.map(batch => batch.length), types: rows[3].map(record => record.data.constructor.name) };
    } finally { db.close(); }
  });
}

async function save(page) {
  await page.locator('#saveVersionButton').click();
  await page.waitForFunction(() => document.querySelector('#historyList .history-row') ||
    document.querySelector('#statusChip').dataset.tone === 'error');
}

async function checkSavedMergeRecovery(page) {
  await page.locator('#newProjectButton').click();
  await page.locator('#projectImportInput').setInputFiles('test/fixtures/merge-lineage.pptxvc');
  await page.locator('#projectState').waitFor();
  // Relationship parts in this fixture begin with a UTF-8 BOM. WebKit must
  // render the slide itself, even when the semantic text is already available.
  await page.locator('#previewTab').click();
  await page.waitForFunction(() => document.querySelector('#previewHost').textContent.includes('Release target: 12 items'));
  await page.locator('#mergeTab').click();
  await page.locator('#analyzeMergeButton').click();
  await page.locator('#openConflictResolverButton').click();
  // This fixture has both a semantic conflict and a slide relationship conflict.
  await page.locator('#useTheirsButton').click();
  await page.locator('#resolverContinueButton').click();
  await page.locator('#resolverNote').waitFor();
  await page.locator('#useTheirsButton').click();
  await page.locator('#resolverContinueButton').click();
  await page.locator('#resolverReady').waitFor();
  await page.evaluate(() => {
    // Fail the first branch read after the merge transaction commits.
    const put = IDBObjectStore.prototype.put, get = IDBObjectStore.prototype.get;
    IDBObjectStore.prototype.put = function (record, ...args) {
      if (this.name === 'commits' && record.parents.length === 2) {
        IDBObjectStore.prototype.put = put;
        this.transaction.addEventListener('complete', () => {
          IDBObjectStore.prototype.get = function (...keys) {
            if (this.name !== 'refs') return get.apply(this, keys);
            IDBObjectStore.prototype.get = get;
            throw new DOMException('Test failure after commit', 'AbortError');
          };
        }, { capture: true, once: true });
      }
      return put.call(this, record, ...args);
    };
  });
  await page.locator('#resolverContinueButton').click();
  await page.locator('#emptyState').waitFor();
  assert.match(await page.locator('#appToastMessage').textContent(), /Merge saved/);
  await page.locator('#appToastAction').click();
  await page.locator('#historyList .history-row').nth(2).waitFor();
  if (!await page.locator('#exportProjectButton').isVisible()) await page.locator('#projectTools > summary').click();
  const [download] = await Promise.all([page.waitForEvent('download'), page.locator('#exportProjectButton').click()]);
  const backup = JSON.parse(fs.readFileSync(await download.path(), 'utf8'));
  const merges = backup.commits.filter(commit => commit.parents.length === 2);
  assert.equal(merges.length, 1);
  assert.equal(merges[0].id, backup.refs.find(ref => ref.name === 'refs/heads/main').commitId);
}

async function check(engine, inject) {
  const browser = await engine.launch();
  try {
    const context = await browser.newContext({
      ...(engine === webkit ? devices['iPhone 15'] : {}), locale: 'en-US', acceptDownloads: true
    });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
    await page.route('**/*', route => {
      if (route.request().url() === url && route.request().isNavigationRequest()) {
        return route.fulfill({ path: html, contentType: 'text/html' });
      }
      if (route.request().url().startsWith('blob:' + url)) return route.continue();
      errors.push('Unexpected request ' + route.request().url());
      return route.abort();
    });
    await page.goto(url);
    await page.locator('#localProjectList .empty-help').waitFor();
    await page.locator('#pptxInput').setInputFiles(pptx);
    await page.locator('#projectNameInput').fill('Storage test');
    await page.locator('#commitMessageInput').fill('Keep this note');
    await page.locator('#commitMessageInput').blur();
    if (inject) {
      // Throw on the SECOND object, after the first put has been queued.
      await page.evaluate(() => {
        const put = IDBObjectStore.prototype.put;
        const seen = new WeakSet();
        window.attempts = [];
        IDBObjectStore.prototype.put = function (record, ...rest) {
          if (this.name === 'objects') {
            if (!seen.has(this.transaction)) {
              seen.add(this.transaction);
              attempts.push(record.data.constructor.name);
            } else if (window.failure === 'retry-quota') {
              const name = record.data instanceof Blob ? 'DataCloneError' : 'QuotaExceededError';
              throw new DOMException('Test failure during retry', name);
            } else if (record.data instanceof Blob) {
              throw new DOMException('Test write failure', window.failure);
            }
          }
          return put.call(this, record, ...rest);
        };
      });
      for (const failure of ['QuotaExceededError', 'SecurityError', 'UnknownError', 'retry-quota']) {
        await page.evaluate(name => { window.failure = name; window.attempts = []; }, failure);
        await save(page);
        const expected = failure === 'retry-quota' ? ['File', 'ArrayBuffer'] : ['File'];
        assert.deepEqual(await page.evaluate(() => attempts), expected);
        assert.deepEqual((await inspect(page)).counts, [0, 0, 0, 0], 'aborted write left partial data');
        assert.match(await page.locator('#statusText').textContent(), /Could not save/);
        assert.equal(await page.locator('#commitMessageInput').inputValue(), 'Keep this note');
        assert.equal(await page.locator('#saveVersionButton').isEnabled(), true);
      }
      await page.evaluate(() => { window.failure = 'DataCloneError'; window.attempts = []; });
    }
    await save(page);
    const saved = await inspect(page);
    assert.deepEqual(saved.counts, [1, 1, 2, 3], engine.name() + ' must save one complete revision');
    if (inject) {
      assert.deepEqual(await page.evaluate(() => attempts), ['File', 'ArrayBuffer']);
      assert.deepEqual(saved.types, Array(3).fill('ArrayBuffer'));
      assert.match(await page.locator('#appToastMessage').textContent(), /privately.*\.pptxvc/);
    } else if (engine === chromium) {
      assert.ok(saved.types.every(t => ['Blob', 'File'].includes(t)), 'retain native storage where supported');
    }
    await page.reload();
    await page.locator('[data-open-project]').click();
    await page.locator('#historyList .history-row').waitFor();
    await page.locator('#projectTools > summary').click();
    // Reading every ArrayBuffer at once would load the user's entire repository into memory.
    await page.evaluate(async () => {
      await new Promise((resolve, reject) => {
        const req = indexedDB.open('pptx-version-control-local-repository');
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const db = req.result;
          const tx = db.transaction('objects', 'readwrite');
          tx.oncomplete = () => { db.close(); resolve(); };
          tx.onabort = () => { db.close(); reject(tx.error); };
          tx.objectStore('objects').put({ id: 'orphan', size: 8, data: new ArrayBuffer(8) });
        };
      });
      const getAll = IDBObjectStore.prototype.getAll;
      window.readAllObjects = false;
      IDBObjectStore.prototype.getAll = function (...args) {
        if (this.name === 'objects') window.readAllObjects = true;
        return getAll.apply(this, args);
      };
    });
    await page.locator('#optimizeStorageButton').click();
    await page.waitForFunction(() => !document.querySelector('#optimizeStorageButton').disabled);
    assert.equal(await page.evaluate(() => window.readAllObjects), false);
    assert.deepEqual(await inspect(page), saved);
    const [download] = await Promise.all([page.waitForEvent('download'), page.locator('#exportProjectButton').click()]);
    const path = await download.path();
    const backup = JSON.parse(fs.readFileSync(path, 'utf8'));
    assert.equal(backup.commits[0].message, 'Keep this note');
    assert.deepEqual(Buffer.from(backup.objects.find(o => o.kind === 'pptx').data, 'base64'), fs.readFileSync(pptx));
    await page.locator('#newProjectButton').click();
    await page.locator('#projectImportInput').setInputFiles({
      name: 'test.pptxvc', mimeType: 'application/json', buffer: fs.readFileSync(path)
    });
    await page.locator('#projectState').waitFor();
    await page.locator('#historyList .history-row').waitFor();
    assert.deepEqual((await inspect(page)).counts, [2, 2, 4, 3]);
    if (!inject) await checkSavedMergeRecovery(page);
    assert.deepEqual(errors, []);
    console.log('PASS', engine.name(), inject ? 'rollback and retry' : 'native', saved.types, 'reload, export and restore');
  } finally { await browser.close(); }
}

(async () => {
  await check(webkit, false);
  await check(chromium, false);
  await check(chromium, true);
  await require('./branch-history.browser.cjs').checkBranchHistory(html);
})().catch(error => { console.error(error); process.exitCode = 1; });
