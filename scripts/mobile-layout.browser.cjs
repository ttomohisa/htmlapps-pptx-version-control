'use strict';
// Focused native layout test. Only synthetic data; no clipboard/camera/permission use.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {pathToFileURL}=require('node:url'),{chromium}=require('playwright');
const cfg={"slug": "pptx-version-control", "bp": 760, "nav": null};
const evidence=path.resolve('test-results/mobile-layout');
async function bounds(locator,width,height,label,vertical=true){const r=await locator.boundingBox();assert.ok(r&&r.x>=-1&&r.x+r.width<=width+1&&(!vertical||(r.y>=-1&&r.y+r.height<=height+1)),label+': bounds '+JSON.stringify(r));}
// Check rendered geometry, including clipping by an ancestor (isVisible alone misses it).
async function auditHeader(page, label) {
  const name = page.locator('header #brandName');
  assert.equal(await page.locator('header #versionBadge').count(), 0, label + ': version no longer takes header space');
  assert.equal(await name.innerText(), 'PPTX Version Control');
  const clipped = await name.evaluate(el => {
    const r = el.getBoundingClientRect(), problems = [];
    if (r.width <= 0 || r.height <= 0 || r.left < -1 || r.right > innerWidth + 1 || r.top < -1 || r.bottom > innerHeight + 1) problems.push('outside viewport');
    if (el.scrollWidth > el.clientWidth + 1) problems.push('app name clipped');
    if (r.right > document.querySelector('#languageButton').getBoundingClientRect().left) problems.push('app name overlaps controls');
    for (let p = el.parentElement; p; p = p.parentElement) {
      const s = getComputedStyle(p), b = p.getBoundingClientRect();
      if (/hidden|clip|auto|scroll/.test(s.overflowX) && (r.left < b.left - 1 || r.right > b.right + 1)) problems.push('ancestor clips x: ' + p.className);
      if (/hidden|clip|auto|scroll/.test(s.overflowY) && (r.top < b.top - 1 || r.bottom > b.bottom + 1)) problems.push('ancestor clips y: ' + p.className);
    }
    return problems;
  });
  assert.deepEqual(clipped, [], label + ': complete app name remains readable');
  const help = page.locator('#helpButton svg');
  assert.equal(await help.isVisible(), true, label + ': Help icon visible');
  assert.ok(await help.evaluate(svg => {
    const paths = [...svg.querySelectorAll('path')], shape = paths.map(p => p.getAttribute('d')).join(' ');
    return /[aAcC]/.test(shape) && paths.some(p => /[hH]\.01/.test(p.getAttribute('d')) && getComputedStyle(p).strokeLinecap === 'round') && svg.getBBox().width > 0;
  }), label + ': question-mark curve and painted dot, not information icon');
  const shield = page.locator('.local-badge svg');
  if (await shield.count()) {
    assert.ok(await shield.evaluate(svg => [...svg.querySelectorAll('path')].some(p => /^M12 3 5 6/.test(p.getAttribute('d')))), label + ': local-processing shield');
  }
}

async function main(){fs.mkdirSync(evidence,{recursive:true});const browser=await chromium.launch();
try{const cases=[];for(const language of ['ja','en'])for(const [width,height]of [[1360,900],[cfg.bp+1,568],[cfg.bp,568],[320,568], [360,640], [390,844],[393,252]])cases.push({file:'dist/index.html',language,width,height});cases.push({file:'dist/index.self-extract.html',language:'en',width:360,height:640},{file:cfg.slug+'.html',language:'ja',width:1360,height:900});
for(const {file,language,width,height}of cases){const context=await browser.newContext({viewport:{width,height},locale:language,reducedMotion:'reduce'}),page=await context.newPage(),errors=[],requests=[],label=`${file} ${language} ${width}x${height}`;
page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});page.on('request',r=>{if(/^https?:/.test(r.url()))requests.push(r.url());});
try{await page.goto(pathToFileURL(path.resolve(file)).href);await page.locator('#helpButton').waitFor();
await page.waitForFunction(()=>/^\d+\.\d+\.\d+$/.test(document.querySelector('#buildVersion').textContent));
if(await page.locator('html').getAttribute('lang')!==language)await page.locator('#languageButton').click();
assert.equal((await page.locator('[data-i18n="localBadge"]').textContent()).trim(),language==='ja'?'完全ローカル処理':'Fully local processing');assert.equal(await page.locator('.local-badge').isVisible(),page.viewportSize().width > 820 && (width>cfg.bp),label+': local badge desktop only');if (await page.locator('.local-badge').isVisible())await bounds(page.locator('.local-badge'),width,height,label,false);
assert.equal(await page.locator('main > .footer').isVisible(),page.viewportSize().width > 820,label+': informational footer');
assert.equal(await page.locator('#mobileActions').isVisible(),false,label+': initial mobile actions hidden');
const version = require('../app.config.json').version;
assert.equal(await page.locator('#footerVersion').textContent(), 'v' + version, label + ': footer version');
assert.equal(await page.locator('#buildVersion').textContent(), version, label + ': Help version');
const generated = new Date(await page.evaluate(() => window.StandaloneAssets.manifest.generatedAtUtc));
assert.equal(await page.locator('#builtAt').textContent(), generated.toISOString().slice(0,16).replace('T',' ') + ' UTC', label + ': build time from this file');
assert.equal(await page.locator('#dropZone .drop-title').isVisible(), width > cfg.bp, label + ': desktop drop cue only');
if (width <= cfg.bp) {
  const [zone, button, head, title] = await Promise.all(['#dropZone','#dropZone .button','.app-header','#brandName'].map(s=>page.locator(s).boundingBox()));
  assert.ok(Math.abs(zone.width-button.width)<2, label + ': phone picker matches visible tap target');
  assert.ok(Math.abs(zone.height-button.height)<2, label + ': phone picker has no empty drop target below the button');
  assert.ok(Math.abs(head.y+head.height/2-title.y-title.height/2)<2, label + ': centered header');
}
if (width === 320) await bounds(page.locator('#importProjectButton'), width, height, label + ': backup import visible on first screen');
if(width===320){await page.locator('#pptxInput').setInputFiles(path.resolve('examples/sample-presentation.pptx'));await page.locator('#projectState').waitFor();await page.waitForFunction(()=>!document.querySelector('#saveVersionButton').disabled);assert.equal(await page.locator('#mobileActions').isVisible(),false,label+': no redundant replacement bar alongside Save');assert.equal(await page.locator('#saveVersionButton').isEnabled(),true);}


if(cfg.nav){assert.equal(await page.locator(cfg.nav).isVisible(),width<=cfg.bp,label+': functional navigation');if(width<=cfg.bp)await bounds(page.locator(cfg.nav),width,height,label);}
for(const w of [821,820,cfg.bp+1,cfg.bp,width]){await page.setViewportSize({width:w,height});assert.equal(await page.locator('main > .footer').isVisible(),page.viewportSize().width > 820,label+': footer resize');}
await page.evaluate(()=>scrollTo({left:0,top:0,behavior:'instant'}));await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),label+': page width');if(cfg.nav&&width<=cfg.bp)await bounds(page.locator(cfg.nav),width,height,label);
await auditHeader(page, label);
        if (file === 'dist/index.html' && [320,360,390,1360].includes(width)) await page.screenshot({path:path.join(evidence, `${language}-${width}-main.png`)});

        if (file === 'dist/index.html' && [320,1360].includes(width)) {
          // Keep the real application path: load a sample, save Version 1, then
          // open both detail drawers and the comparison panel.
          if (!(await page.locator('#projectState').isVisible())) {
            await page.locator('#pptxInput').setInputFiles(path.resolve('examples/sample-presentation.pptx'));
            await page.locator('#projectState').waitFor();
          }
          await page.locator('#projectNameInput').fill('Layout regression');
          await page.locator('#commitMessageInput').fill('First version');
          await page.locator('#commitMessageInput').blur();
          if (width === 320) {
            const meta = await page.locator('#projectContextMeta').innerText();
            assert.ok(!meta.includes('sample-presentation.pptx'), label + ': no duplicate filename');
            assert.equal(await page.locator('#mobileReplaceButton').isVisible(),false,'unsaved file uses the save action, not a duplicate replacement bar');
            // Reject the first write, as in a storage-restricted browser. The form must remain usable.
            await page.evaluate(() => {
              const put = IDBObjectStore.prototype.put;
              IDBObjectStore.prototype.put = function (...args) {
                if (this.name !== 'objects') return put.apply(this, args);
                IDBObjectStore.prototype.put = put;
                throw new DOMException('Synthetic quota limit', 'QuotaExceededError');
              };
            });
            await page.locator('#saveVersionButton').click();
            await page.waitForFunction(()=>!document.querySelector('#saveVersionButton').disabled);
            const message = await page.locator('#appToastMessage').textContent();
            assert.match(message, language === 'ja' ? /ブラウザの空き容量/ : /browser storage/i);
            assert.equal(await page.locator('#statusText').textContent(), message);
            assert.equal(await page.locator('#commitMessageInput').inputValue(), 'First version');
          }
          await page.locator('#saveVersionButton').click();
          await page.locator('#projectTools').waitFor({state:'visible',timeout:20000});
          await page.locator('#nextActionLoadButton').waitFor();
          if (language === 'en') {
            await page.waitForFunction(()=>document.querySelector('.local-project-meta')?.textContent);
            assert.match(await page.locator('.local-project-meta').textContent(), /^1 version · /, label + ': singular saved version');
          }
          assert.equal(await page.locator('#nextActionDrop .next-action-drop-title').isVisible(), width > cfg.bp, label + ': replacement picker');
          if (width <= cfg.bp) assert.doesNotMatch(await page.locator('.next-action-card').innerText(), /ドロップ|drop/i);
          await page.locator('#projectTools > summary').click();
          await page.locator('#technicalDrawer > summary').click();
          await page.locator('#diffTab').click();
          assert.equal(await page.locator('#diffPanel').isVisible(),true,label+': compare panel opens');
          const hierarchy = await page.evaluate(() => {
            const value = (selector, property) => getComputedStyle(document.querySelector(selector)).getPropertyValue(property).trim();
            return {
              projectStatBackground:value('.project-tools .repo-stat','background-color'),
              fileCardBorder:value('.technical-drawer .file-card','border-top-width'),
              exportCardBorder:value('.technical-drawer .export-card','border-top-width'),
              comparePickerBorder:value('.compare-panel .compare-picker-card','border-top-width'),
              compareSideBorder:value('.compare-panel .compare-side-card','border-top-width'),
              slideStageBorder:value('.compare-panel .visual-stage-shell','border-top-width'),
              pageWidth:document.documentElement.scrollWidth,
              viewportWidth:innerWidth
            };
          });
          assert.equal(hierarchy.projectStatBackground,'rgba(0, 0, 0, 0)',label+': project stats have no extra cards');
          assert.equal(hierarchy.fileCardBorder,'0px',label+': file information has no nested card');
          assert.equal(hierarchy.exportCardBorder,width <= cfg.bp ? '1px' : '0px',label+': export information uses a section divider, not a nested card');
          assert.equal(hierarchy.comparePickerBorder,'0px',label+': comparison picker is flat');
          assert.equal(hierarchy.compareSideBorder,'0px',label+': comparison source is flat');
          assert.equal(hierarchy.slideStageBorder,'1px',label+': actual slide stage keeps a boundary');
          assert.ok(hierarchy.pageWidth<=hierarchy.viewportWidth+1,label+': expanded sections do not overflow '+JSON.stringify(hierarchy));
          await page.screenshot({path:path.join(evidence,`${language}-${width}-sections.png`),fullPage:true});
        }

        await page.locator('#helpButton').click();
        const visibleHelpText = await page.locator('#helpDialog').innerText();
        assert.doesNotMatch(visibleHelpText, /(?:EN\s*\/\s*JA|JA\s*[\/／]\s*EN|ヘッダーのEN|Use EN in the header)/, label + ': redundant language instructions removed');
const body = page.locator('#helpDialog .dialog-body');
const about = body.locator('.build-details');
assert.equal(await about.locator(':scope > summary').innerText(), language === 'ja' ? 'アプリ情報' : 'About this app');
const aboutToggle = about.locator(':scope > summary');
await aboutToggle.press('Enter');
assert.equal(await page.locator('#helpDialog').isVisible(), true, label + ': Enter on About must not dismiss Help');
const appLicense = about.locator('[data-bk-license] > summary');
assert.equal(await appLicense.isVisible(), true, label + ': About opens from the keyboard');
await appLicense.press('Space');
assert.equal(await about.locator('[data-bk-license] pre').isVisible(), true, label + ': Space opens the license within Help');
await appLicense.press('Space');
assert.equal(await appLicense.isVisible(), true, label + ': Help stays open when collapsing the license');
await aboutToggle.click();
assert.equal(await about.evaluate(el => el.open), false, label + ': collapse About with a pointer');
await aboutToggle.click();
await about.locator('.license-details > summary').last().click();
await body.evaluate(e=>{e.scrollTop=e.scrollHeight;});
// The copy action follows the notices. Scroll the last license line itself into view.
const last=await about.locator('.license-text').last().evaluate(el=>{el.scrollIntoView({block:'end'});const walker=document.createTreeWalker(el,NodeFilter.SHOW_TEXT);let node,last;while(node=walker.nextNode())if(node.textContent.trim())last=node;const range=document.createRange();range.setStart(last,last.textContent.trimEnd().length-1);range.setEnd(last,last.textContent.trimEnd().length);const r=range.getBoundingClientRect();let top=0,bottom=innerHeight;for(let p=el.parentElement;p;p=p.parentElement)if(/auto|scroll|hidden|clip/.test(getComputedStyle(p).overflowY)){const b=p.getBoundingClientRect();top=Math.max(top,b.top);bottom=Math.min(bottom,b.bottom);}return{top:r.top,bottom:r.bottom,clipTop:top,clipBottom:bottom};});assert.ok(last.top>=last.clipTop-1&&last.bottom<=last.clipBottom+1,label+': Help end '+JSON.stringify(last));assert.ok(await body.evaluate(e=>e.scrollWidth<=e.clientWidth+1),label+': Help width');await bounds(page.locator('#helpDialog .dialog-head'),width,height,label);await bounds(page.locator('#helpDialog .dialog-head h2'),width,height,label);await bounds(page.locator('#closeHelpButton'),width,height,label);
if(file==='dist/index.html'&&[1360,320].includes(width)){await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));await page.screenshot({path:path.join(evidence,`${language}-${width}.png`)});}
const box=await page.locator('#helpDialog').boundingBox(),point=[[1,1],[width-1,1],[1,height-1],[width-1,height-1]].find(([x,y])=>x<box.x||x>box.x+box.width||y<box.y||y>box.y+box.height);assert.ok(point,label+': genuine backdrop');const y=await page.evaluate(()=>scrollY);await page.mouse.move(...point);await page.mouse.wheel(0,400);await page.waitForTimeout(100);assert.equal(await page.evaluate(()=>scrollY),y,label+': background locked');
await page.keyboard.press('Escape');assert.equal(await page.locator('#helpDialog').isVisible(),false);await page.locator('#languageButton').click();await page.locator('#languageButton').click();assert.equal(await page.locator('#buildVersion').count(),1);await page.locator('#helpButton').click();
assert.equal(await body.evaluate(e=>e.scrollTop),0,label+': reopened Help starts at the first step');
assert.equal(await about.evaluate(e=>e.open),false,label+': app details reset');
await page.locator('#closeHelpButton').click();assert.equal(await page.locator('#helpDialog').isVisible(),false);
assert.deepEqual(errors,[],label+': console errors');assert.deepEqual(requests,[],label+': runtime requests');console.log('PASS '+label);
}catch(e){await page.screenshot({path:path.join(evidence,'failure.png')}).catch(()=>{});throw new Error(label+': '+e.message,{cause:e});}finally{await context.close();}}
}finally{await browser.close();}}
main().catch(e=>{console.error(e);process.exitCode=1;});
