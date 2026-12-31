import fs from 'node:fs';
import assert from 'node:assert/strict';
import vm from 'node:vm';

const config = JSON.parse(fs.readFileSync(new URL('../app.config.json', import.meta.url), 'utf8'));
const source = fs.readFileSync(new URL('../src/index.template.html', import.meta.url), 'utf8');
const built = fs.readFileSync(new URL('../dist/index.html', import.meta.url), 'utf8');

for (const id of [
  'compareFromBranchSelect','compareFromSelect','compareToBranchSelect','compareToSelect','compareSwapButton',
  'compareFilterList','compareChangedOnlyButton','compareSlideList','visualCompare','visualSideGrid','visualLayered',
  'visualSplitHandle','visualBlinkToggle','visualMarkerToggle','visualSemanticList','visualNotesPanel','workingCompareButton'
]) {
  if (!source.includes(`id="${id}"`)) throw new Error(`v1.1.0 control missing: ${id}`);
}
for (const mode of ['side','overlay','split','blink']) {
  if (!source.includes(`data-visual-mode="${mode}"`)) throw new Error(`visual mode missing: ${mode}`);
}
for (const needle of [
  "tabDiff:'比較'",
  "tabDiff:'Compare'",
  "function showWorkingVisualCompare()",
  "function renderVisualCompare()",
  "function renderMarkerLayer(root,pair,side)",
  "function focusVisualMarker(id)",
  'id="visualSplitHandle" role="slider"',
  'data-i18n-aria-label="visualSplitPosition"',
  "matchMedia('(prefers-reduced-motion: reduce)').matches",
  "if(marker.category==='notes'||(state.compareFilter!=='all'&&marker.category!==state.compareFilter))continue",
  "state.visualBlinkTimer=setInterval",
  "visualBlinkPaused",
  "@media(max-width:760px){.repo-form{grid-template-columns:1fr}",
  ".visual-side-grid{grid-template-columns:1fr}",
  'id="reviewSlidePicker"',
  "connect-src 'none'"
]) {
  if (!source.includes(needle) && !built.includes(needle)) throw new Error(`v1.1.0 behavior marker missing: ${needle}`);
}
if (/data-i18n="filter(?:Text|Number|Object|Image|Layout|Formatting|Notes)"/.test(source)) throw new Error('undefined filter translation key remains');
if (source.includes("{text:'filterText'")) throw new Error('undefined visual marker translation map remains');
const builtConfig = JSON.parse(built.match(/^const APP_CONFIG=(.+);$/m)[1]);
if (builtConfig.version !== config.version || !built.includes("$('#buildVersion').textContent=APP_CONFIG.version")) throw new Error('Help version does not match app.config.json');
if (built.includes('__APP_CONFIG_JSON__') || built.includes('__BUILD_MANIFEST_JSON__') || built.includes('__EMBEDDED_ASSET_BUNDLE_JSON__') || built.includes('__APP_ICON_DATA_URI__')) throw new Error('build placeholders remain');
console.log('ok: v1.1.0 Visual Compare controls, modes, marker linkage, mobile CSS, translations, and CSP');

// The bundled renderer gives placeholder bounds in pixels after layout/master
// inheritance. Invalid or ambiguous shapes must not produce guessed boxes.
const ctx = vm.createContext({});
vm.runInContext(source.slice(source.indexOf('function renderedPlaceholderBoxes('), source.indexOf('async function renderVisualPair(')), ctx);
const node = {id:'1', placeholder:{idx:1}, position:{x:50,y:40}, size:{w:700,h:200}};
const objects = [1,2,3,4,5,6].map(id => ({sourceId:String(id),stableId:'shape-'+id,geometry:null}));
objects[1].geometry = {x:0,y:0,width:100,height:100};
const slide = {index:2,slideSize:{width:8000000,height:4000000},objects};
const nodes = [node,{...node,id:'2'},{...node,id:'3',hidden:true},{...node,id:'4',size:{w:0,h:75}},
  {...node,id:'5'},{...node,id:'5'},{...node,id:'6',placeholder:null}];
const boxes = ctx.renderedPlaceholderBoxes({width:800,height:400,slides:[null,{nodes}]},slide);
assert.deepEqual([...boxes.keys()],['shape-1']);
assert.deepEqual({...boxes.get('shape-1')},{x:500000,y:400000,width:7000000,height:2000000});
assert.equal(objects[0].geometry,null,'inheritance is for rendering only');
const ambiguous = {...slide, objects: [objects[0], {...objects[1], stableId: objects[0].stableId}]};
assert.equal(ctx.renderedPlaceholderBoxes({width:800,height:400,slides:[null,{nodes}]},ambiguous).size,0);

const media = new Uint8Array([0xef, 0xbb, 0xbf, 0x00]);
const xml = '<?xml version="1.0"?><t>keep\uFEFFthis</t>';
const parts = {
  presentationRels:'\uFEFF'+xml,
  slideRels:new Map([['slide1', '\uFEFF'+xml], ['slide2', xml]]),
  media:new Map([['image',media]])
};
const renderer = vm.createContext({Map});
vm.runInContext(source.slice(source.indexOf('function stripRendererXmlBom('),source.indexOf('async function prepareRendererInput(')),renderer);
renderer.stripRendererXmlBom(parts);
assert.equal(parts.presentationRels,xml);
assert.deepEqual([...parts.slideRels.values()],[xml,xml]);
assert.equal(parts.media.get('image'),media);
assert.deepEqual([...media],[0xef,0xbb,0xbf,0]);
