import fs from 'node:fs';
import vm from 'node:vm';
import test from 'node:test';
import assert from 'node:assert/strict';

const source=fs.readFileSync(new URL('../src/index.template.html',import.meta.url),'utf8');
function reportHelpers(){
  const declarations=source.slice(source.indexOf('const COMPARE_CATEGORY_DEFS='),source.indexOf('// REPORT MODEL: BEGIN'));
  const report=source.match(/\/\/ REPORT MODEL: BEGIN\n([\s\S]*?)\/\/ REPORT MODEL: END/)?.[1];
  assert.ok(report,'report has a bounded, testable projection');
  const c=vm.createContext({t:s=>s});
  const helpers=source.split('\n').filter(line=>['tokenizeDiffText','matchesComparisonFilter','formatDiffValue'].some(name=>line.startsWith('function '+name+'('))).join('\n');
  vm.runInContext(declarations+helpers+'\n'+report+'\nthis.collect=collectComparisonReportRows;',c);
  return (session,options)=>JSON.parse(JSON.stringify(c.collect(session,options)));
}

const pair = (before,after,semantic={},options={})=>({
  original:before===null?null:{index:before,title:'Hidden title A',notesText:'Raw private notes',objects:[]},
  revised:after===null?null:{index:after,title:'Hidden title B',notesText:'Raw private notes B',objects:[]},
  semantic,categoryCounts:{text:semantic.textChanges?.length||0,number:semantic.numberChanges?.length||0,notes:semantic.notesChanges?.length||0},changed:true,...options
});
const textDiff=(original,revised)=>({
  original:'Unchanged glue '+original+' Unchanged suffix',revised:'Unchanged glue '+revised+' Unchanged suffix',
  originalObject:{text:'Original object body',name:'Original object name'},
  diff:{original:[{kind:'equal',text:'Unchanged glue '},{kind:'removed',text:original},{kind:'equal',text:' Unchanged suffix'}],
    revised:[{kind:'equal',text:'Unchanged glue '},{kind:'added',text:revised},{kind:'equal',text:' Unchanged suffix'}]}
});
const session={from:{filename:'Original source',_file:'Raw PPTX'},to:{label:'Private version name'},result:{summary:{notes:4}},
  slidePairs:[
    pair(1,1,{textChanges:[textDiff('alpha','beta')],numberChanges:[{original:'10',revised:'12',object:{text:'Hidden number context'}}],
      objectChanges:[{kind:'changed',revised:{name:'Hidden shape',hyperlinks:['https://example.invalid/private']}}],notesChanges:[textDiff('Old note','New note')]}),
    pair(2,2,{notesChanges:[textDiff('Hidden-only note A','Hidden-only note B')]}),
    pair(3,3,{textChanges:[textDiff('Third alpha','Third beta')]}),
    pair(4,4,{}, {changed:false}),
    pair(5,null),
    pair(null,6),
    pair(6,5,{}, {moved:true})
  ]};
const pairs = rows => rows.map(r=>[r.before,r.after]);
test('a slide background exports its colors without including unrelated text or notes',()=>{
  const change={scope:'slide',changes:[
    {kind:'backgroundColor',labelKey:'backgroundColor',original:'#FFFFFF',revised:'#FFE066'},
    {labelKey:'notes',original:'Private text',revised:'Private note'}
  ]};
  const data={slidePairs:[pair(1,1,{formattingChanges:[change],notesChanges:[textDiff('A','B')]},
    {categoryCounts:{formatting:1,notes:1}})]};
  const rows=reportHelpers()(data,{category:'formatting'});
  assert.deepEqual(rows[0].changes,[
    {category:'formatting',kind:'values',label:'backgroundColor',before:'#FFFFFF',after:'#FFE066'}
  ]);
});
test('exact category limits included slides and categories; no unselected metadata is serialized',()=>{
  const rows=reportHelpers()(session,{category:'number',includeNotes:true});
  assert.deepEqual(pairs(rows),[[1,1]]);
  assert.deepEqual(rows[0].changes.map(c=>[c.category,c.before,c.after]),[['number','10','12']]);
  assert.doesNotMatch(JSON.stringify(rows),/Hidden|Original source|Raw PPTX|note|alpha|beta|example\.invalid|shape|Private/);
});
test('All includes change-only slides, structural labels and no notes by default',()=>{
  const rows=reportHelpers()(session,{category:'all'});
  assert.deepEqual(pairs(rows),[[1,1],[3,3],[5,null],[null,6],[6,5]]);
  assert.deepEqual(rows.map(row=>row.transition),['','','removed','added','moved']);
  assert.deepEqual(rows[0].changes.map(c=>c.category),['text','number','object']);
  assert.deepEqual(rows[0].changes[0].before,['alpha']);
  assert.deepEqual(rows[0].changes[0].after,['beta']);
  assert.doesNotMatch(JSON.stringify(rows),/notes|Unchanged glue|Hidden|example\.invalid|Original object/);
});
test('notes-only scope is empty until explicitly permitted, no full note or content copy',()=>{
  const collect=reportHelpers();
  assert.deepEqual(collect(session,{category:'notes'}),[]);
  assert.deepEqual(collect(session,{category:'notes',includeNotes:'yes'}),[]);
  const rows=collect(session,{category:'notes',includeNotes:true,changedOnly:true});
  assert.deepEqual(pairs(rows),[[1,1],[2,2]]);
  assert.deepEqual(rows[1].changes[0].after,['Hidden-only note B']);
  assert.doesNotMatch(JSON.stringify(rows),/Unchanged glue|Raw private notes|alpha|beta|example\.invalid/);
});
test('invalid filter fails closed and unchanged or otherwise hidden pairs never enter the report',()=>{
  const collect=reportHelpers();
  assert.deepEqual(collect(session,{category:'unknown',includeNotes:true}),[]);
  const model={slidePairs:[pair(1,1,{textChanges:[textDiff('Not visible A','Not visible B')]},{changed:false})]};
  assert.deepEqual(collect(model,{category:'text',changedOnly:true}),[]);
});
test('large unsplittable text and note changes are identified without outputting full original text',()=>{
  const original='stable private wording '.repeat(108)+'100',revised=original.replace(/100$/,'120');
  const coarse={original,revised,diff:{original:[{kind:'removed',text:original}],revised:[{kind:'added',text:revised}]}};
  const rows=reportHelpers()({slidePairs:[pair(1,1,{textChanges:[coarse],notesChanges:[coarse]})]},{category:'all',includeNotes:true});
  assert.deepEqual(rows[0].changes.map(c=>[c.category,c.kind]),[['text','summary'],['notes','summary']]);
  assert.doesNotMatch(JSON.stringify(rows),/stable private wording/);
});
