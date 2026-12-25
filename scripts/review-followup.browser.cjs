'use strict';
// Native UI and saved-HTML checks against generated, non-sensitive PPTX data.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {crc32,inflateRawSync}=require('node:zlib');
const {pathToFileURL}=require('node:url');
const os=require('node:os');
const playwright=require('playwright');
const selected=process.argv[2]||'all';
const variants=process.argv.slice(3);
const env=process.env;
const fileUrl=file=>pathToFileURL(path.resolve(file)).href;
const appUrl=file=>/^(https|file):/.test(file)?file:fileUrl(file);
const common={acceptDownloads:true,reducedMotion:'reduce'};
function openSyntheticSample(){
  const src=fs.readFileSync('examples/sample-presentation.pptx'),files=new Map();
  const end=src.lastIndexOf(Buffer.from([0x50,0x4b,5,6]));
  let entry=src.readUInt32LE(end+16);
  for(let i=0;i<src.readUInt16LE(end+10);i++){
    const flags=src.readUInt16LE(entry+8),size=src.readUInt32LE(entry+20),nameSize=src.readUInt16LE(entry+28),local=src.readUInt32LE(entry+42);
    const name=src.toString('utf8',entry+46,entry+46+nameSize);
    const start=local+30+src.readUInt16LE(local+26)+src.readUInt16LE(local+28);
    const bytes=src.subarray(start,start+size);
    assert.equal(flags&1,0);
    const method=src.readUInt16LE(entry+10);
    files.set(name,method===8?inflateRawSync(bytes):Buffer.from(bytes));
    entry+=46+nameSize+src.readUInt16LE(entry+30)+src.readUInt16LE(entry+32);
  }
  return files;
}
function storedZip(files){
  const head=[],directory=[];let offset=0,dirSize=0;
  for(const [path,input] of files){
    const name=Buffer.from(path),body=Buffer.from(input),local=Buffer.alloc(30),central=Buffer.alloc(46),hash=crc32(body);
    local.writeUInt32LE(0x04034b50);local.writeUInt16LE(20,4);local.writeUInt32LE(hash,14);
    local.writeUInt32LE(body.length,18);local.writeUInt32LE(body.length,22);local.writeUInt16LE(name.length,26);
    central.writeUInt32LE(0x02014b50);central.writeUInt16LE(20,4);central.writeUInt16LE(20,6);
    central.writeUInt32LE(hash,16);central.writeUInt32LE(body.length,20);central.writeUInt32LE(body.length,24);
    central.writeUInt16LE(name.length,28);central.writeUInt32LE(offset,42);
    head.push(local,name,body);directory.push(central,name);offset+=local.length+name.length+body.length;dirSize+=central.length+name.length;
  }
  const end=Buffer.alloc(22);end.writeUInt32LE(0x06054b50);end.writeUInt16LE(files.size,8);end.writeUInt16LE(files.size,10);
  end.writeUInt32LE(dirSize,12);end.writeUInt32LE(offset,16);return Buffer.concat([...head,...directory,end]);
}
const rel='http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const p='http://schemas.openxmlformats.org/presentationml/2006/main';
const a='http://schemas.openxmlformats.org/drawingml/2006/main';
const ordinary={name:'private-deck-not-shared.pptx',mimeType:'application/vnd.openxmlformats-officedocument.presentationml.presentation'};
function fixture(version) {
  const zip=openSyntheticSample(),get=name=>String(zip.get(name));
  const rev=version!==1,s2='ppt/slides/slide2.xml',s1='ppt/slides/slide1.xml';
  const markup='&lt;span data-synthetic=&quot;yes&quot;&gt;テスト&lt;/span&gt;';
  zip.set(s1,get(s1).replace('Browser Kitty test fixture',rev?'TEXT_ONLY_AFTER '+markup:'TEXT_ONLY_BEFORE'));
  zip.set(s2,get(s2).replace('FY2027: 145','COMMON_SECRET FY2027: '+[0,145,165,185,205][version]));
  // Third unchanged slide and notes on that slide and on the number-change slide.
  const pres='ppt/presentation.xml',presRels='ppt/_rels/presentation.xml.rels',types='[Content_Types].xml';
  zip.set(pres,get(pres).replace('</p:sldIdLst>','<p:sldId id="258" r:id="rId97"/></p:sldIdLst>'));
  zip.set(presRels,get(presRels).replace('</Relationships>','<Relationship Id="rId97" Type="'+rel+'/slide" Target="slides/slide3.xml"/></Relationships>'));
  zip.set('ppt/slides/slide3.xml',get(s1).replace('Quarterly Review','UNCHANGED_SLIDE_PRIVATE').replace(rev?'TEXT_ONLY_AFTER '+markup:'TEXT_ONLY_BEFORE','Unchanged content'));
  zip.set(types,get(types).replace('</Types>','<Override PartName="/ppt/slides/slide3.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/>'
    +[2,3].map(i=>'<Override PartName="/ppt/notesSlides/notesSlide'+i+'.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.notesSlide+xml"/>').join('')+'</Types>'));
  const rel2='ppt/slides/_rels/slide2.xml.rels';
  for(const i of [2,3]){
    zip.set('ppt/slides/_rels/slide'+i+'.xml.rels',get(rel2).replace('</Relationships>','<Relationship Id="rIdNotes" Type="'+rel+'/notesSlide" Target="../notesSlides/notesSlide'+i+'.xml"/></Relationships>'));
    const token=i===2?'NOTE_WITH_NUMBER':'NOTE_ONLY_SLIDE';
    zip.set('ppt/notesSlides/notesSlide'+i+'.xml',
      '<p:notes xmlns:p="'+p+'" xmlns:a="'+a+'"><p:cSld><p:spTree><p:sp><p:nvSpPr><p:cNvPr id="4" name="Notes"/><p:cNvSpPr/><p:nvPr><p:ph type="body"/></p:nvPr></p:nvSpPr><p:spPr/>'
      +'<p:txBody><a:bodyPr/><a:p><a:r><a:t>'+token+(rev?'_AFTER':'_BEFORE')+'</a:t></a:r></a:p></p:txBody></p:sp></p:spTree></p:cSld></p:notes>');
  }
  return {...ordinary,buffer:storedZip(zip)};
}
const fixtures=[null,fixture(1),fixture(2),fixture(3),fixture(4)];
const getLocale=(width)=>width<761?'ja':'en';
const save='#saveVersionButton';
const wait=(page,fn)=>page.waitForFunction(fn,null,{timeout:7000});
async function proof(page,slug,file){
  if(!env.QA_SCREENSHOT_DIR)return;
  const {width,height}=page.viewportSize(),engine=env.ENGINES||'chromium';
  const suffix=file.includes('self-extract')?'self':'normal';
  await page.screenshot({path:path.join(env.QA_SCREENSHOT_DIR,[slug,engine,width,height,suffix].join('-')+'.png'),animations:'disabled'});
}
async function working(page,version){
  await page.locator('#pptxInput').setInputFiles(fixtures[version]);
  await page.locator('#projectState').waitFor({state:'visible'});
  await page.locator('#commitMessageInput').fill('private version label '+version);
  await page.locator('#commitMessageInput').blur();
  await page.locator(save).waitFor({state:'visible'});
}
async function saved(page,expected){
  await wait(page,()=>!document.querySelector('#nextActionLoadButton').closest('[hidden]')&&document.querySelector('#versionSaveForm').hidden);
  assert.equal(await page.locator('#historyList .history-row').count(),expected);
}
function browserEvents(page){
  const errors=[],requests=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.on('request',r=>{if(!r.isNavigationRequest()&&/^https?:/.test(r.url()))requests.push(r.url());});
  return ()=>{assert.deepEqual(errors,[]);assert.deepEqual(requests,[]);};
}
async function tabs(page,file){
  await page.goto(appUrl(file));await working(page,1);
  await page.locator(save).click();await saved(page,1);
  await working(page,2);
  // Click as soon as the post-save view appears, before asynchronous comparison publishes.
  await page.evaluate(()=>{
    const q=s=>document.querySelector(s),watch=new MutationObserver(()=>{
      if(q('#versionSaveForm').hidden && !q('#nextActionLoad').hidden){
        watch.disconnect();
        q('#historyTab').click();q('#historyTab').click();
        window.testPickedHistory=true;
      }
    });
    watch.observe(q('#nextActionCard'),{subtree:true,attributes:true,attributeFilter:['hidden']});
  });
  await page.locator(save).click();await saved(page,2);
  await wait(page,()=>window.testPickedHistory&&document.querySelector('#compareSlideList [data-pair-index]'));
  assert.equal(await page.locator('#historyTab').getAttribute('aria-selected'),'true','background comparison must not replace History');
  assert.equal(await page.locator('#historyPanel').isVisible(),true);
  assert.equal(await page.evaluate(()=>document.activeElement.id),'historyTab');
  await working(page,3);
  await page.locator(save).click();await saved(page,3);
  await wait(page,()=>document.querySelector('#diffTab').getAttribute('aria-selected')==='true');
  const visible=await page.locator('#diffMeta').textContent();
  assert.match(visible,/2.*3/,'without a manual selection the most recent versions open');
}
async function mobile(page,file){
  await page.goto(appUrl(file));await working(page,1);
  const btn=page.locator(save);
  await page.evaluate(()=>{const el=document.querySelector('#versionSaveAction');el.scrollIntoView({block:'center'});document.activeElement.blur();});
  await wait(page,()=>{const b=document.querySelector('#saveVersionButton');return getComputedStyle(b.parentElement).position!=='fixed'&&b.getBoundingClientRect().bottom<=innerHeight;});
  assert.equal(await page.getByRole('button',{name:/最初のバージョンを保存|Save first version/i,exact:true}).count(),1,'no duplicate Save in DOM accessibility');
  assert.equal(await page.locator('#mobileActions').isVisible(),false,'no bar when visible');
  await proof(page,'inline-save',file);
  await page.evaluate(()=>scrollTo(0,document.documentElement.scrollHeight));
  await wait(page,()=>document.querySelector('#versionSaveAction')?.hasAttribute('data-pinned'));
  await proof(page,'fixed-save',file);
  await btn.focus();
  assert.equal(await page.evaluate(()=>document.activeElement.id),'saveVersionButton');
  const rect=await btn.boundingBox();
  const vp=page.viewportSize();
  assert.ok(rect.y+rect.height<=vp.height+1 && rect.y+rect.height>=vp.height-28 && rect.height>=44,'one reachable fixed Save');
  await page.evaluate(()=>document.querySelector('#projectNameInput').focus());
  await wait(page,()=>!document.querySelector('#versionSaveAction')?.hasAttribute('data-pinned'));
  assert.equal(await page.evaluate(()=>document.activeElement.id),'projectNameInput');
  // Model a visual-viewport reduction and restoration. A physical keyboard remains a separate check.
  await page.evaluate(()=>{
    const old=window.visualViewport;
    window.testViewport=Object.assign(new EventTarget(),{height:innerHeight-120,offsetTop:0,scale:1});
    Object.defineProperty(window,'visualViewport',{configurable:true,value:window.testViewport});
    document.activeElement.blur();scrollTo(0,document.documentElement.scrollHeight);dispatchEvent(new Event('resize'));
    window.restoreTestViewport=()=>{Object.defineProperty(window,'visualViewport',{configurable:true,value:old});dispatchEvent(new Event('resize'));};
  });
  await wait(page,()=>!document.querySelector('#versionSaveAction')?.hasAttribute('data-pinned'));
  await page.evaluate(()=>window.restoreTestViewport());
  await wait(page,()=>document.querySelector('#versionSaveAction')?.hasAttribute('data-pinned'));
  await btn.focus();
  await page.evaluate(()=>document.querySelector('#versionSaveAction').scrollIntoView({block:'center'}));
  await wait(page,()=>!document.querySelector('#versionSaveAction').hasAttribute('data-pinned'));
  assert.equal(await page.evaluate(()=>document.activeElement.id),'saveVersionButton','focus remains on same Save when it returns inline');
  await page.evaluate(()=>scrollTo(0,document.documentElement.scrollHeight));
  await wait(page,()=>document.querySelector('#versionSaveAction').hasAttribute('data-pinned'));
  await btn.press('Enter');await saved(page,1);
  assert.equal(await btn.isVisible(),false,'no unavailable save after commit');
  const pick=page.waitForEvent('filechooser');await page.locator('#mobileReplaceButton').click();
  await(await pick).setFiles(fixtures[2]);await page.locator(save).waitFor();
}
async function report(page,file,locale){
  await page.goto(appUrl(file));await working(page,1);await page.locator(save).click();await saved(page,1);
  await working(page,2);await page.locator(save).click();await saved(page,2);
  for(const id of ['reviewSlidePicker','reviewFilters']){
    const panel=page.locator('#'+id);
    const toggle=panel.locator(':scope > summary');
    await toggle.waitFor();
    const expanded=await panel.evaluate(node=>node.open);
    assert.equal(expanded,page.viewportSize().width>760,'comparison panel starts compact on phones');
    if(!expanded)await toggle.click();
  }
  await page.locator('#compareSlideList .compare-slide-row').first().waitFor();
  await page.locator('[data-compare-filter="number"]').click();
  assert.equal(await page.locator('#compareSlideList .compare-slide-row').count(),1,'number scope visible');
  await page.locator('#visualSemanticList .visual-change-card').first().waitFor();
  assert.equal(await page.locator('#visualNotesPanel').isVisible(),false,'note details hidden by Number filter');
  assert.ok((await page.locator('#visualSemanticList .visual-change-card-head strong').allTextContents()).every(x=>/^数値|^Number/.test(x)),'only number detail cards are on screen');
  assert.ok((await page.locator('.visual-marker-label').allTextContents()).every(x=>/^数値|^Number/.test(x)),'marker scope follows the category');
  const n=page.locator('#reportIncludeNotes'),filename=page.locator('#reportFilename'),dialog=page.locator('#reportDialog');
  const open=()=>page.locator('#reportOpenButton').click();
  const download=async()=>{const event=page.waitForEvent('download');await page.locator('#reportDownloadButton').click();const file=await event;await dialog.waitFor({state:'hidden'});return file;};
  const inspect=async d=>{
    const out=fs.mkdtempSync(path.join(os.tmpdir(),'pptx-report-test-')),output=path.join(out,'report.html');
    await d.saveAs(output);
    const raw=fs.readFileSync(output,'utf8'),view=await page.context().newPage();
    const stop=browserEvents(view);
    try {
      await view.goto(fileUrl(output));
      assert.equal(await view.locator('html').getAttribute('lang'),locale);
      assert.equal(await view.locator('script,img,svg,iframe,object,embed,form,link,[href],[src]').count(),0);
      assert.match(await view.locator('meta[http-equiv="Content-Security-Policy"]').getAttribute('content'),/default-src 'none'/);
      assert.equal(await view.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);
      stop();
      return {raw,visible:await view.locator('main').innerText()};
    } finally {await view.close();fs.rmSync(out,{recursive:true,force:true});}
  };
  await open();assert.equal(await n.isChecked(),false);assert.equal(await n.isEnabled(),false,'no notes in number category');
  await proof(page,'number-export',file);
  await filename.fill('../Sales: recap.html');const number=await download();
  assert.equal(number.suggestedFilename(), '-Sales- recap.html');
  const numbers=await inspect(number);
  assert.match(numbers.visible,/145/);assert.match(numbers.visible,/165/);
  assert.doesNotMatch(numbers.raw,/TEXT_ONLY|COMMON_SECRET|NOTE_WITH_NUMBER|NOTE_ONLY|UNCHANGED_SLIDE_PRIVATE|private-deck|private version label|base64,/);
  await page.locator('[data-compare-filter="all"]').click();
  await open();assert.equal(await n.isChecked(),false);
  const all=await inspect(await download());
  assert.match(all.visible,/<span data-synthetic="yes">テスト<\/span>/);
  assert.doesNotMatch(all.raw,/<span data-synthetic=|NOTE_WITH_NUMBER|NOTE_ONLY|COMMON_SECRET|UNCHANGED_SLIDE_PRIVATE|private-deck/);
  await page.locator('[data-compare-filter="notes"]').click();
  await open();assert.equal(await n.isChecked(),false);
  assert.equal(await page.locator('#reportDownloadButton').isEnabled(),false,'no notes without opt-in');
  await n.check();
  const notes=await inspect(await download());
  assert.match(notes.visible,/AFTER/);
  assert.doesNotMatch(notes.raw,/TEXT_ONLY|COMMON_SECRET|private-deck|165|UNCHANGED_SLIDE_PRIVATE/);
  await open();assert.equal(await n.isChecked(),false,'notes opt-in is per export');
  await page.keyboard.press('Escape');
  await dialog.waitFor({state:'hidden'});
  await wait(page,()=>document.activeElement?.id==='reportOpenButton');
  assert.equal(await page.evaluate(()=>document.activeElement.id),'reportOpenButton','focus returns to exporter');
  await page.keyboard.press('Enter');await dialog.waitFor();
  await page.locator('#reportCloseButton').click();
  await dialog.waitFor({state:'hidden'});
  await wait(page,()=>document.activeElement?.id==='reportOpenButton');
  // Cancel an open report on source replacement; never leave a previous working file exportable.
  await working(page,3);
  await page.locator('#workingCompareButton').click();
  await wait(page,()=>document.querySelector('#diffTab').getAttribute('aria-selected')==='true');
  await page.locator('[data-compare-filter="all"]').click();
  await page.locator('#compareSlideList .compare-slide-row').first().waitFor();
  await open();await working(page,4);
  assert.equal(await dialog.isVisible(),false);
  await page.locator('#diffTab').click();
  assert.equal(await page.locator('#reportOpenButton').isVisible(),false);
  if (page.viewportSize().width <= 760) {
    // The phone panels opened above are shared by the real project and the sample.
    const panels = page.locator('#reviewFilters, #reviewSlidePicker');
    assert.deepEqual(await panels.evaluateAll(nodes => nodes.map(el => el.open)), [true, true]);
    await page.locator('#projectTools > summary').click();
    await page.locator('#newProjectButton').click();
    await page.locator('#confirmDiscardWorkingButton').click();
    await page.locator('#openSampleButton').click();
    await page.locator('#sampleState #reviewDelta').waitFor();
    assert.deepEqual(await panels.evaluateAll(nodes => nodes.map(el => el.open)), [false, false],
      'the sample must start with compact filters and slide navigation after a project');
  }
}
async function main(){
  const modes=selected==='all'?['tabs','mobile','report']:selected.split(',');
  for(const engine of (env.ENGINES||'chromium').split(',')){
    const browserType=playwright[engine],opt=engine==='chromium'&&env.CHROMIUM_EXECUTABLE?{executablePath:env.CHROMIUM_EXECUTABLE}:engine==='webkit'&&env.WEBKIT_EXECUTABLE?{executablePath:env.WEBKIT_EXECUTABLE}:engine==='firefox'&&env.FIREFOX_EXECUTABLE?{executablePath:env.FIREFOX_EXECUTABLE}:{};
    const b=engine==='webkit'?null:await browserType.launch(opt);
    try{
      for(const file of variants.length?variants:['dist/index.html','dist/index.self-extract.html']){
        for(const [mode,width,height] of [['tabs',1360,900],['mobile',320,568],['mobile',393,252],['report',1360,900],['report',320,568]]){
          if(!modes.includes(mode))continue;
          const locale=getLocale(width),config={...common,locale,viewport:{width,height},hasTouch:width<761,isMobile:engine!=='firefox'&&width<761};
          const ctx=b?await b.newContext(config):await browserType.launchPersistentContext('',{...opt,...config});
          const page=await ctx.newPage();page.setDefaultTimeout(7000);
          const audit=browserEvents(page);
          try{
            await ({tabs,mobile,report})[mode](page,file,locale);
            audit();console.log('PASS',engine,mode,width,height,locale,file);
          }catch(e){process.exitCode=1;console.error('FAIL',engine,mode,width,height,file,e.stack);if(env.QA_SCREENSHOT_DIR) await page.screenshot({path:path.join(env.QA_SCREENSHOT_DIR,['fail',engine,mode,width,height].join('-')+'.png')}).catch(()=>{});}
          finally{await ctx.close();}
        }
      }
    }finally{await b?.close();}
  }
}
main().catch(e=>{console.error(e);process.exitCode=1});
