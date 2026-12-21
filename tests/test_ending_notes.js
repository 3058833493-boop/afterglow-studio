// Local, in-memory test of the real ending picker, note formatter and receipt logic.
'use strict';
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'..');
const read=file=>fs.readFileSync(path.join(root,'public',file),'utf8');
const listener={addEventListener(){}};
const control=()=>({setAttribute(key,value){this[key]=value}});
const tiles=[0,1].map(pos=>{
 const buttons={'.tailPeek':control(),'.tailPrompt':control()};
 return {dataset:{pos},classList:{toggle(){}},querySelector:s=>buttons[s]};
});
const action=control(),status={parentElement:{}};
const host={isConnected:true,querySelectorAll:()=>tiles,querySelector:s=>s==='.tailAction'?action:status};
const nodes={endingLink:host,finalVideo:{},ncount:{}};
const actor={id:'role',kind:'test',name:'Owner',clips:[{id:'shot',file:'raw.mp4',meta:{w:1080,h:1920}}],notes:[]};
const film=id=>({id,role:actor.id,clip:'shot',file:id+'.mp4',name:id,settings:{endRange:[7,10]},meta:{w:1080,h:1920,duration:10,fps:24}});
const [a,b,c]=['one','two','three'].map(film);
const clips=[b,c].map(f=>({id:f.id,name:'Style '+f.id,poster:'image.jpg',duration:3,file:f.file,spec:'Motion '+f.id}));
const db={exports:[a,b,c],roles:[actor],localEndings:clips};
const endingIndex=Object.fromEntries(clips.map(c=>[c.file,{style:c.name,start:7,desc:c.spec,poster:c.poster}]));
let seq=0,copied='',ledger={},fail=false,online=true;
const scope=vm.createContext({
 db,endingIndex,window:listener,document:listener,dlg:{open:false},labels:{},icons:{},TextEncoder,
 setInterval(){},$:id=>nodes[id],icon:String,url:String,esc:String,fmt:String,uuid:()=>String(++seq),
 toast(){},save(){},flush:async()=>{if(fail)throw Error('not saved')},
 ReviewFolders:{filmName:e=>e.name},copyText:t=>{copied=t},
 fetch:async url=>url.endsWith('PROMPTS.md')?{ok:true,text:async()=>read('PROMPTS.md')}:
   {ok:online,json:async()=>ledger}
});
for(const script of ['prompt-templates.js','review.js','review-handoff.js','endings.js']){
 vm.runInContext(read(script),scope,{filename:script});
}
const {E,H,batch,init}=vm.runInContext('({E:Endings,H:ReviewHandoff,batch:formatBatch,init:async()=>{focusFinal="one";await StudioPrompts.load();Endings.build()}})',scope);
const pick=i=>tiles[i].querySelector('.tailPrompt').onclick();
async function test(){
 await init();E.filmLink(a);
 assert.equal(action.hidden,true);
 online=false;assert.equal(await pick(0),false);online=true;
 fail=true;assert.equal(await pick(0),false);fail=false;assert.equal(actor.notes.length,0);
 await Promise.all([pick(0),pick(0)]);
 assert.equal(actor.notes.length,1);
 const n=actor.notes[0],before=H.token(actor,n);
 assert.equal(n.file,a.file);assert.equal(n.output,a.id);assert.equal(n.shot,a.clip);
 assert.equal(n.time,7);assert.equal(n.endingRequest.stop,10);
 assert.equal(n.endingRequest.sample,b.file);
 assert.equal(nodes.ncount.textContent,1);
 assert.equal(tiles[0].querySelector('.tailPrompt').textContent,'已选用');
 assert.equal(action.textContent,'撤销选用');
 const r=n.endingRequest;
 const prefix=r.local?'workspace/':'';
 assert.equal(r.inPoint,r.local?0:7);assert.equal(r.outPoint,r.local?3:10);
 for(const t of [prefix+'out/one.mp4',prefix+'media/raw.mp4',prefix+(r.local?'media/':'out/')+'two.mp4','Motion two']){
   assert(E.textFor(a).includes(t));assert(batch().includes(t));
 }
 assert.equal(E.textFor(b),'');assert.equal(E.textFor(a,[]),'');
 n.text+=' · keep last line';
 fail=true;await pick(1);fail=false;assert.equal(n.endingRequest,r);
 assert(await pick(1));assert.equal(actor.notes.length,1);
 assert.equal(n.endingRequest.sample,c.file);assert.notEqual(H.token(actor,n),before);
 assert(n.text.includes('keep last line'));assert(!batch().includes('Motion two'));
 const other={id:'other',stage:'final',shot:b.clip,output:b.id,file:b.file,time:4,text:'Unrelated'};
 actor.notes.push(other);
 await H.copyFilm(actor,a,actor.notes,false);
 const receipt=H.token(actor,n);
 assert(copied.includes('Motion three')&&copied.includes(receipt)&&!copied.includes('Unrelated'));
 ledger={[receipt]:true};await H.sync();copied='';
 assert(!batch().includes('Motion three'));assert(!await E.remove(n));
 await H.copyFilm(actor,a,[n],false);assert.equal(copied,'');
 assert(!await pick(1));assert.equal(actor.notes.length,2);
 assert(await pick(0));assert.equal(actor.notes.length,3);
 assert(H.pending(actor,actor.notes[2]));assert.equal(H.state(actor,n),'sent');
 assert(!H.canReopen(actor,n));
 assert(await action.onclick());assert.equal(actor.notes.length,2);assert.equal(E.textFor(a),'');
 assert(H.canReopen(actor,n));
 assert(await pick(0));assert(await E.remove(actor.notes[2]));assert.equal(actor.notes.length,2);
 actor.endingPicks={one:[b.id]};
 assert.equal(E.textFor(a),'');
 assert(!batch().includes('Motion two'));
 E.leave();
 console.log('Ending notes passed: scoped copy, replacement, receipts, undo and rollback.');
}
test().catch(err=>{console.error(err);process.exitCode=1});
