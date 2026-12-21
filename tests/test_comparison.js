// Run with node tests/test_comparison.js. Uses only fixtures and shipped browser scripts.
'use strict';
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),assert=require('node:assert/strict');
const read=name=>fs.readFileSync(path.join(__dirname,'..',name),'utf8');
const matcher=vm.runInNewContext(read('public/ref-match.js')+'\nReviewRefMatch');
const fixture={
  references:[
    {id:'main',video:'ad.mp4',adId:'101',scriptVariants:[{id:'variant',video:'ad.mp4'}],
     sourceHistory:[{id:'archived',video:'archived-ad.mp4'}]},
    {id:'other',video:'other.mp4',productionTasks:[{id:'job',filmIds:['linked']}]},
    {id:'raw-ad',video:'take.mp4'}
  ],
  roles:[{id:'actor',refAd:'other.mp4',clips:[{id:'shot',file:'take.mp4',referenceId:'other'}]}],
  exports:[{id:'previous',file:'old.mp4',role:'actor',clip:'shot'}]
};
const film={id:'film',role:'actor',clip:'shot',file:'cut.mp4'};
function check(settings,expected,refId='',extra={},db=fixture){
  const result=matcher.resolve(db,{...film,...extra,settings});
  assert.equal(result.selected,expected);
  assert.equal(result.refId,refId);
  assert.deepEqual(Array.from(result.options,v=>v.file),expected?[expected]:[]);
}
check({},'');
check({referenceFile:'uncatalogued.mp4'},'uncatalogued.mp4');
check({referenceId:'variant',referenceFile:'ad.mp4'},'ad.mp4','variant');
check({referenceId:'archived'},'archived-ad.mp4','archived');
check({originalReferenceId:'archived',referenceId:'main'},'archived-ad.mp4','archived');
check({referenceAdId:'101'},'ad.mp4','main');
check({referenceId:'missing'},'');
check({referenceId:'raw-ad'},'');
check({referenceFile:'take.mp4'},'');
check({referenceFile:'old.mp4'},'');
check({referenceFile:'cut.mp4'},'');
check({referenceFile:'../elsewhere.mp4'},'');
check({referenceId:'main',referenceFile:'other.mp4'},'');
check({referenceId:'main'},'','',{referenceId:'other'});
check({taskId:'job'},'other.mp4','other');
check({},'other.mp4','other',{id:'linked'});
const manual={...fixture,roles:[{...fixture.roles[0],referenceByExport:{film:'archived-ad.mp4'}}]};
check({},'archived-ad.mp4','archived',{},manual);
const example=JSON.parse(read('examples/data/studio.json'));
for(const e of example.exports)check(e.settings,e.settings.referenceFile,e.settings.referenceId,e,example);

// No library lookup, source picker or network request when a cut is unbound.
const keyHandlers={},toolbar={parentElement:{},setAttribute(){},addEventListener(){}};
const media={classList:{add(){},remove(){}},append(){}};
const frame={parentElement:media,querySelector:()=>({hidden:true})};
const stage={isConnected:true,parentElement:{dataset:{},classList:{contains:()=>false}},querySelector:()=>toolbar};
const loads=[];
const document={
  querySelector:()=>null,
  addEventListener:(type,fn)=>{keyHandlers[type]=fn},
  createElement(tag){
    assert.notEqual(tag,'select');
    const element={setAttribute(){},querySelector:()=>({}),append(){},remove(){},removeAttribute(){},pause(){},load(){}};
    if(tag==='video')loads.push(element);
    return element;
  }
};
const scope={db:fixture,document,window:{addEventListener(){},dispatchEvent(){}},performance:{now:()=>0},
  Event,AbortController,setTimeout,clearTimeout,tab:'library',icon:()=>'',ReviewRefMatch:matcher,ReviewFolders:{filmName:()=>''}};
const pair=vm.runInNewContext(read('public/review-pair.js')+'\nReviewPair',scope);
const install=e=>pair.install(e,stage,{closest:()=>frame},()=>{},()=>{},()=>{});
const c={key:'c',target:{matches:()=>false},preventDefault(){},stopPropagation(){}};
install(film);
assert.equal(toolbar.disabled,true);
assert.equal(toolbar.title,'未绑定参考片');
keyHandlers.keydown(c);
assert.equal(pair.showReference('other.mp4'),false);
assert.equal(loads.length,0);
const dispose=install({...film,referenceId:'archived'});
assert.equal(toolbar.disabled,false);
assert.equal(pair.showReference('other.mp4'),false);
keyHandlers.keydown(c);
keyHandlers.keyup(c);
assert.equal(loads.length,1);
assert.equal(loads[0].src,'/media/archived-ad.mp4');
assert.equal(loads[0].muted,true);
dispose();
console.log('Comparison checks passed for bound ads, variants, missing links, keyboard and examples.');
