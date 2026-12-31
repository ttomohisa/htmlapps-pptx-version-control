import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { deflateRawSync } from 'node:zlib';

const source = fs.readFileSync(new URL('../src/index.template.html', import.meta.url), 'utf8');
const getLine = prefix => {
  const matches = source.split('\n').filter(line => line.startsWith(prefix));
  assert.equal(matches.length, 1, prefix);
  return matches[0];
};
const between = (start, end) => {
  const a = source.indexOf(start), b = source.indexOf(end, a);
  assert.ok(a >= 0 && b > a, start);
  return source.slice(a, b);
};

const zipContext = vm.createContext({ TextEncoder, TextDecoder, Blob, DecompressionStream, Uint8Array, DataView });
const zipCode = [
  getLine('class PptxError '),
  getLine('const utf8='),
  getLine('function u16('),
  getLine('function findEocd('),
  getLine('function isUnsafePath('),
  getLine('function readZipDirectory('),
  getLine('function localPayload('),
  getLine('function crc32Bytes('),
  getLine('function concatChunks('),
  getLine('function makeStoredZip('),
  getLine('function rebuildZip('),
  getLine('async function readZipEntry('),
  getLine('async function verifyRebuild(')
].join('\n');
vm.runInContext(zipCode + '\nthis.zip = { makeStoredZip, readZipDirectory, readZipEntry, rebuildZip, verifyRebuild };', zipContext);
const zip = zipContext.zip;

test('valid stored part passes CRC and full package verification', async () => {
  const bytes = zip.makeStoredZip([{ name: 'ppt/media/file.bin', data: Uint8Array.from([1, 2, 3, 4]) }]);
  const archive = zip.readZipDirectory(bytes.buffer);
  assert.deepEqual(Array.from(await zip.readZipEntry(archive, 'ppt/media/file.bin')), [1, 2, 3, 4]);
  assert.equal(await zip.verifyRebuild(archive, zip.rebuildZip(archive).buffer), true);
});

test('tampered stored part fails read and cannot be reported as a verified export', async () => {
  const name = 'ppt/media/file.bin';
  const bytes = zip.makeStoredZip([{ name, data: Uint8Array.from([1, 2, 3, 4]) }]);
  const changed = bytes.slice();
  changed[30 + new TextEncoder().encode(name).length + 1] ^= 255;
  const archive = zip.readZipDirectory(changed.buffer);
  await assert.rejects(zip.readZipEntry(archive, name), { code: 'invalidZip' });
  await assert.rejects(zip.verifyRebuild(archive, zip.rebuildZip(archive).buffer), { code: 'verifyFailed' });
});

test('compressed payload cannot exceed its advertised length while streaming', async () => {
  const name = 'ppt/media/oversized.bin';
  const compressed = deflateRawSync(Buffer.alloc(100_000, 65));
  const bytes = zip.makeStoredZip([{ name, data: compressed }]);
  const view = new DataView(bytes.buffer);
  const archive = zip.readZipDirectory(bytes.buffer), central = view.getUint32(bytes.length - 6, true);
  assert.ok(archive.entries.length === 1);
  view.setUint16(8, 8, true);
  view.setUint16(central + 10, 8, true);
  view.setUint32(central + 24, 10, true);
  const fake = zip.readZipDirectory(bytes.buffer);
  await assert.rejects(zip.readZipEntry(fake, name), { code: 'unsafePackage' });
});

const comparisonContext = vm.createContext({
  console,
  stableStringify: value => JSON.stringify(value),
  sha256Text: async () => '',
  language: 'en'
});
vm.runInContext(between('function normalizeDiffText', 'const COMPARE_CORE_SCHEMA_VERSION'), comparisonContext);
const makeObject = (id, target = '') => ({
  stableId: id, sourceId: id, name: id, type: 'shape', placeholder: 'title',
  text: 'Example', fingerprint: id + target, geometry: { x: 0, y: 0, width: 10000, height: 10000 },
  formatting: { fontSize: 12 }, textLayout: { anchor: 't' },
  hyperlinks: target ? [{ kind: 'hlinkClick', target, action: '', tooltip: '' }] : []
});
const slide = objects => ({ stableId: 'slide-1', index: 1, title: 'Example', objects, notesText: '' });

test('changed hyperlink target is an object-level semantic difference', () => {
  const a = slide([makeObject('o1', 'https://example.com/a')]);
  const b = slide([makeObject('o1', 'https://example.com/b')]);
  const diff = comparisonContext.diffSlidePair({ original: a, revised: b });
  assert.equal(diff.objectChanges.length, 1);
});

test('changing only shape/image stacking order is visible in object diff', () => {
  const a = slide([makeObject('shape-1'), { ...makeObject('image-2'), type: 'image' }]);
  const b = slide([a.objects[1], a.objects[0]]);
  const diff = comparisonContext.diffSlidePair({ original: a, revised: b });
  assert.ok(diff.objectChanges.some(item => item.kind === 'reordered'));
});

const mergeContext = vm.createContext({
  stableStringify: v => JSON.stringify(v),
  matchSemanticObjects: (a, b) => a.objects.map((v, i) => ({
    original: { ...v, _objectIndex: i + 1 },
    revised: { ...b.objects[i], _objectIndex: i + 1 }
  })),
  matchSemanticSlides: (a, b) => a.slides.map((v, i) => ({
    original: { ...v, _matchIndex: i },
    revised: { ...b.slides[i], _matchIndex: i }
  }))
});
vm.runInContext(between('function deepCloneJson', 'async function commitAncestorDistances') +
  '\nthis.merge = threeWayMergeSemantic;', mergeContext);

vm.runInContext(between('function findSlidePlanForPath', 'function renderConflictResolver') + '\nthis.resolve = applySemanticResolution;', mergeContext);

const snapshot = formatting => ({
  slideSize: { width: 100, height: 50 },
  slides: [{ stableId: 'slide-1', sourceId: '1', notesText: '', themeFingerprint: '',
    objects: [{ stableId: 'o1', sourceId: '1', type: 'shape', text: 'Example',
      formatting, geometry: { x: 0, y: 0, width: 10, height: 10 } }] }]
});

test('independent font size and fill edits merge without a false semantic conflict', () => {
  const base = snapshot({ fontSize: 12, fill: 'white' });
  const ours = snapshot({ fontSize: 14, fill: 'white' });
  const theirs = snapshot({ fontSize: 12, fill: 'blue' });
  const result = mergeContext.merge(base, ours, theirs);
  assert.equal(result.conflicts.length, 0);
  assert.equal(result.merged.slides[0].objects[0].formatting.fontSize, 14);
  assert.equal(result.merged.slides[0].objects[0].formatting.fill, 'blue');
});

test('divergent edits to the same formatting property remain explicit conflicts', () => {
  const result = mergeContext.merge(
    snapshot({ fontSize: 12, fill: 'white' }),
    snapshot({ fontSize: 14, fill: 'white' }),
    snapshot({ fontSize: 18, fill: 'white' })
  );
  assert.equal(result.conflicts.length, 1);
  assert.match(result.conflicts[0].path, /fontSize$/);
});

test('merge keeps a background edit alongside independent text edits and resolves conflicting colors', () => {
  const base = snapshot({ fontSize: 12 });
  base.slides[0].backgroundColor = '#FFFFFF';
  const ours = structuredClone(base), theirs = structuredClone(base);
  ours.slides[0].objects[0].text = 'Edited';
  theirs.slides[0].backgroundColor = '#FFE066';
  const merged = mergeContext.merge(base, ours, theirs);
  assert.equal(merged.conflicts.length, 0);
  assert.equal(merged.merged.slides[0].backgroundColor, '#FFE066');
  assert.equal(merged.merged.slides[0].objects[0].text, 'Edited');
  ours.slides[0].backgroundColor = '#0000FF';
  const divergent = mergeContext.merge(base, ours, theirs);
  assert.equal(divergent.conflicts.length, 1);
  mergeContext.resolve(divergent, divergent.conflicts[0], { choice: 'theirs' });
  assert.equal(divergent.slidePlans[0].merged.backgroundColor, '#FFE066');
});

test('manual text resolution keeps separate paragraphs rather than injecting raw newlines', () => {
  const code = getLine('function setTextContentInObject(');
  assert.match(code, /split\('\\n'\)/);
  assert.match(code, /parent\.appendChild\(p\)/);
  assert.match(code, /xml:space/);
});

test('changed source bytes remain saveable even if the semantic fingerprint is equal', () => {
  assert.match(source, /fileState==='changed'\|\|fileState==='noise'/);
  assert.match(source, /parent&&parent\.sourceSha256===state\.model\.sourceSha256/);
});

test('mixed-slide materialization detects a changed object z-order before writing OOXML', () => {
  const guard = getLine('function relativeObjectOrderUnchanged(');
  const context = vm.createContext({});
  vm.runInContext(guard + '\nthis.check = relativeObjectOrderUnchanged;', context);
  const original = { objects: [{ stableId: 'shape' }, { stableId: 'image' }] };
  const revised = { objects: [{ stableId: 'image' }, { stableId: 'shape' }] };
  assert.equal(context.check(original, revised), false);
  assert.equal(context.check(original, original), true);
  assert.match(getLine('async function materializeMixedSlide('), /relativeObjectOrderUnchanged/);
});

test('resolving a font-size conflict updates the nested formatting plan', () => {
  const result = mergeContext.merge(
    snapshot({ fontSize: 12, fill: 'white' }),
    snapshot({ fontSize: 14, fill: 'white' }),
    snapshot({ fontSize: 18, fill: 'white' })
  );
  assert.equal(result.conflicts.length, 1);
  mergeContext.resolve(result, result.conflicts[0], { choice: 'theirs' });
  const plan = result.slidePlans[0].objectPlans[0];
  assert.equal(plan.merged.formatting.fontSize, 18);
  assert.equal(plan.groupSources.formattingKeys.fontSize, 'theirs');
  assert.equal(plan.groupSources.formatting, 'theirs');
  assert.equal(result.merged.slides[0].objects[0].formatting.fontSize, 14,
    'the aggregate is rebuilt after conflict resolution rather than modified in place');
});

test('older stored fingerprint cannot mark byte-identical PPTX as changed', () => {
  const lines = [getLine('function latestCommit('), getLine('function currentFileState('), getLine('function currentWorkingComparable(')].join('\n');
  const state = { project: { id: 'p' }, history: [{ sourceSha256: 'same-sha', fingerprint: 'old-model' }],
    model: { sourceSha256: 'same-sha', fingerprint: 'new-model' }, checkoutCommitId: '', file: {} };
  const fn = vm.runInNewContext(lines + '\nthis.result = { currentFileState, currentWorkingComparable }; result;', { state });
  assert.equal(fn.currentFileState(), 'same');
  assert.equal(fn.currentWorkingComparable(), false);
  state.model.sourceSha256 = 'other-sha';
  state.model.fingerprint = 'old-model';
  assert.equal(fn.currentFileState(), 'noise');
  assert.equal(fn.currentWorkingComparable(), true, 'different packages can be compared before saving');
  state.checkoutCommitId = 'past';
  assert.equal(fn.currentWorkingComparable(), false);
});

test('manual merge text refuses table objects instead of rewriting only the first cell', () => {
  const code = getLine('function setTextContentInObject(');
  assert.match(code, /node.localName!=='sp'/);
  assert.match(code, /directByLocal\(node,'txBody'\)/);
});

test('repository writes only resolve after transaction completion', () => {
  const code = getLine('async function repoRequest(');
  assert.match(code, /tx\.oncomplete=\(\)=>resolve\(result\)/);
  assert.doesNotMatch(code, /req\.onsuccess=\(\)=>resolve/);
});

test('project index reads wait for completion and reject a late abort', async () => {
  for (const abort of [false, true]) {
    const rows = [{ projectId: 'p' }], req = { result: rows };
    const tx = { objectStore: store => {
      assert.equal(store, 'refs');
      return { index: key => {
        assert.equal(key, 'projectId');
        return { getAll: id => { assert.equal(id, 'p'); return req; } };
      } };
    } };
    const c = vm.createContext({ openRepoDb: async () => ({ transaction: () => tx }) });
    vm.runInContext([getLine('async function repoRequest('), getLine('async function repoGetByProject(')].join('\n'), c);
    let resolved = false;
    const read = c.repoGetByProject('refs', 'p').then(value => { resolved = true; return value; });
    await new Promise(setImmediate);
    req.onsuccess();
    await new Promise(setImmediate);
    assert.equal(resolved, false);
    if (abort) {
      tx.onabort();
      await assert.rejects(read, /aborted/);
    } else {
      tx.oncomplete();
      assert.equal(await read, rows);
    }
  }
});

test('history metadata loads from stored bytes or Blobs without a temporary Blob read', async () => {
  const json = JSON.stringify({title:'売上の比較', value:165});
  const records = new Map([
    ['bytes', {data:new TextEncoder().encode(json).buffer}],
    ['blob', {data:new Blob([json], {type:'application/json'})}],
    ['invalid', {data:new Uint8Array([123]).buffer}]
  ]);
  const c = vm.createContext({
    ArrayBuffer, utf8:new TextDecoder(),
    repoRequest: async (store, mode, action) => {
      assert.equal(store, 'objects');
      assert.equal(mode, 'readonly');
      return action(records);
    }
  });
  vm.runInContext(between('async function getJsonObject(', 'function semanticSnapshot('), c);
  for (const id of ['bytes','blob']) assert.deepEqual({...await c.getJsonObject(id)}, JSON.parse(json));
  await assert.rejects(c.getJsonObject('missing'), /Missing object/);
  await assert.rejects(c.getJsonObject('invalid'), {name:'SyntaxError'});
});

test('saved comparison reuses the validated PPTX buffer for both storage formats', async () => {
  for (const storedAsBytes of [true, false]) {
    const buffer = new Uint8Array([80,75,3,4]).buffer;
    const reads = [], checked = [], rendered = [];
    const blob = new Blob([buffer], {type:'application/test'});
    blob.arrayBuffer = async () => { reads.push('read'); return buffer; };
    const c = vm.createContext({
      ArrayBuffer, Blob, Uint8Array, state:{rendererPresentationCache:new Map()},
      treeForCommit:async () => ({package:{object:'source',filename:'deck.pptx'}}),
      repoRequest:async (store,mode,action) => action(new Map([['source',{data:storedAsBytes?buffer:blob,mime:blob.type}]])),
      readZipDirectory:bytes => { checked.push(bytes); return {}; },
      RENDERER_FOUNDATION_VERSION:'test', comparisonRendererCacheKey:()=>'test', comparisonInputCacheKey:()=>'c',
      loadRendererModule:async () => ({
        parseZip:async bytes => { rendered.push(bytes); return {}; },
        buildPresentation:() => ({slides:[]})
      }),
      trimRendererPresentationCache:()=>{}
    });
    vm.runInContext([
      getLine('function objectBlob('),
      between('async function readCommitPackage(', 'function saveBlob('),
      between('async function packageForComparisonInput(', 'function comparisonPairKey('),
      between('function stripRendererXmlBom(', 'async function prepareRendererSession(')
    ].join('\n'), c);
    const commit = {id:'c'};
    await c.prepareRendererInput({kind:'commit',_commit:commit});
    assert.deepEqual(reads, storedAsBytes?[]:['read']);
    assert.equal(checked[0],buffer);
    assert.equal(rendered[0],buffer);
    const download = await c.packageForCommit(commit);
    assert.ok(download.obj.data instanceof Blob);
    assert.equal(download.obj.data.type,blob.type);
    assert.deepEqual(new Uint8Array(await download.obj.data.arrayBuffer()),new Uint8Array(buffer));
  }
});

test('materializer uses safe single-run text transfer for independently edited text and styles', () => {
  assert.match(getLine('function mergeSingleRunText('), /ta\[0\]\.textContent=tb\[0\]\.textContent/);
  const materializer = between('async function materializeMixedSlide(', 'async function ensureContentTypes(');
  assert.match(materializer, /ownFontChange=/);
  assert.match(materializer, /ownLayout=/);
  assert.match(materializer, /mergeSingleRunText\(oursNode,theirsNode\)/);
  assert.match(materializer, /mergeSingleRunFormatting\(oursNode,theirsNode\)/);
});

test('mixed slides refuse hyperlink relationship copies and duplicate object IDs', () => {
  const materializer = between('async function materializeMixedSlide(', 'async function ensureContentTypes(');
  assert.match(materializer, /op\.theirs\?\.hyperlinks\?\.length/);
  assert.match(materializer, /slideHasUniqueObjectIds\(oursDoc\)/);
  const context = vm.createContext({ nodesByLocal: root => root.nodes });
  vm.runInContext(getLine('function slideHasUniqueObjectIds(')+'\nthis.check=slideHasUniqueObjectIds;',context);
  const node = id => ({ getAttribute: () => id });
  assert.equal(context.check({ nodes: [node('2'),node('3')] }),true);
  assert.equal(context.check({ nodes: [node('2'),node('2')] }),false);
});

test('merged OOXML is rejected if the parsed result differs from the semantic merge plan', () => {
  const context = vm.createContext({ stableStringify: v => JSON.stringify(v) });
  vm.runInContext([
    getLine('function objectMeaning('),
    getLine('function slideMeaning('),
    getLine('function semEqual('),
    getLine('function verifyMaterializedMerge(')
  ].join('\n')+'\nthis.verify=verifyMaterializedMerge;', context);
  const object = { type: 'shape', text: 'Original', formatting: { bold: true } };
  const slide = { objects: [object], notesText: '', themeFingerprint: '' };
  const semantic = { order: ['slide:s1'], slidePlans: [{ key: 'slide:s1', merged: slide }] };
  assert.equal(context.verify(semantic, { slides: [slide] }).length, 0);
  assert.equal(context.verify(semantic, { slides: [{ ...slide, objects: [{ ...object, text: 'Lost text' }] }] }).length, 1);
  assert.equal(context.verify(semantic, { slides: [] }).length, 1);
});

test('unmodeled slide XML and relationships are compared before a merge is accepted', () => {
  assert.match(getLine('async function slideAncillarySignature('), /canonicalizeXml/);
  assert.match(getLine('async function slideAncillarySignature('), /relationships/);
  assert.match(between('async function materializeMerge(', 'async function analyzeMerge('), /discarded!==baseAnc&&discarded!==source/);
  assert.match(between('async function materializeMerge(', 'async function analyzeMerge('), /verifyMaterializedMerge\(semantic,model\)/);
  assert.match(getLine('function applyMaterialResolutions('), /plan.materialResolved=true/);
});


test('merge analysis from a switched branch cannot revive after delayed completion', async () => {
  let resolveAnalysis;
  const pending = new Promise(resolve => { resolveAnalysis = resolve; });
  const state = { project:{id:'p'}, currentBranchRef:'refs/heads/main',
    currentBranch:'main', mergeSourceRef:'refs/heads/feature', busy:false,
    mergeLoading:false, mergeAnalysisEpoch:0, mergeAnalysis:null };
  const messages=[];
  const ctx=vm.createContext({
    state, $: () => ({disabled:false}),
    analyzeMerge: async () => pending,
    resetMergeResolverState:()=>{},
    mergeAnalysisKey:()=> 'key', renderMerge:()=>{}, renderMergeSourceOptions:()=>{},
    AppToast:{show:x=>messages.push(x.message)},t:x=>x,
    console
  });
  vm.runInContext(getLine('async function analyzeSelectedMerge(')+'\nthis.analyzeSelectedMerge=analyzeSelectedMerge;',ctx);
  const inFlight=ctx.analyzeSelectedMerge();
  state.currentBranchRef='refs/heads/other';
  state.currentBranch='other';
  state.mergeAnalysisEpoch++;
  resolveAnalysis({projectId:'p',targetRef:'refs/heads/main',sourceRef:'refs/heads/feature',
    oursCommit:{id:'old-main'},theirsCommit:{id:'feature'},preview:{file:{}}});
  await inFlight;
  assert.equal(state.mergeAnalysis,null,'stale result must not be reintroduced');
  assert.deepEqual(messages,[]);
});

test('merge analysis rejects a head that changed after parsing', async () => {
  const state={project:{id:'p'},currentBranchRef:'refs/heads/main',mergeSourceRef:'refs/heads/feature'};
  const refs=new Map([['refs/heads/main','main-A'],['refs/heads/feature','feature-A']]);
  const ctx=vm.createContext({state,getBranchRef:async(_,ref)=>({commitId:refs.get(ref)})});
  vm.runInContext(getLine('async function mergeAnalysisIsCurrent(')+'\nthis.check=mergeAnalysisIsCurrent;',ctx);
  const analysis={projectId:'p',targetRef:'refs/heads/main',sourceRef:'refs/heads/feature',
    oursCommit:{id:'main-A'},theirsCommit:{id:'feature-A'}};
  assert.equal(await ctx.check(analysis),true);
  refs.set('refs/heads/main','main-B');
  assert.equal(await ctx.check(analysis),false,'stale target ref must be refused');
  refs.set('refs/heads/main','main-A');
  refs.set('refs/heads/feature','feature-B');
  assert.equal(await ctx.check(analysis),false,'stale source ref must be refused');
  refs.set('refs/heads/feature','feature-A');
  state.currentBranchRef='refs/heads/other';
  assert.equal(await ctx.check(analysis),false,'changed destination branch must be refused');
});

test('stale merge is rejected before any IndexedDB write', async () => {
  const analysis={projectId:'p',targetRef:'refs/heads/main',sourceRef:'refs/heads/feature',
    oursCommit:{id:'main-A'},theirsCommit:{id:'feature-A'},preview:{file:{name:'preview.pptx'},model:{}}};
  const state={project:{id:'p'},currentBranchRef:'refs/heads/other',
    mergeSourceRef:'refs/heads/feature',mergeAnalysis:analysis,busy:false};
  let writes=0,rendered=0,notification='';
  const ctx=vm.createContext({state,
    $:()=>({disabled:false}),
    setStatus:()=>{},t:x=>x,
    mergeAnalysisIsCurrent:async()=>false,
    repoWrite:async()=>{writes++},
    resetMergeResolverState:()=>{},renderMerge:()=>{rendered++},
    AppToast:{show:x=>{notification=x.message}},console});
  vm.runInContext(between('async function performSelectedMerge(', 'function requestDeleteProject(')+'\nthis.perform=performSelectedMerge;',ctx);
  await ctx.perform();
  assert.equal(writes,0);
  assert.equal(state.mergeAnalysis,null);
  assert.equal(state.busy,false);
  assert.equal(notification,'mergeStale');
  assert.equal(rendered,1);
});

for (const failure of ['write', 'refresh', 'render', null]) {
  test('merge distinguishes commit from refresh failure: ' + (failure || 'success'), async () => {
    const preview = {file: {name: 'result.pptx'}, model: {sourceSha256: 'hash', fingerprint: 'fp'}};
    const analysis = {projectId: 'p', targetRef: 'refs/heads/main', sourceRef: 'refs/heads/feature',
      baseCommit: {id: 'base'}, oursCommit: {id: 'ours'}, theirsCommit: {id: 'theirs'}, preview};
    const state = {project: {id: 'p', versionCount: 3}, currentBranch: 'main', currentBranchRef: analysis.targetRef, mergeAnalysis: analysis};
    const notifications = [], writes = [], opened = [], loads = [];
    const noop = () => {};
    const c = vm.createContext({
      state, $: () => ({}), t: key => key, setStatus: noop, branchShortName: ref => ref,
      mergeAnalysisIsCurrent: async () => true, sha256Text: async () => 'merged',
      makeObjectRecord: async kind => ({id: kind}), semanticSnapshot: x => x, stableStringify: JSON.stringify,
      repoWrite: async records => {
        if (failure === 'write') throw new Error('aborted');
        writes.push(records);
      },
      refreshBranchState: async () => { if (failure === 'refresh') throw new Error('cannot read'); },
      loadProjectHistory: async () => [writes[0].commit], computeProjectStats: noop, refreshLocalProjects: noop,
      resetMergeResolverState: noop, renderMerge: noop,
      loadFile: async (file, options) => {
        loads.push([file, options.preparedModel]);
        if (failure === 'render') throw new Error('view failed');
        return true;
      },
      startNewProject: async () => { state.project = null; state.phase = 'empty'; },
      openProject: id => opened.push(id), AppToast: {show: note => notifications.push(note)}
    });
    vm.runInContext(between('async function performSelectedMerge(', 'function requestDeleteProject('), c);
    await c.performSelectedMerge();
    assert.equal(state.busy, false);
    assert.equal(notifications.length, 1);
    const [note] = notifications;
    if (failure === 'write') {
      assert.equal(note.message, 'mergeFailed');
      assert.equal(state.mergeAnalysis, analysis, 'an aborted save can be retried');
      assert.equal(state.project.versionCount, 3);
      assert.deepEqual(writes, []);
      return;
    }
    assert.equal(state.mergeAnalysis, null);
    assert.deepEqual(Array.from(writes[0].commit.parents), ['ours','theirs']);
    assert.equal(writes[0].refs[1].commitId, 'merged');
    if (failure) {
      assert.equal(note.message, 'mergeSavedReopen');
      assert.equal(state.project, null, 'the stale workspace cannot be used');
      note.onAction();
      assert.deepEqual(opened, ['p']);
      state.phase = 'project';
      note.onAction();
      assert.deepEqual(opened, ['p'], 'recovery cannot replace a newly opened presentation');
    } else {
      assert.equal(note.message, 'mergeCompleted');
      assert.equal(state.project.versionCount, 4);
      assert.deepEqual(loads, [[preview.file, preview.model]]);
    }
    await c.performSelectedMerge();
    assert.equal(writes.length, 1, 'a completed merge cannot be repeated');
  });
}

test('package-only shape effects are included in ancillary comparison', () => {
  const code=getLine('async function slideAncillarySignature(');
  assert.match(code,/effectLst/);
  assert.match(code,/effectDag/);
  assert.match(code,/objectEffects/);
  assert.match(code,/cNvPr/);
});

const projectImportContext = vm.createContext({ Blob, Uint8Array });
vm.runInContext(getLine('function validateProjectImportPayload(') + '\n' +
  getLine('async function validateProjectImportRecords(') +
  '\nthis.projectImport = { validateProjectImportPayload, validateProjectImportRecords };', projectImportContext);
test('project import rejects incomplete, checksum-valid tree data', async () => {
  const treeId = 'a'.repeat(64), commitId = 'b'.repeat(64);
  const payload = { format: 'pptx-version-control-project', schemaVersion: 1,
    project: { id: 'source-project', headRef: 'refs/heads/main' },
    objects: [{ id: treeId, kind: 'tree', size: 2, data: 'e30=' }],
    commits: [{ id: commitId, projectId: 'source-project', tree: treeId, parents: [] }],
    refs: [{ name: 'HEAD', symbolic: 'refs/heads/main' }, { name: 'refs/heads/main', commitId }] };
  assert.equal(projectImportContext.projectImport.validateProjectImportPayload(payload), true);
  await assert.rejects(projectImportContext.projectImport.validateProjectImportRecords(payload,
    [{ id: treeId, kind: 'tree', data: new Blob(['{}']) }]), /Incomplete tree object/);
});

test('unsaved PPTX guard is wired to all history-replacing navigation', () => {
  for (const name of ['switchBranch', 'openProject', 'loadStoredCommit', 'startNewProject']) {
    assert.match(getLine('async function ' + name + '('), /confirmDiscardWorkingChanges\(\)/, name);
  }
  assert.match(getLine('async function confirmBranchDialog('), /confirmDiscardWorkingChanges\(\)/);
  assert.match(source, /id="discardWorkingDialog"/);
  assert.match(source, /skipDiscardCheck:true/);
});
