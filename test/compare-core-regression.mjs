import fs from 'node:fs';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import crypto from 'node:crypto';
import { Blob } from 'node:buffer';

const source = fs.readFileSync(new URL('../src/index.template.html', import.meta.url), 'utf8');
function sliceBetween(startNeedle, endNeedle) {
  const start = source.indexOf(startNeedle);
  const end = source.indexOf(endNeedle, start);
  if (start < 0 || end < 0) throw new Error(`Could not extract ${startNeedle}`);
  return source.slice(start, end);
}
const context = {
  console,
  Blob,
  state: { model: null, file: null, currentBranchRef: 'refs/heads/main' },
  safeBase: value => String(value || ''),
  commitDisplayName: commit => commit?.label || commit?.message || '',
  repoGet: async () => null,
  treeForCommit: async commit => ({ package: { filename: commit?.sourceFileName || '' }, sourceSha256: commit?.sourceSha256 || '', semantic: { fingerprint: commit?.fingerprint || '' } }),
  readCommitPackage: async commit => ({ tree: { package: { filename: commit.sourceFileName } }, buffer: new ArrayBuffer(8) }),
  semanticForCommit: async () => ({ schemaVersion: 1, slides: [] }),
  semanticSnapshot: value => value,
  stableStringify: value => JSON.stringify(value),
  sha256Text: async value => crypto.createHash('sha256').update(String(value)).digest('hex')
};
vm.createContext(context);
vm.runInContext(sliceBetween('function normalizeDiffText', 'const COMPARE_CORE_SCHEMA_VERSION'), context);
vm.runInContext(sliceBetween('const COMPARE_CORE_SCHEMA_VERSION', 'async function showCommitDiff'), context);

const geometry = (x = 0) => ({ x, y: 0, width: 1000000, height: 500000, rotation: 0 });
const formatting = (size = 20) => ({ fontFamily: 'Aptos', fontSize: size, bold: false, italic: false, textColor: '#000000', fill: null, lineColor: null, lineWidth: null });
const object = (id, { text = '', x = 0, size = 20, type = 'shape', resource = null, fingerprint = id } = {}) => ({ stableId: id, sourceId: id, name: id, type, placeholder: '', text, geometry: geometry(x), formatting: formatting(size), textLayout: { anchor: 'ctr', align: 'l', lIns: 0, rIns: 0, tIns: 0, bIns: 0 }, resource, shapePreset: 'rect', isTextBox: true, fingerprint });
const slide = (id, index, objects = [], notesText = '', fingerprint = id) => ({ index, stableId: id, sourceId: id, path: `ppt/slides/${id}.xml`, title: objects[0]?.text || id, notesText, themeFingerprint: 'theme', fingerprint, objects });
const snapshot = slides => ({ schemaVersion: 1, slides });
const run = (name, before, after, expected) => {
  const result = context.compareSemanticSnapshots(before, after);
  for (const [key, value] of Object.entries(expected)) {
    if (result.summary[key] !== value) throw new Error(`${name}: expected ${key}=${value}, got ${result.summary[key]}`);
  }
  console.log(`ok: ${name}`);
  return result;
};

run('unchanged', snapshot([slide('s1', 1, [object('o1', { text: 'Hello' })])]), snapshot([slide('s1', 1, [object('o1', { text: 'Hello' })])]), { changedSlides: 0 });
run('slide insertion', snapshot([slide('s1', 1), slide('s2', 2)]), snapshot([slide('s1', 1), slide('sx', 2), slide('s2', 3)]), { addedSlides: 1, movedSlides: 0 });
const shiftedInsertion = run('slide insertion with shifted PowerPoint ids',
  snapshot([
    slide('slide-256', 1, [object('a1', { text: 'Cover' })], '', 'cover'),
    slide('slide-257', 2, [object('a2', { text: 'Sales Overview Revenue 12.5' })], '', 'sales-old'),
    slide('slide-258', 3, [object('a3', { text: 'Visual Assets' })], '', 'visual-old'),
    slide('slide-259', 4, [object('a4', { text: 'Layout and Formatting' })], '', 'layout-old'),
    slide('slide-260', 5, [object('a5', { text: 'Object Inventory' })], '', 'objects-old'),
    slide('slide-261', 6, [object('a6', { text: 'Closing' })], '', 'closing-old')
  ]),
  snapshot([
    slide('slide-256', 1, [object('b1', { text: 'Cover' })], '', 'cover'),
    slide('slide-257', 2, [object('b2', { text: 'New Executive Summary' })], '', 'executive-new'),
    slide('slide-258', 3, [object('b3', { text: 'Sales Overview Revenue 13.2' })], '', 'sales-new'),
    slide('slide-259', 4, [object('b4', { text: 'Visual Assets' })], '', 'visual-new'),
    slide('slide-260', 5, [object('b5', { text: 'Object Inventory' })], '', 'objects-new'),
    slide('slide-261', 6, [object('b6', { text: 'Layout and Formatting' })], '', 'layout-new'),
    slide('slide-262', 7, [object('b7', { text: 'Closing' })], '', 'closing-new')
  ]),
  { addedSlides: 1, removedSlides: 0 });
if (!shiftedInsertion.rows.some(row => !row.original && row.revised?.title.includes('New Executive Summary'))) throw new Error('Shifted-id insertion was not classified as Added');
if (!shiftedInsertion.rows.some(row => row.original?.title.includes('Sales Overview') && row.revised?.title.includes('Sales Overview'))) throw new Error('Sales Overview was not matched across shifted slide ids');
if (!shiftedInsertion.rows.some(row => row.original?.title.includes('Closing') && row.revised?.title.includes('Closing'))) throw new Error('Closing was not matched across shifted slide ids');

// A coincidental ID or a swapped pair of indistinguishable blank slides must not
// create a move. An insertion before them changes positions, not their content.
const blankSlide=(id,index)=>({...slide(id,index,[],'','blank'),title:''});
run('indistinguishable blank divider slides',snapshot([blankSlide('a',1),blankSlide('b',2)]),
  snapshot([blankSlide('b',1),blankSlide('a',2)]),{changedSlides:0,movedSlides:0});
run('insert before duplicate dividers',snapshot([blankSlide('a',1),blankSlide('b',2)]),
  snapshot([slide('intro',1,[object('introTitle',{text:'Introduction'})]),blankSlide('a',2),blankSlide('b',3)]),
  {addedSlides:1,removedSlides:0,movedSlides:0});
const textResult = run('text and number', snapshot([slide('s1', 1, [object('o1', { text: 'Revenue 1,200', fingerprint: 'a' })])]), snapshot([slide('s1', 1, [object('o1', { text: 'Revenue 1,450', fingerprint: 'b' })])]), { text: 1, number: 1 });

const movedAmount = run('moved number',
  snapshot([slide('s1', 1, [object('o1', {text:'Total 145', x:0, fingerprint:'a'})])]),
  snapshot([slide('s1', 1, [object('o1', {text:'Total 165', x:50000, fingerprint:'b'})])]),
  { number: 1, layout: 1 });
const numberMarker = context.buildComparisonSlidePair(movedAmount.rows[0]).markers.find(marker => marker.category === 'number');
assert.equal(numberMarker.original.x, 0);
assert.equal(numberMarker.revised.x, 50000);

const budget = text => snapshot([slide('budget', 1, [object('amount', { text })])]);
const budgetDiff = run('full-width Japanese budget', budget('予算 １００万円'), budget('予算 １５０万円'), { changedSlides: 1, text: 1, number: 1 });
const [amount] = budgetDiff.rows[0].semantic.numberChanges;
assert.equal(amount.original, '１００万円');
assert.equal(amount.revised, '１５０万円');
run('numeric width alone preserves the value', budget('価格 ￥１，０００．５０'), budget('価格 ¥1,000.50'), { text: 1, number: 0 });
const rate = run('full-width signed percentage', budget('差額 −１．５％'), budget('差額 ＋２．５％'), { number: 1 });
assert.equal(rate.rows[0].semantic.numberChanges[0].revised, '＋２．５％');

const reorderedBefore = snapshot([slide('s-layer', 1, [
  object('old-a', { text: 'Layer A', fingerprint: 'layer-a' }),
  object('old-b', { text: 'Layer B', fingerprint: 'layer-b' })
])]);
const reorderedAfter = snapshot([slide('s-layer', 1, [
  object('new-b', { text: 'Layer B', fingerprint: 'layer-b' }),
  object('new-a', { text: 'Layer A', fingerprint: 'layer-a' })
])]);
run('stacking order with regenerated object IDs', reorderedBefore, reorderedAfter,
  { object: 1, changedSlides: 1 });
run('line break is a text change',
  snapshot([slide('s-text', 1, [object('o', { text: 'Total\n100 yen', fingerprint: 'old' })])]),
  snapshot([slide('s-text', 1, [object('o', { text: 'Total 100 yen', fingerprint: 'new' })])]),
  { text: 1, changedSlides: 1 });
run('full-width letters are a text change',
  snapshot([slide('s-text', 1, [object('o', { text: 'ＡＢＣ', fingerprint: 'old' })])]),
  snapshot([slide('s-text', 1, [object('o', { text: 'ABC', fingerprint: 'new' })])]),
  { text: 1, changedSlides: 1 });

const image = { kind: 'image', sha256: 'abc', size: 123 };
run('image move is layout', snapshot([slide('s1', 1, [object('img', { type: 'image', resource: image, fingerprint: 'a' })])]), snapshot([slide('s1', 1, [object('img', { type: 'image', resource: image, x: 50000, fingerprint: 'b' })])]), { image: 0, layout: 1 });
run('formatting', snapshot([slide('s1', 1, [object('o1', { text: 'Title', size: 20, fingerprint: 'a' })])]), snapshot([slide('s1', 1, [object('o1', { text: 'Title', size: 24, fingerprint: 'b' })])]), { formatting: 1 });
run('speaker notes', snapshot([slide('s1', 1, [], 'old')]), snapshot([slide('s1', 1, [], 'new')]), { notes: 1 });

const baseSlide = slide('s2', 2, [object('title', { text: 'Second slide' })]);
const backdrop = color => snapshot([{ ...baseSlide, backgroundColor: color }]);
const backgroundDiff = run('slide background only', backdrop('#FFFFFF'), backdrop('#FFE066'),
  { changedSlides: 1, formatting: 1, object: 0, layout: 0 });
const backgroundPair = context.buildComparisonSlidePair(backgroundDiff.rows[0]);
if (backgroundPair.categoryCounts.formatting !== 1 || backgroundPair.markers.length) {
  throw new Error('A slide background must be filterable without attaching a marker to a shape');
}
run('same background', backdrop('#FFFFFF'), backdrop('#FFFFFF'), { changedSlides: 0, formatting: 0 });

const from = { kind: 'working', id: 'working:a', cacheKey: 'working:a', filename: 'a.pptx', sourceSha256: 'a', semanticFingerprint: 'a', _model: snapshot([slide('s1', 1, [object('o1', { text: 'Revenue 1,200', fingerprint: 'a' })])]), _file: new Blob(['a']) };
const to = { kind: 'working', id: 'working:b', cacheKey: 'working:b', filename: 'b.pptx', sourceSha256: 'b', semanticFingerprint: 'b', _model: snapshot([slide('s1', 1, [object('o1', { text: 'Revenue 1,450', fingerprint: 'b' })])]), _file: new Blob(['b']) };
const session = await context.buildComparisonSession(from, to, { mode: 'working' });
if (session.categories.find(x => x.id === 'text')?.count !== 1 || session.categories.find(x => x.id === 'number')?.count !== 1) throw new Error('Category alignment failed');
if (!session.slidePairs[0].markers.some(x => x.id.endsWith(':text:1'))) throw new Error('Stable marker ID missing');
if (context.comparisonRendererCacheKey(from, 's1', 'renderer-v1') !== 'renderer-v1|working:a|s1') throw new Error('Renderer cache key is not stable');
if ((await context.packageForComparisonInput(from)).kind !== 'working') throw new Error('Working package resolver failed');
const stored = await context.packageForComparisonInput({kind:'commit', _commit:{id:'c', sourceFileName:'saved.pptx'}});
assert.equal(stored.filename, 'saved.pptx');
assert.ok(stored.buffer instanceof ArrayBuffer);
console.log(`ok: Compare Core session ${session.id.slice(0, 12)}`);
