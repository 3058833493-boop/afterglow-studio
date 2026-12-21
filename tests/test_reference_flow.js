// Optional Node test. Exercise the shipped browser scripts without a browser or BB.
'use strict';
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'..'),read=name=>fs.readFileSync(path.join(root,name),'utf8');
const templates=read('public/PROMPTS.md');
const scope=vm.createContext({
 db:JSON.parse(read('examples/data/studio.json')), esc:String,url:f=>'/media/'+f,icons:{},labels:{},icon:k=>k,assert,URL,window:{},fmt:String,ReviewHandoff:{pending:(_,n)=>!n.sent},
 location:{origin:'http://127.0.0.1:18474',href:'http://127.0.0.1:18474/'},fetch:async()=>({ok:true,text:async()=>templates})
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
 const reader=ref=>refProductionDetail(ref,{films:[],clips:[]});
 function checkPrimary(ref,label){
  const html=reader(ref);
  assert.equal(html.split('id="refPrimary"').length,2);
  assert(html.includes(label));
  assert(!html.includes('data-ref-command')&&!html.includes('refCommands'));
  assert(html.includes('id="refWrite"')&&html.includes('完整指令预览'));
  return html;
 }
 const fresh={id:'test',video:'local.mp4',match:{}};
 assert.equal(refStage(fresh).mode,'castScript');
 assert.equal(refPromptFor(fresh),'');
 const emptyHTML=checkPrimary(fresh,'复制发给 Agent 选角写脚本');
 assert(emptyHTML.includes('我已有人选')&&!emptyHTML.includes('复制纯脚本'));
 const full=refPromptFor(fresh,'castScript');
 assert(full.startsWith(StudioPrompts.get('castScript'))&&full.includes('workspace/media/local.mp4'));
 assert(!full.includes('人选 / Cast'));
 assert.equal(refPromptFor(fresh,'script'),'');
 fresh.match.selectedCharacter='Ellis';
 fresh.notes='Pause before the glance.';
 assert.equal(refStage(fresh).mode,'script');
 assert.equal(refPromptFor(fresh,'castScript'),'');
 const script=refPromptFor(fresh,'script');
 assert(script.startsWith(StudioPrompts.get('script'))&&script.includes('Ellis')&&script.includes(fresh.notes));
 const selectedHTML=checkPrimary(fresh,'复制发给 Agent 写脚本');
 assert(selectedHTML.includes('更换')&&!selectedHTML.includes('复制纯脚本'));
 assert.equal(RefBB.production(fresh),null);
 const refs=ReviewRefMatch.entries(db);
 assert.equal(refs.length,10);
 for(const r of refs){
   const html=checkPrimary(r,'定稿 · 复制发给 Agent 开拍');
   assert(html.includes('复制纯脚本')&&html.includes('<details id="bbPanel">'));
   assert(html.indexOf('id="refBriefBody"')<html.indexOf('id="bbPanel"'));
   assert.equal(refPromptFor(r,'script'),'');
   assert.equal(refPromptFor(r,'castScript'),'');
   const shown=refPromptFor(r);
   assert.equal(shown,r.match.remakePrompt);
   const handoff=RefBB.production(r).text;
   assert(handoff.includes(shown)&&handoff.includes(r.id)&&handoff.includes('workspace/media/'+r.video));
   assert(handoff.includes('首帧和尾帧')&&handoff.includes('分窗口')&&handoff.includes('等答复后再分窗'));
   assert(!handoff.includes('<BB_PROMPT>'));
   const recast={...r,match:{...r.match,selectedCharacter:'Changed'}};
   assert.equal(RefBB.model(recast),null);
   assert(checkPrimary(recast,'复制发给 Agent 写脚本').includes('查看旧稿'));
 }
 // A shot can reach frame review before any script or English prompt exists.
 const pair={key:'round-A',shotId:'A',version:'V3',name:'Opening',firstFrame:'/media/start.png',lastFrame:'/media/end.png'};
 const historyPair={...pair,key:'old-A',version:'V2',historical:true};
 const partial={...pair,key:'round-B',shotId:'B',lastFrame:'',partial:true};
 const tasks=[historyPair,partial,pair];
 const fixture={id:'no-prompt',title:'Review test',video:'review.mp4',match:{}};
 window.FrameReview={pairs:ref=>ref===fixture?tasks:[]};
 assert(!reader(fresh).includes('id="frameReview"'));
 const frameMarkup=reader(fixture);
 assert(frameMarkup.includes('id="frameReview" open')&&frameMarkup.includes('data-frame-key="round-A"'));
 assert(!frameMarkup.includes('id="bbPanel"'));
 assert.equal(RefFrames.find(tasks,'A'),undefined); // ambiguous across versions
 assert.equal(RefFrames.find(tasks,'B'),partial);
 assert.equal(RefFrames.find(tasks,'old-A'),historyPair);
 const renderPair=p=>RefFrames.content(tasks,p);
 assert(renderPair(pair).includes('确认本镜首尾帧')&&renderPair(pair).includes('保存到意见汇总'));
 assert(renderPair(partial).includes('尾帧待回填'));
 assert(renderPair(historyPair).includes('历史帧仅供参考'));
 for(const p of [partial,historyPair,{...pair,pending:true},{...pair,approved:true}]){
   assert(!renderPair(p).includes('确认本镜首尾帧'));
   assert(renderPair(p).includes('提意见'));
 }
 assert(renderPair({...pair,approved:true}).includes('撤回确认'));
 location.href=location.origin+'/?ref=no-prompt&frame=old-A';
 assert(reader(fixture).includes('data-frame-key="old-A"'));
 location.href=location.origin+'/';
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
