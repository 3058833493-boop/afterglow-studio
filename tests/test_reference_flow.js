// Optional Node test. Exercise the shipped browser scripts without a browser or BB.
'use strict';
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'..'),read=name=>fs.readFileSync(path.join(root,name),'utf8');
const templates=read('public/PROMPTS.md');
const scope=vm.createContext({
 db:JSON.parse(read('examples/data/studio.json')), esc:String,icons:{},labels:{},icon:k=>k,assert,URL,fmt:String,ReviewHandoff:{pending:(_,n)=>!n.sent},
 location:{origin:'http://127.0.0.1:18474'},fetch:async()=>({ok:true,text:async()=>templates})
});
const scripts=['prompt-templates','ref-match','ref-images','production-model','ref-example','ref-bb','refs','review'];
for(const name of scripts){
 const file='public/'+name+'.js';
 assert(read('public/index.html').includes('src="/'+file+'"'),file);
 vm.runInContext(read(file),scope,{filename:file});
}
async function verify(){
 await vm.runInContext('StudioPrompts.load()',scope);
 vm.runInContext(`
 const fresh={id:'test',video:'local.mp4',match:{}};
 assert.equal(refStage(fresh).mode,'reference');
 assert.equal(refPromptFor(fresh),'');
 assert(refPromptFor(fresh,'reference').includes('workspace/media/local.mp4'));
 fresh.match.selectedCharacter='Ellis';
 assert.equal(refStage(fresh).mode,'script');
 assert(refPromptFor(fresh,'script').includes('Ellis'));
 assert.equal(RefBB.production(fresh),null);
 const refs=ReviewRefMatch.entries(db);
 assert.equal(refs.length,10);
 for(const r of refs){
   const shown=refPromptFor(r);
   assert.equal(shown,r.match.remakePrompt);
   const handoff=RefBB.production(r).text;
   assert(handoff.includes(shown)&&handoff.includes(r.id)&&handoff.includes('workspace/media/'+r.video));
   assert(handoff.includes('首帧和尾帧')&&handoff.includes('分窗口')&&handoff.includes('等答复后再分窗'));
   assert(!handoff.includes('<BB_PROMPT>'));
   assert.equal(RefBB.model({...r,match:{...r.match,selectedCharacter:'Changed'}}),null);
 }
 const sample=refs.find(r=>r.id==='v2-11-ellis'), m=RefBB.model(sample);
 assert(m.example);assert.equal(m.shots.length,2);
 for(const [i,s] of m.shots.entries()){
  const prompt=RefBB.windowPrompt(sample,s,i);
  assert(prompt.includes(s.en)&&prompt.includes('/'+s.id+'/')&&!prompt.includes(m.shots[1-i].en));
  assert(prompt.includes('首帧和尾帧')&&prompt.includes('明确确认'));
  const raw=RefBB.packet(sample,[s]);
  assert(raw.includes('先不剪辑')&&raw.includes(s.en)&&!raw.includes(sample.match.remakePrompt));
 }
 const take={...m.shots[0],en:'A single motion.',needsEnglish:true};
 sample.match.bbDraft={key:m.key,shots:[take]};
 assert(RefBB.production(sample).problem);
 take.needsEnglish=false;
 const text=RefBB.production(sample).text;
 assert(text.includes(take.en)&&!text.includes(m.shots[1].en));
 const actor={name:'Ellis',clips:[{id:'other'},{id:'this',file:'take.mp4'}]};
 const copyTake=(notes,draft)=>buildFilmRevisionPrompt(actor,null,notes,true,actor.clips[1],draft);
 assert.equal(copyTake([{time:0,text:'sent',sent:true}]),'');
 const unsaved={value:'keep timing',dataset:{lockedTime:'1.5'}};
 const pending=[{time:3,text:'new note'},{time:0,text:'old note',sent:true}];
 const revision=copyTake(pending,unsaved);
 assert(revision.includes('Ellis')&&revision.includes('V2')&&revision.includes('workspace/media/take.mp4'));
 assert(revision.includes('1.5　keep timing')&&revision.indexOf('keep timing')<revision.indexOf('new note'));
 assert(!revision.includes('old note')&&revision.includes('等我确认')&&pending.length===2);
 for(const k of ['produce','approve','batch','raw','final']){
  assert(StudioPrompts.get(k).includes('首帧和尾帧'));
 }
 `,scope);
 console.log('Browser handoff tests passed for 10 briefs, edits, window isolation and frame review.');
}
verify().catch(error=>{console.error(error);process.exitCode=1});
