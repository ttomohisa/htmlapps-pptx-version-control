'use strict';
const assert = require('node:assert/strict');
const path = require('node:path');
const {pathToFileURL} = require('node:url');
const {chromium} = require('playwright');

async function repositoryKeys(page) {
  return page.evaluate(async () => {
    const read = request => new Promise((resolve, reject) => {
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const db = await read(indexedDB.open('pptx-version-control-local-repository'));
    try {
      const stores = Array.from(db.objectStoreNames);
      const tx = db.transaction(stores);
      return await Promise.all(stores.map(name => read(tx.objectStore(name).getAllKeys())));
    } finally {
      db.close();
    }
  });
}

async function checkSplit(page) {
  const stage = page.locator('#visualLayered');
  const handle = page.getByRole('slider', {name: /^(Split position|分割位置)$/});
  await page.locator('[data-visual-mode="split"]').click();
  await page.locator('#visualLayerTo[data-visual-state="ready"]').waitFor();
  // Tabbing from the last marker must reach the divider.
  await stage.locator('.visual-marker').last().focus();
  await page.keyboard.press('Tab');
  assert.ok(await handle.evaluate(el => el === document.activeElement));
  await stage.evaluate(el => el.scrollIntoView({block:'center'}));
  assert.equal(await handle.getAttribute('aria-label'), await page.locator('html').getAttribute('lang') === 'ja' ? '分割位置' : 'Split position');
  assert.match(await page.locator('#visualLayerFromLabel').textContent(), /v1/);
  assert.match(await page.locator('#visualLayerToLabel').textContent(), /v2/);
  // Hit-test the actual clipped layers, independent of CSS syntax or paint order.
  const sides = () => stage.evaluate(async el => {
    // Let the compositor apply the changed clip before hit-testing.
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const rect = el.getBoundingClientRect();
    return [.2,.8].map(position => {
      const layer = document.elementsFromPoint(rect.x + position * rect.width, rect.y + rect.height / 2)
        .find(node => node.classList.contains('visual-layer'));
      return layer?.textContent.match(/FY2027:\s*(\d+)/)?.[1];
    });
  });
  const size = () => stage.locator('.visual-layer > :first-child').evaluateAll(nodes =>
    nodes.map(node => [node.getBoundingClientRect().width, node.getBoundingClientRect().height]));
  assert.equal(await handle.getAttribute('aria-valuenow'), '50');
  assert.deepEqual(await sides(), ['145','165']);
  const dimensions = await size();
  for (const [key,value] of [['ArrowRight',51],['ArrowLeft',50],['ArrowUp',51],['ArrowDown',50],['PageUp',60],['PageDown',50],['Home',5],['ArrowLeft',5],['End',95],['ArrowRight',95]]) {
    await page.keyboard.press(key);
    assert.equal(await handle.getAttribute('aria-valuenow'), String(value));
    assert.equal(await handle.getAttribute('aria-valuetext'), value + '%');
    if (value === 5) assert.deepEqual(await sides(), ['165','165']);
    if (value === 95) assert.deepEqual(await sides(), ['145','145']);
    if (value === 5 || value === 95) {
      const markers = stage.locator('.visual-marker:not([inert])');
      const visible = value === 5 ? 'to' : 'from';
      assert.deepEqual(await markers.evaluateAll(nodes => nodes.map(node => node.dataset.side)), [visible, visible]);
    }
  }
  const grip = await handle.boundingBox(), area = await stage.boundingBox();
  await page.mouse.move(grip.x + grip.width/2, grip.y + grip.height/2);
  await page.mouse.down();
  await page.mouse.move(area.x + area.width/2, area.y + area.height/2, {steps:6});
  await page.mouse.up();
  assert.ok(Math.abs(Number(await handle.getAttribute('aria-valuenow')) - 50) < 1);
  assert.deepEqual(await sides(), ['145','165']);
  assert.deepEqual(await size(), dimensions, 'moving the divider must not resize either slide');
  await page.locator('[data-visual-mode="overlay"]').click();
  await page.waitForFunction(() => [...document.querySelectorAll('.visual-layer')].every(el => getComputedStyle(el).clipPath === 'none'));
  assert.equal(await handle.count(), 0);
  await page.locator('[data-visual-mode="side"]').click();
  await page.locator('#visualSideGrid').waitFor();
}

async function main() {
  const browser = await chromium.launch({executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH});
  try {
    for (const [locale, width] of [['en', 1360], ['ja', 320]]) {
      const context = await browser.newContext({locale, viewport: {width, height: 900}, offline: true});
      try {
        const page = await context.newPage();
        const errors = [], requests = [];
        page.on('pageerror', error => errors.push(error.message));
        page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
        page.on('request', request => { if (/^https?:/i.test(request.url())) requests.push(request.url()); });
        await page.goto(pathToFileURL(path.resolve(process.argv[2] || 'dist/index.html')).href);
        const open = page.locator('#openSampleButton');
        assert.equal(await open.isVisible(), true, 'home offers a one-click sample');
        const before = await repositoryKeys(page);
        for (let visit = 0; visit < 2; visit++) {
          await open.focus();
          await page.keyboard.press('Enter');
          await page.locator('#sampleState #visualFromHost[data-visual-state="ready"]').waitFor();
          await page.locator('#sampleState #visualToHost[data-visual-state="ready"]').waitFor();
          const selected = page.locator('.compare-slide-row[aria-current="true"]');
          assert.match(await selected.textContent(), /Revenue/);
          assert.match(await page.locator('#visualFromHost').textContent(), /FY2027:\s*145/);
          assert.match(await page.locator('#visualToHost').textContent(), /FY2027:\s*165/);
          for (const side of ['From','To']) {
            const markers = page.locator('#visual' + side + 'Markers .visual-marker');
            assert.equal(await markers.count(), 2, 'text and number changes on an inherited placeholder');
            const box = await markers.first().evaluate(el => [parseFloat(el.style.left), parseFloat(el.style.width)]);
            assert.deepEqual(box, [5,90], 'placeholder follows the slide master');
          }
          const number = page.locator('#visualToMarkers [data-category="number"]');
          await number.press('Enter');
          assert.equal(await page.locator('.visual-change-card[data-focused="true"]').getAttribute('data-marker-id'), await number.getAttribute('data-marker-id'));
          assert.equal(await page.locator('#saveVersionButton').isVisible(), false);
          assert.equal(await page.locator('#mobileActions').isVisible(), false);
          assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), true);
          await page.locator('#languageButton').click();
          assert.match(await page.locator('#diffMeta').innerText(), /1.*2/);
          assert.equal(await page.locator('#reviewNewValue').innerText(), '165');
          const titleBox = await page.locator('#reviewDelta').boundingBox();
          const frameBox = await page.locator('#visualFromFrame').boundingBox();
          assert.ok(titleBox.y >= 0 && frameBox.y + 80 < 700, 'delta and slide are in the initial viewport');
          if (visit === 0) await checkSplit(page);
          if (width <= 760) await page.locator('#reviewFilters > summary').click();
          await page.locator('#reportOpenButton').click();
          await page.locator('#reportDialog').waitFor();
          assert.equal(await page.locator('#reportIncludeNotes').isChecked(), false);
          assert.equal(await page.locator('#reportDownloadButton').isEnabled(), true);
          await page.keyboard.press('Escape');
          await page.locator('#reportDialog').waitFor({state: 'hidden'});
          if (width <= 760) {
            await page.locator('#reviewSlidePicker > summary').click();
          }
          await page.locator('.compare-slide-row[data-pair-index="0"]').click();
          assert.equal(await page.locator('#reviewDelta').isVisible(), false, 'old numbers clear on an unchanged slide');
          assert.match(await page.locator('#visualCompareTitle').innerText(), /Quarterly/);
          await page.locator('#sampleBackButton').click();
          assert.equal(await open.isVisible(), true);
          assert.equal(await open.evaluate(el => el === document.activeElement), true);
        }
        assert.deepEqual(await repositoryKeys(page), before, 'sample visits preserve every repository store');
        await page.locator('#pptxInput').setInputFiles(path.resolve('examples/sample-presentation.pptx'));
        await page.locator('#previewPanel').waitFor();
        assert.equal(await page.locator('#diffPanel #diffContent').count(), 1);
        assert.deepEqual(requests, []);
        assert.deepEqual(errors, []);
        console.log('PASS offline sample comparison', locale, width);
      } finally {
        await context.close();
      }
    }
  } finally {
    await browser.close();
  }
}
main().catch(error => {console.error(error); process.exitCode = 1;});
