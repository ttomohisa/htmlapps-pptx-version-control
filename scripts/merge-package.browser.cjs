'use strict';
// Drive the real package builder with three ordinary PPTX files. Inspect actual ZIP
// relationships, XML and bytes, rather than relying on the app's semantic summary.
const assert=require('node:assert/strict'),fs=require('node:fs');
const {chromium}=require('playwright');
async function main(){
  const api=['parsePresentation','semanticSnapshot','makeObjectRecord','repoWrite','threeWayMergeSemantic','materializeMerge','readZipEntry','readZipText','buildZipWithChanges','packageForCommit','state','applyMaterialResolutions'];
  const anchor="const drop=$('#dropZone');",html=fs.readFileSync(process.argv[2]||'dist/index.html','utf8');
  assert.ok(html.includes(anchor));
  const browser=await chromium.launch({headless:true,...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{})});
  try{
    const page=await browser.newPage(),source=html.replace(anchor,'window.mergeQA={'+api.join(',')+'};'+anchor);
    await page.route('http://localhost/package-test',route=>route.fulfill({contentType:'text/html',body:source}));await page.goto('http://localhost/package-test');
    const result=await page.evaluate(async sample=>{
      const {parsePresentation,semanticSnapshot,makeObjectRecord,repoWrite,threeWayMergeSemantic,materializeMerge,readZipText,readZipEntry,buildZipWithChanges,packageForCommit,state,applyMaterialResolutions}=window.mergeQA;
      const expect=(v,m)=>{if(!v)throw Error(m)},file=(bytes,n)=>new File([bytes],n+'.pptx'),xml=s=>new TextEncoder().encode(s);
      const P='http://schemas.openxmlformats.org/presentationml/2006/main',R='http://schemas.openxmlformats.org/officeDocument/2006/relationships',PR='http://schemas.openxmlformats.org/package/2006/relationships';
      const props='ppt/presProps.xml',pres='ppt/presentation.xml',s1='ppt/slides/slide1.xml',s2='ppt/slides/slide2.xml',rels1='ppt/slides/_rels/slide1.xml.rels',rels2=rels1.replace('slide1.xml','slide2.xml');
      const note='ppt/notesSlides/notesSlide2.xml',nr='ppt/notesSlides/_rels/notesSlide2.xml.rels',own='ppt/media/only-deleted.png',shared='ppt/media/shared.png',ct='[Content_Types].xml';
      const doc=s=>new DOMParser().parseFromString(s,'application/xml'),ser=n=>new XMLSerializer().serializeToString(n),rel=(id,type,to)=>'<Relationship Id="'+id+'" Type="'+R+'/'+type+'" Target="'+to+'"/>';
      const seed=(await parsePresentation(file(Uint8Array.from(sample),'seed')))._zip;
      const ownPixel=Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGMQS/L/DwADIAHHkUemCwAAAABJRU5ErkJggg=='),v=>v.charCodeAt(0));
      const files=new Map([[own,ownPixel],[shared,ownPixel]]);
      const set=(p,s)=>files.set(p,xml(s)),get=(p)=>readZipText(seed,p);
      set(rels1,(await get(rels1)).replace('</Relationships>',rel('rIdS','image','../media/shared.png')+'</Relationships>'));
      set(rels2,(await get(rels2)).replace('</Relationships>',rel('rIdX','image','../media/only-deleted.png')+rel('rIdS','image','../media/shared.png')+rel('rIdN','notesSlide','../notesSlides/notesSlide2.xml')+'</Relationships>'));
      set(note,'<p:notes xmlns:p="'+P+'"><p:cSld><p:spTree><p:nvGrpSpPr/><p:grpSpPr/></p:spTree></p:cSld><p:clrMapOvr/></p:notes>');
      set(nr,'<Relationships xmlns="'+PR+'">'+rel('rIdSlide','slide','../slides/slide2.xml')+'</Relationships>');
      set(ct,(await get(ct)).replace('</Types>','<Default Extension="png" ContentType="image/png"/><Override PartName="/'+note+'" ContentType="application/vnd.openxmlformats-officedocument.presentationml.notesSlide+xml"/></Types>'));
      const baseFile=file(buildZipWithChanges(seed,files),'base');
      async function rec(f){const m=await parsePresentation(f),snap=semanticSnapshot(m),pkg=await makeObjectRecord('pptx',f),sem=await makeObjectRecord('semantic',JSON.stringify(snap),'application/json'),tree=await makeObjectRecord('tree',JSON.stringify({package:{object:pkg.id,filename:f.name},semantic:{object:sem.id}}),'application/json');await repoWrite({objects:[pkg,sem,tree]});return{snap,zip:m._zip,commit:{tree:tree.id,sourceFileName:f.name,sourceSha256:pkg.id}}}
      const base=await rec(baseFile);
      async function variant(edits,name){return await rec(file(buildZipWithChanges(base.zip,new Map(Object.entries(edits).map(([p,s])=>[p,xml(s)]))),name))}
      async function merge(a,b,ff=false,choice=null){const semantic=threeWayMergeSemantic(base.snap,a.snap,b.snap);expect(!semantic.conflicts.length,'unexpected semantic conflict');if(choice)semantic.showPropertiesSource=choice;return materializeMerge({baseCommit:base.commit,oursCommit:a.commit,theirsCommit:b.commit,semantic,fastForward:ff})}
      const presentation=doc(await get(pres));presentation.getElementsByTagNameNS(P,'sldIdLst')[0].lastElementChild.remove();
      const prop=await get(props),loop=prop.replace('<p:extLst>','<p:showPr loop="1"/><p:extLst>'),kiosk=prop.replace('<p:extLst>','<p:showPr useTimings="0"/><p:extLst>');
      const branch=await variant({[pres]:ser(presentation),[props]:loop},'incoming'),ours=await variant({[s1]:(await get(s1)).replace('Quarterly Review','Retained edit')},'current');
      const out=await merge(ours,branch);expect(out.file,JSON.stringify(out.materialConflicts));
      const check=async z=>{
        for(const name of [s2,rels2,note,nr,own,'docProps/thumbnail.jpeg'])expect(!z.entryMap.has(name),'retained deleted part '+name);
        expect((await readZipEntry(z,shared))?.length===ownPixel.length,'lost shared image');expect(z.entryMap.has('ppt/slideLayouts/slideLayout2.xml'),'lost shared master dependency');
        expect(!(await readZipText(z,'ppt/_rels/presentation.xml.rels')).includes('slides/slide2.xml'),'stale slide relationship');
        const types=await readZipText(z,ct);expect(!types.includes('/'+s2)&&!types.includes('/'+note),'stale content type');
        expect(doc(await readZipText(z,props)).getElementsByTagNameNS(P,'showPr')[0].getAttribute('loop')==='1','lost loop setting');
      };
      await check(out.model._zip);expect(out.model.slides.length===1&&(await readZipText(out.model._zip,s1)).includes('Retained edit'),'lost current text');
      const ff=await merge(base,branch,true);expect(ff.file,'could not materialize fast-forward');await check(ff.model._zip);
      const original=(await packageForCommit(base.commit)).zip;expect(original.entryMap.has(s2)&&original.entryMap.has(own)&&!doc(await readZipText(original,props)).getElementsByTagNameNS(P,'showPr').length,'original history was changed');
      const other=await variant({[props]:kiosk},'current-show'),unresolved=await merge(other,branch);
      expect(!unresolved.file&&unresolved.materialConflicts.some(c=>c.path==='presentation/showProperties'),'different settings silently merged');
      for(const side of ['ours','theirs']){const selected=await merge(other,branch,false,side);expect(selected.file,side+' settings selection failed');const show=doc(await readZipText(selected.model._zip,props)).getElementsByTagNameNS(P,'showPr')[0];expect(side==='ours'?show.getAttribute('useTimings')==='0':show.getAttribute('loop')==='1','wrong chosen show properties')}
      // Unknown but valid transition XML is preserved even when not a semantic diff.
      const transition='<p:transition><p:fade/></p:transition>',incoming=await variant({[s1]:(await get(s1)).replace('</p:sld>',transition+'</p:sld>')},'transition'),edit2=await variant({[s2]:(await get(s2)).replace(/<a:t>[^<]+<\/a:t>/,'<a:t>Other slide edit</a:t>')},'slide2');
      const full=await merge(edit2,incoming);expect(full.file&&(await readZipText(full.model._zip,s1)).includes('fade')&&(await readZipText(full.model._zip,s2)).includes('Other slide edit'),'whole-slide edit lost');
      const changedDeleted=await variant({[s2]:(await get(s2)).replace('</p:sld>',transition+'</p:sld>')},'changed-deleted');
      const deletionConflict=await merge(changedDeleted,branch);
      expect(!deletionConflict.file&&deletionConflict.materialConflicts.some(c=>c.detail.includes('underlying slide XML')),'deletion discarded unmodelled edit');
      for(const choice of ['ours','theirs']){
        const semantic=threeWayMergeSemantic(base.snap,changedDeleted.snap,branch.snap);
        state.mergeMaterialResolutions={'material:0':{choice}};
        applyMaterialResolutions(semantic,{materialConflicts:deletionConflict.materialConflicts});
        const selected=await materializeMerge({baseCommit:base.commit,oursCommit:changedDeleted.commit,theirsCommit:branch.commit,semantic});
        expect(selected.file,'explicit delete/modify resolution failed: '+JSON.stringify(selected.materialConflicts));
        if(choice==='ours')expect(selected.model.slides.length===2&&(await readZipText(selected.model._zip,s2)).includes('fade'),'explicitly retained slide lost its change');
        else expect(selected.model.slides.length===1&&!selected.model._zip.entryMap.has(s2),'explicitly removed slide remains');
      }
      return {merged:Array.from(new Uint8Array(await out.file.arrayBuffer())),variants:[base,ours,other,branch].map(x=>x.commit)};

    },Array.from(fs.readFileSync('examples/sample-presentation.pptx')));
    if(process.argv[3])fs.writeFileSync(process.argv[3],Buffer.from(result.merged));
    const variants=await page.evaluate(async commits=>{
      const {packageForCommit}=window.mergeQA;
      return Promise.all(commits.map(async c=>Array.from(new Uint8Array(await (await packageForCommit(c)).obj.data.arrayBuffer()))));
    },result.variants);
    for(const choice of ['Ours','Theirs']){
      // A fresh browsing context builds a genuine project through the ordinary UI.
      const context=await browser.newContext({locale:'en-US',viewport:{width:1360,height:850}});
      await context.route('http://localhost/package-test',route=>route.fulfill({contentType:'text/html',body:source}));
      const ui=await context.newPage();await ui.goto('http://localhost/package-test');
      const save=async(n,bytes)=>{
        await ui.locator('#pptxInput').setInputFiles({name:n+'.pptx',buffer:Buffer.from(bytes),mimeType:'application/vnd.openxmlformats-officedocument.presentationml.presentation'});
        await ui.locator('#commitMessageInput').fill(n);
        await ui.locator('#saveVersionButton').click();
        await ui.locator('.history-message').filter({hasText:n}).first().waitFor({state:'attached'});
        await ui.locator('#historyTab').click();
      };
      await save('Initial',variants[0]);
      await ui.locator('#branchesTab').click();
      await ui.locator('#createBranchPanelButton').click();
      await ui.locator('#branchNameInput').fill('incoming');
      await ui.locator('#confirmBranchButton').click();
      await ui.locator('#historyTab').click();
      await ui.locator('#branchSelect option:checked').filter({hasText:'incoming'}).waitFor({state:'attached'});
      await save('Incoming branch',variants[3]);
      await ui.locator('#branchSelect').selectOption('refs/heads/main');
      await ui.locator('.history-message').filter({hasText:'Incoming branch'}).waitFor({state:'detached'});
      await save('Current branch',variants[2]);
      await ui.locator('#mergeTab').click();
      await ui.locator('#analyzeMergeButton').click();
      await ui.locator('#mergeResult').waitFor();
      assert.equal(await ui.locator('#performMergeButton').isEnabled(),false,'different settings require a choice');
      await ui.locator('#openConflictResolverButton').click();
      assert.equal(await ui.locator('.resolver-list-item').count(),1,'package-only conflict appears without empty semantic stage');
      await ui.locator('#use'+choice+'Button').click();
      assert.equal(await ui.locator('#resolverContinueButton').isEnabled(),true);
      await ui.locator('#resolverContinueButton').click();
      await ui.locator('#resolverReady').waitFor();
      await ui.locator('#resolverContinueButton').click();
      await ui.locator('#historyTab').click();
      await ui.locator('.history-message').filter({hasText:'Merge'}).first().waitFor();
      await ui.locator('[data-version-details]').first().click();
      const download=ui.waitForEvent('download');await ui.locator('#versionExportButton').click();
      const actual=Array.from(fs.readFileSync(await (await download).path()));
      const applied=await ui.evaluate(async bytes=>{
        const m=await window.mergeQA.parsePresentation(new File([Uint8Array.from(bytes)],'downloaded.pptx'));
        const d=new DOMParser().parseFromString(await window.mergeQA.readZipText(m._zip,'ppt/presProps.xml'),'application/xml'),show=d.getElementsByTagNameNS('*','showPr')[0];
        return [show.getAttribute('loop'),show.getAttribute('useTimings')];
      },actual);
      assert.deepEqual(applied,choice==='Ours'?[null,'0']:['1',null]);
      await context.close();
    }
    console.log('PASS: removed slide/notes/private media/rels/cache pruned; shared parts and originals preserved; show settings and explicit choices; unsupported one-sided XML; fast-forward and real UI resolution/export for both choices.');
  }finally{await browser.close()}
}
main().catch(e=>{console.error(e);process.exitCode=1});
