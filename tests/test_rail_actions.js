// Exercise actual sidebar rendering and event routing without an installed workspace.
'use strict';
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),assert=require('node:assert/strict');
const first={id:'playing',file:'a.mp4',name:'Scene A',decision:'keep'};
const other={id:'hovered',file:'b.mp4',name:'Scene B',decision:''};
const db={roles:[],exports:[first,other],reviewFolders:{titles:{hovered:'New title'}}};
const nodes={},listeners={},docListeners={},listListeners={};
let menu;
const control=()=>({setAttribute(k,v){this[k]=v},focus(){}});
const itemPair=[control(),control()];
const document={addEventListener(k,fn){docListeners[k]=fn},body:{append(el){menu=el}},
 createElement:()=>({...control(),style:{},offsetWidth:180,offsetHeight:90,
  querySelectorAll:()=>itemPair,contains:n=>itemPair.includes(n),remove(){menu=null}})};
const $=id=>nodes[id]??={setAttribute(){},focus(){}};
nodes.takeList={scrollTop:0,addEventListener(k,fn){listListeners[k]=fn}};
const scope={db,icons:{},icon:String,esc:String,$,all:()=>[],tab:'library',dlg:{open:false},AbortController,
 document,window:{addEventListener:(k,fn,options)=>{
  if(k==='blur')assert(!options?.capture,'Focusing a menu item must not dismiss the menu');
  listeners[k]=fn;
 }},innerWidth:800,innerHeight:600};
const script=fs.readFileSync(path.join(__dirname,'../public/review-folders.js'),'utf8');
const folders=vm.runInNewContext(script+'\nReviewFolders',scope);
function card(film){
 const html=folders.choice(film),buttons={};
 for(const [tag,kind] of html.matchAll(/<button\b[^>]*data-decision="(keep|drop)"[^>]*>/g)){
  const cls=kind==='keep'?'takeKeep':'takeDrop';
  assert(tag.includes(cls));
  assert(tag.includes('aria-pressed="'+(film.decision===kind)+'"'));
  const tip=film.decision===kind?'恢复待审':kind==='keep'?'保留':'弃用';
  assert(tag.includes('aria-label="'+tip+' · New title"'));
  buttons['.'+cls]={dataset:{decision:kind}};
 }
 if(html.includes('class="takeMore"'))buttons['.takeMore']=control();
 const row={querySelector:s=>buttons[s]||null,classList:{add(){},remove(){}}};
 const main={...control(),parentElement:row,dataset:{reviewId:film.id},isConnected:true,
  getBoundingClientRect:()=>({left:10,top:100,width:220,bottom:160})};
 const picks=[],plays=[];
 folders.bindCard(main,film,()=>plays.push(film),(target,kind)=>picks.push([target,kind]));
 return {html,buttons,row,main,picks,plays};
}
for(const state of ['','keep','drop']){
 other.decision=state;
 const {html,buttons,row,main,picks,plays}=card(other);
 assert.equal((html.match(/data-decision=/g)||[]).length,2);
 assert.doesNotMatch(html,/takeRename|takeMove/);
 assert.equal(typeof row.oncontextmenu,'function');
 assert.equal(typeof main.onpointerdown,'function');
 main.onpointerdown({button:2,isPrimary:true,pointerType:'mouse'});
 main.onpointerdown({button:0,ctrlKey:true,isPrimary:true,pointerType:'mouse'});
 assert(!listeners.pointermove,'Opening the menu must not start a drag');
 let prevented=false;
 row.oncontextmenu({clientX:795,clientY:598,preventDefault(){prevented=true}});
 assert(prevented);
 assert.equal(menu.role,'menu');
 assert.match(menu['aria-label'],/New title/);
 assert.match(menu.innerHTML,/重命名成片.*移动到文件夹/);
 assert(parseInt(menu.style.left)+menu.offsetWidth<=scope.innerWidth);
 assert(parseInt(menu.style.top)+menu.offsetHeight<=scope.innerHeight);
 scope.innerWidth=420;scope.innerHeight=360;
 listeners.resize();
 assert(menu,'Resizing the host must keep the menu open');
 assert(parseInt(menu.style.left)+menu.offsetWidth<=scope.innerWidth);
 assert(parseInt(menu.style.top)+menu.offsetHeight<=scope.innerHeight);
 scope.innerWidth=800;scope.innerHeight=600;
 listeners.resize();
 listListeners.scroll();
 docListeners.pointerdown({target:itemPair[0]});
 assert(menu,'Clicking a menu item or an unchanged scroll offset must not dismiss it early');
 listeners.keydown({key:'Escape',target:itemPair[0],stopPropagation(){},preventDefault(){}});
 assert.equal(menu,null);
 assert.equal(main['aria-expanded'],'false');
 row.oncontextmenu({clientX:15,clientY:100,preventDefault(){}});
 docListeners.pointerdown({target:document.body});
 assert.equal(menu,null);
 row.oncontextmenu({clientX:15,clientY:100,preventDefault(){}});
 nodes.takeList.scrollTop+=30;
 listListeners.scroll();
 assert.equal(menu,null);
 for(const selector of ['.takeKeep','.takeDrop']){
  const target=buttons[selector];
  target.onclick({currentTarget:target,target,preventDefault(){},stopPropagation(){}});
 }
 assert.deepEqual(picks,[[other,'keep'],[other,'drop']]);
 assert.equal(first.decision,'keep');
 assert.equal(plays.length,0,'Reviewing a different row must not switch playback');
 main.onclick();
 assert.deepEqual(plays,[other]);
}
folders.render(db.exports,db.exports,()=>{});
$('multiStart').onclick();
const batch=card(first);
assert.match(batch.html,/markSelected/);
assert.doesNotMatch(batch.html,/data-decision|takeMore/);
assert.equal(batch.row.oncontextmenu,undefined);
folders.clearSelection();
assert.match(folders.choice(first),/data-decision="keep"/);
console.log('Sidebar review passed: quick actions, playback isolation, secondary click and multiselect.');

// Expose the private decision handler only in this VM. Keep the real list filtering,
// row rendering and selection logic, replacing just the full player rebuild.
async function testDecisions(){
 const films=['A','B','C'].map(id=>({id,name:id,file:id+'.mp4',meta:{duration:8},decision:''}));
 const [a,b,c]=films,pending=[],played=[],ui={};
 const state={
  icons:{},esc:String,icon:String,fmt:String,url:String,URL,URLSearchParams,location:{href:'http://localhost/'},
  document:{addEventListener(){}},matchMedia:()=>({addEventListener(){}}),
  $:id=>ui[id]??={...control(),dataset:{},classList:{toggle(){}},addEventListener(){}},all:()=>[],
  db:{exports:films,roles:[]},focusFinal:b.id,filmFilter:'all',tab:'library',
  currentExport:()=>films.find(f=>f.id===state.focusFinal),Endings:{build(){}},
  ReviewFolders:{...folders,render(){},subset:pool=>pool},rebuild:()=>played.push(state.focusFinal),
  toast(){},save(){},flush:()=>new Promise((resolve,reject)=>pending.push({resolve,reject}))
 };
 const source=fs.readFileSync(path.join(__dirname,'../public/desk.js'),'utf8');
 const desk=vm.runInNewContext(source.replace('return {render,leave,',
  'render=rebuild; return {decide,fillList,render,leave,')+'\nReviewDesk',state);
 desk.fillList();
 const keep=desk.decide(a,'keep');
 pending.shift().resolve();await keep;
 assert.equal(a.decision,'keep');
 assert.equal(state.focusFinal,b.id);
 assert.deepEqual(played,[],'Reviewing another film must not rebuild the player');

 // A finishes first. Its list refresh can already hide B before B finishes saving.
 const unkeep=desk.decide(a,'keep'),drop=desk.decide(b,'drop');
 pending.shift().resolve();await unkeep;
 pending.shift().resolve();await drop;
 assert.equal(a.decision,'');
 assert.equal(b.decision,'drop');
 assert.doesNotMatch(ui.takeList.innerHTML,/data-review-id="B"/);
 assert.deepEqual(played,[c.id],'The next visible film must replace the discarded current film exactly once');

 const failed=desk.decide(c,'drop');
 pending.shift().reject(new Error('offline'));await failed;
 assert.equal(c.decision,'');
 assert.equal(ui.decideDrop['aria-pressed'],'false');
 assert.match(ui.takeList.innerHTML,/data-review-id="C"/);
 assert.deepEqual(played,[c.id],'A failed save must restore the row without switching films');
 console.log('Review decisions passed: playback isolation, overlapping saves and rollback.');
}
testDecisions().catch(error=>{console.error(error);process.exitCode=1});
