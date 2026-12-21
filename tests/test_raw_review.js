// Exercise the shipped raw-footage controls and receipt ledger in memory, without a server or video files.
'use strict';
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),assert=require('node:assert/strict');
const read=file=>fs.readFileSync(path.resolve(__dirname,'../public',file),'utf8');
const clip=(id,at)=>({id,at,file:id+'.mp4',label:id,meta:{w:1080,h:1920,duration:8,fps:24,frames:192}});
const first={...clip('first',1),approved:true},take={...clip('second',3),referenceId:'ad'};
const actor={id:'one',name:'Actor One',characterId:'site-543',clip:first.id,clips:[first,take],notes:[]};
const local={id:'two',name:'Local Two',clip:'local',clips:[clip('local',2)],notes:[]};
const db={roles:[actor,local],exports:[],references:[{id:'ad',video:'source.mp4'}]};
const nodes={},box=()=>({top:0,left:0,bottom:10,right:10,width:10,height:10});
function element(id){
 const el={id,value:'',isConnected:true,focus(){},pause(){},getBoundingClientRect:box,
  querySelector:()=>({focus(){},getBoundingClientRect:box}),classList:{add(){},remove(){}}};
 Object.defineProperty(el,'innerHTML',{
  get(){return el.html},
  set(html){el.html=html;for(const [,child] of html.matchAll(/ id="([^"]+)"/g))element(child)}
 });
 return nodes[id]=el;
}
for(const id of ['library','dialog','ncount'])element(id);
let online=true,fail=false,confirmed=true,seq=0,copied='',ledger={};
const scope=vm.createContext({
 db,TextEncoder,window:{addEventListener(){}},setInterval(){},labels:{},icons:{},Endings:{},
 $:id=>nodes[id],icon:String,url:String,esc:String,fmt:String,spec:String,uuid:()=>String(++seq),
 dlg:{open:false,close(){this.open=false;delete nodes.rawReason}},
 modal(_,html){nodes.dialog.innerHTML=html;scope.dlg.open=true},
 toast(){},confirm:()=>confirmed,copyText:t=>{copied=t},
 save(){},flush:async()=>{if(fail)throw Error('save failed')},
 fetch:async url=>url.endsWith('PROMPTS.md')?{ok:true,text:async()=>read('PROMPTS.md')}:{ok:online,json:async()=>ledger}
});
for(const name of ['prompt-templates','review-handoff','review','raw-library','ref-match']){
 const file=name+'.js';
 assert(read('index.html').includes('src="/public/'+file+'"'),file);
 vm.runInContext(read(file),scope,{filename:file});
}
// Stub only the browser-specific player, location bar, and note editor.
scope.bindPreviewControls=scope.rawLocation=scope.refreshFilmNotes=()=>{};
const {H,batch,start}=vm.runInContext(`({H:ReviewHandoff,batch:formatBatch,start:async()=>{
 await StudioPrompts.load();focusRawRole='one';focusRawId='first';rawLibrary();
}})`,scope);
const event=dataset=>({target:{closest:()=>({dataset})}});
const search=value=>{nodes.rawQuery.value=value;nodes.rawQuery.oninput()};
const filter=value=>{nodes.rawRole.value=value;nodes.rawRole.onchange()};
const decide=rawDecision=>nodes.rawActions.onclick(event({rawDecision}));
async function request(){
 nodes.finalVideo.currentTime=2.375;
 decide('retake');nodes.rawReason.value='Keep both hands steady';
 await Promise.all([nodes.rawSubmit.onclick(),nodes.rawSubmit.onclick()]);
}
async function test(){
 await start();
 assert.equal(nodes.rawTotal.textContent,3);
 assert.match(nodes.rawPlayer.innerHTML,/first\.mp4/); // A linked take wins over the latest.
 assert.match(nodes.rawActions.innerHTML,/撤销可用/);
 assert.doesNotMatch(nodes.rawActions.innerHTML,/查看参考/);
 filter('local');assert.match(nodes.rawPlayer.innerHTML,/local\.mp4/);
 filter('online');assert.equal(nodes.rawTotal.textContent,'2 / 3');
 filter('id:one');search('site-543 SECOND.mp4');
 assert.equal(nodes.rawTotal.textContent,'1 / 3');
 assert.match(nodes.rawActions.innerHTML,/\?ref=ad/);
 const video=nodes.finalVideo;
 search('Actor One');assert.equal(nodes.finalVideo,video);
 nodes.rawStates.onclick(event({state:'retake'}));
 assert.match(nodes.rawList.innerHTML,/清空筛选/);nodes.rawClear.onclick();
 assert.equal(nodes.rawRole.value,'');assert.equal(nodes.rawQuery.value,'');
 const manual={stage:'raw',time:1,id:'manual',shot:take.id,file:take.file,text:'Existing note'};
 actor.notes.push(manual);
 fail=true;await request();assert.equal(actor.notes.length,1);assert.equal(take.rawReview,undefined);
 fail=false;await nodes.rawSubmit.onclick();
 assert.equal(actor.notes.length,2);assert.equal(nodes.ncount.textContent,2);
 const note=actor.notes[1];
 assert.equal(note.shot,take.id);assert.equal(note.time,2.375);assert.equal(note.file,take.file);
 assert.equal(take.rawReview,'retake');assert.equal(take.approved,false);
 assert.match(batch(),/media\/second\.mp4/);assert.match(batch(),/Keep both hands steady/);
 nodes.rawStates.onclick(event({state:'retake'}));
 assert.equal(nodes.rawTotal.textContent,'1 / 3');
 nodes.rawStates.onclick(event({state:''}));
 online=false;await decide('pending');assert.equal(take.rawReview,'retake');
 online=true;fail=true;await decide('usable');assert.equal(actor.notes[1],note);
 assert.equal(take.rawReview,'retake');
 fail=false;await decide('usable');assert.deepEqual(actor.notes,[manual]);
 assert.equal(take.approved,true);assert.equal(actor.clip,first.id);assert.equal(first.approved,true);
 await decide('pending');assert.equal(take.approved,false);assert.equal(take.rawReview,'pending');
 await request();
 const signed=actor.notes[1],receipt=H.token(actor,signed);
 await H.copyFilm(actor,null,[signed],true,take);
 assert(copied.includes(receipt));ledger={[receipt]:true};
 confirmed=false;await decide('pending');assert.equal(take.rawReview,'retake');
 confirmed=true;await decide('pending');assert.equal(take.rawReview,'pending');
 assert.equal(actor.notes[1],signed);assert.equal(H.state(actor,signed),'sent');
 assert.doesNotMatch(batch(),/Keep both hands steady/);
 await request();assert.equal(actor.notes.length,3);actor.notes[2].done=true;
 await decide('usable');assert.equal(actor.notes.length,3);assert.equal(nodes.ncount.textContent,1);
 assert.equal(local.notes.length,0);
 console.log('Raw review passed: role filters, linked takes, retakes, receipts, undo and rollback.');
}
test().catch(err=>{console.error(err);process.exitCode=1});
