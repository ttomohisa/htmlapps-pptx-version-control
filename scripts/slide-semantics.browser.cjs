'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const {chromium} = require('playwright');

(async()=>{
  const html=fs.readFileSync(process.argv[2]||'dist/index.html','utf8');
  const source=html.replace("const drop=$('#dropZone');", "window.checkSlides={state,readZipText,buildZipWithChanges,parsePresentation,compareSemanticSnapshots};const drop=$('#dropZone');");
  const browser=await chromium.launch(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{});
  try {
    const page=await browser.newPage({locale:'en-US'});
    await page.route('http://localhost/slide-semantics',r=>r.fulfill({contentType:'text/html',body:source}));
    await page.goto('http://localhost/slide-semantics');
    await page.locator('#pptxInput').setInputFiles('examples/sample-presentation.pptx');
    await page.waitForFunction(()=>window.checkSlides.state.model && !window.checkSlides.state.busy);
    const result=await page.evaluate(async()=>{
      const {state,readZipText,buildZipWithChanges,parsePresentation,compareSemanticSnapshots}=window.checkSlides;
      const zip=state.model._zip,pres='ppt/presentation.xml',slide='ppt/slides/slide1.xml',parser=new DOMParser(),serial=new XMLSerializer(),bytes=new TextEncoder();
      const doc=async p=>parser.parseFromString(await readZipText(zip,p),'application/xml');
      const pr=await doc(pres),sr=await doc(slide),P=pr.documentElement.namespaceURI,A='http://schemas.openxmlformats.org/drawingml/2006/main',X='http://schemas.microsoft.com/office/powerpoint/2010/main';
      const first=(d,ns,k)=>d.getElementsByTagNameNS(ns,k)[0],el=(d,ns,k)=>d.createElementNS(ns,k);
      const append=(node,ns,k,attrs={})=>{const n=el(node.ownerDocument,ns,k);node.append(n);for(const [name,value] of Object.entries(attrs))n.setAttribute(name,value);return n};
      const order=first(pr,P,'sldIdLst');[...order.children].slice(1).forEach(n=>n.remove());
      const ex=append(pr.documentElement,P,'p:extLst'),section=append(append(append(ex,P,'p:ext',{uri:'{521415D9-36F7-43E2-AB2F-B90AF26B5E84}'}),X,'p14:sectionLst'),X,'p14:section',{name:'Test',id:'{40800B7D-6D2D-4CC8-9077-FF7881AD102A}'});
      append(append(section,X,'p14:sldIdLst'),X,'p14:sldId',{id:order.firstElementChild.getAttribute('id')});
      const firstShape=first(sr,P,'sp');for(const shape of [...sr.getElementsByTagNameNS(P,'sp')].slice(1))shape.remove();
      const empty=sr.cloneNode(true);first(empty,P,'sp').remove();
      const xfrm=append(first(firstShape,P,'spPr'),A,'a:xfrm');
      append(xfrm,A,'a:off',{x:'500000',y:'400000'});append(xfrm,A,'a:ext',{cx:'5600000',cy:'1000000'});
      const pp=first(firstShape,A,'p');pp.replaceChildren();
      const writeRun=(paragraph,text,b)=>{const run=append(paragraph,A,'a:r');append(run,A,'a:rPr',{b});append(run,A,'a:t').textContent=text};
      writeRun(pp,'STOP ','1');writeRun(pp,'GO','0');
      const pptx=(s=sr,p=pr)=>buildZipWithChanges(zip,new Map([[slide,bytes.encode(serial.serializeToString(s))],[pres,bytes.encode(serial.serializeToString(p))]]));
      const model=async(s,p)=>parsePresentation(new File([pptx(s,p)],'test.pptx'));
      const base=await model(sr,pr),compare=async(s,p)=>compareSemanticSnapshots(base,await model(s,p));
      const flip=sr.cloneNode(true);first(flip,A,'xfrm').setAttribute('flipH','1');first(flip,A,'xfrm').setAttribute('flipV','true');
      const bold=sr.cloneNode(true);[...bold.getElementsByTagNameNS(A,'rPr')].forEach(n=>n.setAttribute('b',n.getAttribute('b')==='1'?'0':'1'));
      const split=sr.cloneNode(true),paragraph=first(split,A,'p');paragraph.replaceChildren();writeRun(paragraph,'ST','1');writeRun(paragraph,'OP ','1');writeRun(paragraph,'GO','0');
      const hidden=sr.cloneNode(true);hidden.documentElement.setAttribute('show','0');
      const resized=pr.cloneNode(true),size=first(resized,P,'sldSz');size.setAttribute('cx',String(+size.getAttribute('cx')+914400));
      const short=t=>{const s=sr.cloneNode(true),p=first(s,A,'p');p.replaceChildren();writeRun(p,t,'0');return s};
      const sparse=compareSemanticSnapshots(await model(short('Y'),pr),await model(short('N'),pr));
      const blank=await model(empty,pr),unchanged=compareSemanticSnapshots(blank,blank);
      const summarize=r=>({summary:r.summary,semantic:r.rows[0].semantic});
      return {blank:unchanged.summary,sparse:sparse.summary,flip:summarize(await compare(flip,pr)),bold:summarize(await compare(bold,pr)),split:(await compare(split,pr)).summary,hidden:summarize(await compare(hidden,pr)),size:summarize(await compare(sr,resized)),
        before:[...pptx(sr,pr)],after:[...pptx(bold,pr)]};
    });
    assert.equal(result.blank.changedSlides,0);
    assert.deepEqual([result.sparse.text,result.sparse.addedSlides,result.sparse.removedSlides],[1,0,0]);
    assert.deepEqual(result.flip.semantic.layoutChanges[0].changes.map(c=>c.key),['flipH','flipV']);
    assert.equal(result.bold.semantic.formattingChanges[0].changes[0].labelKey,'runBold');
    assert.equal(result.split.changedSlides,0,'splitting one equally formatted run is not a difference');
    assert.equal(result.hidden.semantic.formattingChanges[0].changes[0].labelKey,'slideHidden');
    assert.equal(result.size.semantic.layoutChanges[0].changes[0].labelKey,'slideWidth');
    const upload=async(name,bytes)=>{await page.locator('#pptxInput').setInputFiles({name,buffer:Buffer.from(bytes),mimeType:'application/vnd.openxmlformats-officedocument.presentationml.presentation'});await page.waitForFunction(n=>window.checkSlides.state.model?.filename===n&&!window.checkSlides.state.busy,name)};
    await upload('sections.pptx',result.before);
    assert.equal(await page.evaluate(()=>window.checkSlides.state.model.slideCount),1,'extension section IDs are not extra slides');
    await page.locator('#saveVersionButton').click();
    await page.waitForFunction(()=>window.checkSlides.state.history.length===1&&!window.checkSlides.state.busy);
    await upload('revised.pptx',result.after);
    await page.locator('#workingCompareButton').click();await page.waitForFunction(()=>window.checkSlides.state.compareSession?.to.filename==='revised.pptx');
    await page.locator('[data-compare-filter="formatting"]').click();
    const detail=await page.locator('#visualSemanticList').innerText();assert.match(detail,/Bold character ranges/);assert.match(detail,/1–5: Yes/);assert.match(detail,/6–7: Yes/);
    console.log('PASS: PowerPoint sections open; blank and short slides match; both flips, ordered styling, hidden and size changes; split-run noise; file input / history / comparison UI');
  } finally {await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
