'use strict';
const stageName={raw:'原片',post:'后期',final:'成片'};
const deptName={...Object.fromEntries(Object.entries(labels).map(([key,item])=>[key,item[1]])),general:'整体节奏',delivery:'成片质量',edit:'后期整体',character:'角色与动作'};
let focusFinal='',focusRole='',filmFilter='all',savedCopy='';


let focusRawRole='',focusRawId='';
// Match both IDs. One role may have several takes and a take may have several cuts.
let takeReturn=null;
function linkedTakeTime(from,to){
 const film=currentExport();
 if(from==='library'&&to==='raw'){
  takeReturn=null;
  const video=$('finalVideo');
  if(!video||!film||film.role!==focusRawRole||film.clip!==focusRawId)return;
  const clip=db.roles.find(o=>o.id===film.role)?.clips.find(c=>c.id===film.clip);
  if(!clip?.file)return;
  takeReturn={id:film.id,time:video.currentTime};
  const fps=clip.meta.fps, [first,last]=film.settings?.sourceRangeFrames||[0,clip.meta.frames];
  // An appended end card has no corresponding footage. Stop at the last source frame.
  return Math.max(0,Math.min((last-1)/fps,first/fps+video.currentTime));
 }
 if(from==='raw'&&to==='library'&&film&&film.id===takeReturn?.id&&
    film.role===focusRawRole&&film.clip===focusRawId)return takeReturn.time;
}

function rawLocation(role,clip){
 const uri=new URL(location.href);
 if(role){uri.searchParams.delete('final');uri.searchParams.set('raw',role);uri.searchParams.set('clip',clip)}
 else{uri.searchParams.delete('raw');uri.searchParams.delete('clip')}
 if(uri.href!==location.href)history.replaceState(history.state,'',uri);
}
// Only show a role's motion plan alongside its own take.
function planForTake(o,c){
 const plan=o.motionPlan;
 if(!plan||!c)return null;
 const id=plan.clipId||plan.clip||o.clip;
 return (id?c.id===id:o.clips.length===1||c.prompt&&c.prompt===plan.prompt)?plan:null;
}
// Mount native controls after the first decoded frame. Some embedded players
// retain their initial loading overlay when controls precede the paused frame.
function bindPreviewControls(video){
 if(!video)return;
 const start=document.createElement('button');
 start.type='button';start.className='previewStart';
 start.innerHTML=icon('play')+'播放';
 video.after(start);
 const events=['loadeddata','canplay','seeked','play','error'];
 function ready(){
  if(!video.error&&video.paused&&(video.seeking||video.readyState<video.HAVE_CURRENT_DATA))return;
  for(const event of events)video.removeEventListener(event,ready);
  const focused=document.activeElement===start;
  start.remove();
  video.controls=true;
  if(focused)video.focus({preventScroll:true});
 }
 // On devices that defer preloading, playback must still be user-initiable.
 start.onclick=()=>video.play().catch(err=>{
  if(err.name!=='AbortError'&&video.isConnected)toast('视频暂时无法播放，请检查本地文件');
 });
 for(const event of events)video.addEventListener(event,ready);
 ready();
}
function rawLibrary(){
 const takes=db.roles.flatMap(o=>o.clips.map(c=>({o,c}))).sort((a,b)=>(b.c.at||0)-(a.c.at||0));
 if(!takes.length){
  $('library').innerHTML='<div class="empty">暂无原片。导入后会自动显示在这里。</div>';
  return;
 }
 const selected=takes.find(t=>t.o.id===focusRawRole&&t.c.id===focusRawId)||
  takes.find(t=>t.o.id===focusRawRole&&t.c.id===t.o.clip)||takes.find(t=>t.o.id===focusRawRole)||takes[0];
 const {o,c}=selected;
 focusRawRole=o.id;focusRawId=c.id;
 rawLocation(o.id,c.id);
 const prevListY=document.querySelector('#library .filmList')?.scrollTop||0;
 const prevSideY=document.querySelector('#library .sidebar')?.scrollTop||0;
 const list=takes.map((t,i)=>'<button class="item '+(t===selected?'on':'')+'" data-take="'+i+'"><img alt="" src="'+url(t.c.ref||t.o.ref||t.o.portrait)+'"><div class="portrait"><b>'+esc(t.o.name)+'</b><small>'+esc(t.c.label||'原片')+'</small><small>V'+(t.o.clips.indexOf(t.c)+1)+' · '+t.c.meta.duration.toFixed(2)+' s</small></div></button>').join('');
 const plan=planForTake(o,c);
 const prompt=c.prompt||plan?.prompt||(o.clip===c.id?o.prompt:'');
 $('library').innerHTML=
  '<aside class="sidebar libNav"><h2>原片 <small>'+String(takes.length).padStart(2,'0')+'</small></h2><div class="filmList">'+list+'</div></aside>'+
  '<article class="filmStage"><div class="viewer-bar"><span>'+esc(o.name)+'　/　原片 V'+(o.clips.indexOf(c)+1)+'</span><div class="row"><button id="copyRawFile" class="ghost sm">'+icon('copy')+'复制文件</button><a class="ghost sm" download href="'+url(c.file)+'?download">'+icon('download')+'下载原片</a></div></div>'+
  '<div class="filmView"><video id="finalVideo" aria-label="'+esc(o.name)+' 原片" playsinline preload="auto" src="'+url(c.file)+'"></video></div><div class="meta"><span>'+spec(c.meta)+'　'+c.meta.frames+' 帧</span><span>'+c.meta.duration.toFixed(2)+' s</span></div></article>'+
  '<aside class="tools filmInfo"><div class="row between"><h2>'+esc(o.name)+'</h2><span class="stageTag raw">'+(c.approved?'已选定':'待审核')+'</span></div>'+
  '<div class="rawMeta"><span class="small">'+esc([c.label,c.model].filter(Boolean).join(' · '))+'</span><div id="rawLinked"></div></div>'+
  (prompt||plan?.acting?'<div class="rawPrompt"><details class="pipeDetails"><summary><span>镜头提示词</span><em>展开</em></summary><div class="pipeBody">'+
   (plan?.acting?'<div><b>镜头动作</b><p class="promptRead">'+esc(plan.acting)+'</p></div>':'')+
   (prompt?'<p class="promptRead">'+esc(prompt)+'</p>':'')+'</div></details>'+
   (prompt?'<button type="button" class="plain" id="copyRawPrompt" title="只复制镜头提示词正文">'+icon('copy')+'复制原词</button>':'')+'</div>':'')+
  '<div class="rule"></div><div id="filmNotes"></div></aside>';
 bindPreviewControls($('finalVideo'));
 const fl=document.querySelector('#library .filmList');if(fl)fl.scrollTop=prevListY;
 const sb=document.querySelector('#library .sidebar');if(sb)sb.scrollTop=prevSideY;
 // Keep the selected take visible on both the vertical and mobile horizontal rail.
 const picked=fl?.querySelector('.item.on');
 if(picked){
  const box=fl.getBoundingClientRect(),row=picked.getBoundingClientRect();
  if(row.top<box.top||row.bottom>box.bottom)fl.scrollTop+=row.top-box.top-(box.height-row.height)/2;
  if(row.left<box.left||row.right>box.right)fl.scrollLeft+=row.left-box.left-(box.width-row.width)/2;
 }
 $('copyRawFile').onclick=()=>copyLocalFile('media',c.file);
 if($('copyRawPrompt'))$('copyRawPrompt').onclick=()=>copyText(prompt,'已复制镜头提示词原文');
 all('[data-take]').forEach(btn=>btn.onclick=()=>{
  const t=takes[+btn.dataset.take];if(t===selected)return;
  focusRawRole=t.o.id;focusRawId=t.c.id;rawLibrary();
 });
 refreshFilmNotes();
 if(typeof Production!=='undefined')Production.sourceLink(o,c);
}

function feedbackStage(n){return n.stage||(n.dept==='visual'?'raw':'post')}
function clipTag(o,id){
 if(!o)return '首帧';
 const ix=o.clips.findIndex(c=>c.id===id),c=o.clips[ix];
 return !c?'首帧':'V'+(ix+1)+(c.label?' · '+c.label:'')+' · '+Math.min(c.meta.w,c.meta.h)+'P';
}
function finalTag(e){
 const list=db.exports.filter(x=>x.role===e.role);
 return '成片 '+String(list.length-list.indexOf(e)).padStart(2,'0');
}
function noteBadge(){
 if(!db)return;
 const count=allTickets().filter(({o,n})=>ReviewHandoff.pending(o,n)).length;
 $('ncount').textContent=count;
}
function grouping(line){
 const tests={logo:/logo|角标|水印|品牌标|图标/i,bubble:/气泡|对话框|聊天|短信|回[信复]|消息/,tail:/片尾|尾卡|尾板|落版|尾帧|cta|下载按钮|chat now/i,copy:/字幕|旁白|黑底白字|文案|台词/,music:/音乐|音量|配乐|音效|bgm|声音/i,rain:/玻璃|下雨|雨滴|雨水|雨量/};
 for(const k in tests)if(tests[k].test(line))return k;
 if(/眼神|表情|眨眼|动作|发型|帅|长相|人物|脸部/.test(line))return 'visual';
 if(/导出|掉帧|卡顿|花屏|码率|模糊|画质/.test(line))return 'delivery';
 return 'general';
}
function currentExport(){return db.exports.find(x=>x.id===focusFinal)}
function openReview(title,content,cls=''){
 $('dialog').classList.remove('reviewModal','writeModal');
 if(cls)$('dialog').classList.add(cls);
 modal(title,content);
}

function notes(explicit){
 const e=explicit||currentExport();
 if(!e)return toast('请先选择一条成片');
 const o=db.roles.find(x=>x.id===e.role);
 const node=$('finalVideo');
 node?.pause();
 const time=+(node?.currentTime||0).toFixed(3);
 const version=finalTag(e)+' · '+clipTag(o,e.clip);
 openReview('提成片意见',
  '<div class="refLine"><div class="stageTag final">成片</div><div><b>'+esc(o.name)+'</b><p>'+esc(version)+'</p></div><span class="mono">'+fmt(time)+'</span></div>'+
  '<textarea id="comment" rows="5" maxlength="2400" aria-label="修改意见" placeholder="直接描述哪里不对，例如：第 4 秒眼神太僵、气泡盖住脸了、片尾出得太急。"></textarea>'+
  '<p class="tip">保存后可在右上角「意见汇总」一键复制给 Agent。</p>'+
  '<div class="buttons"><button class="ghost" id="reviewCancel">取消</button><button class="accent" id="submitReview">保存意见</button></div>',
  'writeModal');
 const draftKey='studio-draft-'+o.id+'-final-'+e.id;
 const txt=$('comment');
 txt.value=sessionStorage.getItem(draftKey)||'';
 txt.oninput=()=>sessionStorage.setItem(draftKey,txt.value);
 $('reviewCancel').onclick=()=>{sessionStorage.removeItem(draftKey);dlg.close()};
 $('submitReview').onclick=async()=>{
  const lines=txt.value.split(/\n+/).map(s=>s.trim()).filter(Boolean);
  if(!lines.length){txt.focus();return toast('请填写修改意见')}
  const added=lines.map(line=>({id:uuid(),stage:'final',shot:e.clip,output:e.id,file:e.file,version,dept:grouping(line),text:line,time,done:false,created:Date.now()}));
  $('submitReview').disabled=true;
  o.notes.push(...added);save();
  try{await flush()}catch{o.notes.splice(-added.length);$('submitReview').disabled=false;return}
  sessionStorage.removeItem(draftKey);noteBadge();refreshFilmNotes();dlg.close();
  toast('已保存 '+added.length+' 条意见');
 };
 txt.onkeydown=ev=>{if((ev.metaKey||ev.ctrlKey)&&ev.key==='Enter')$('submitReview').click()};
 txt.focus();
}

function allTickets(){return db.roles.flatMap(o=>o.notes.map((n,j)=>({o,n,j})))}
function formatBatch(who='all'){
 const result=['Studio · 待改意见','请先读取 AGENTS.md 与 workspace/data/studio.json。保留原素材与历史版本，涉及重新生视频请遵循当前任务授权。',StudioPrompts.get('batch')];
 for(const o of db.roles){
  if(who!=='all'&&o.id!==who)continue;
  const todo=o.notes.filter(n=>ReviewHandoff.pending(o,n));if(!todo.length)continue;
  result.push('','【'+o.name+' / '+o.id+' · '+o.kind+'】');
  for(const n of todo.sort((a,b)=>a.time-b.time)){
   const f=feedbackStage(n)==='raw'?'media/'+(n.file||o.clips.find(c=>c.id===n.shot)?.file||o.ref||o.portrait):n.file?'out/'+n.file:'media/'+o.ref;
   result.push('- '+fmt(n.time)+' · '+(n.version||clipTag(o,n.shot))+' · workspace/'+f+' · #'+n.id+'  '+n.text);
  }
  for(const id of new Set(todo.map(n=>n.output).filter(Boolean))){
   const ref=Endings.textFor(db.exports.find(x=>x.id===id));if(ref)result.push(ref);
  }
 }
 return result.join('\n');
}
function reviewCenter(who='all',done=false){
 ReviewHandoff.open(who,done?'resolved':'pending');
}

function focusQuickNote(){
 if(tab==='library'&&$('deskPlayer')&&!ReviewDesk.openNotes())return;
 const v=$('finalVideo');
 v?.pause();
 if($('quickTime')&&v)$('quickTime').textContent=fmt(Number($('quickInput')?.dataset.lockedTime??v.currentTime??0));
 const inp=$('quickInput')||$('roleQuickInput');
 if(inp){inp.focus();inp.scrollIntoView({block:'nearest'})}
}

function buildFilmRevisionPrompt(owner,e,items,raw,take,input){
 if(raw){
  const notes=items.filter(n=>ReviewHandoff.pending(owner,n));
  // A draft belongs to the time the author began typing. Copying never saves it.
  const draft=input?.value.trim();
  if(draft)notes.push({time:Number(input.dataset.lockedTime??0),text:draft});
  if(!notes.length)return '';
  const version=owner.clips.findIndex(c=>c.id===take.id)+1;
  return [
   '请修改 '+owner.name+' 的原片 V'+version+'（workspace/media/'+take.file+'）。',
   ...notes.sort((a,b)=>a.time-b.time).map(n=>fmt(n.time)+'　'+n.text),
   StudioPrompts.get('raw')
  ].join('\n');
 }
 const decLabel=e.decision==='keep'?'要这条（通过微调）':e.decision==='drop'?'不要这条（推倒重做/大改）':'待审';
 const fileStr='out/'+e.file;
 const meta=e.meta;
 const lines=[
  '【Studio 版本修改】',
  '项目 · '+owner.name+(owner.title?'（'+owner.title+'）':''),
  '文件：workspace/'+fileStr+' · '+meta.w+'×'+meta.h+' · '+meta.duration.toFixed(2)+'s · '+meta.fps+'fps',
  '审片判定：'+decLabel,
  '',
  '时间点意见'
 ];
 const endingRequest=Endings.textFor(e);
 if(items.length){
  items.sort((a,b)=>a.time-b.time).forEach((n,i)=>lines.push((i+1)+'. ['+fmt(n.time)+'] '+n.text));
 }else if(!endingRequest){
  lines.push('（当前未填时间点意见，请先确认要修改的内容。）');
 }
 if(endingRequest)lines.push('',endingRequest);
 lines.push(
  '',
  '交付要求',
  StudioPrompts.get('final'),
  endingRequest?'按指定样式重做片尾并交付可审阅的新版，保留旧版。':'在当前工作区保留旧版，交付新版和审核链接，说明改动。需重新生成镜头时先核对本次授权。'
 );
 return lines.join('\n');
}

function refreshFilmNotes(){
 if(!$('filmNotes'))return;
 const raw=tab==='raw',e=raw?null:currentExport();
 const owner=db.roles.find(o=>o.id===(raw?focusRawRole:e?.role));
 const shot=raw?focusRawId:e?.clip;
 const take=owner?.clips.find(c=>c.id===shot);
 if(!owner||!(raw?take:e))return;
 const items=owner.notes.filter(n=>!n.done&&(raw
  ?feedbackStage(n)==='raw'&&n.shot===shot&&!n.output&&(!n.file||n.file===take.file)
  :n.output===e.id)).sort((a,b)=>a.time-b.time);
 const v=$('finalVideo');
 $('filmNotes').innerHTML=ReviewDesk.noteView(items,v);
 if(!raw){ReviewDesk.markers(e,items);Endings.update?.()}
 all('[data-film-time]').forEach(b=>b.onclick=()=>{$('finalVideo').pause();$('finalVideo').currentTime=+b.dataset.filmTime});
 $('allFinal').onclick=()=>reviewCenter(owner.id);
 if(v&&!v.dataset.boundTime){
  v.dataset.boundTime='1';
  const sync=()=>{
   if(v!==$('finalVideo'))return;
   if($('quickTime'))$('quickTime').textContent=fmt(Number($('quickInput')?.dataset.lockedTime??v.currentTime??0));
  };
  for(const event of ['timeupdate','pause','seeking','seeked'])v.addEventListener(event,sync);
 }
 const qi=$('quickInput'),qs=$('quickSave');
 const draft=ReviewDesk.bindDraft(qi,v,raw?'raw-'+owner.id+'-'+shot:'final-'+e.id);
 const copy=$('copyFilmPrompt');
 copy.onclick=()=>ReviewHandoff.copyFilm(owner,e,items,raw,take,qi);
 if(raw){
  copy.setAttribute('aria-label','复制本版原片改稿');
  copy.onmouseenter=copy.onfocus=()=>{
   copy.title=buildFilmRevisionPrompt(owner,null,items,true,take,qi)||
    (items.length?'本版意见已交接，没有新的待发意见':'请先写下本版修改意见');
  };
 }
 qs.onclick=async()=>{
  const lines=qi.value.split(/\n+/).map(s=>s.trim()).filter(Boolean);
  if(!lines.length){qi.focus();return toast('请先输入意见')}
  const node=$('finalVideo');node?.pause();
  const time=+Number(qi.dataset.lockedTime??node?.currentTime??0).toFixed(3);
  const version=(raw?'原片':finalTag(e))+' · '+clipTag(owner,shot);
  const added=lines.map(line=>({id:uuid(),stage:raw?'raw':'final',shot,output:raw?null:e.id,file:raw?take.file:e.file,version,dept:raw?'visual':grouping(line),text:line,time,done:false,created:Date.now()}));
  qs.disabled=true;owner.notes.push(...added);save();
  try{await flush()}catch{owner.notes.splice(-added.length);qs.disabled=false;return}
  draft.clear();
  noteBadge();refreshFilmNotes();toast('已保存 '+added.length+' 条意见');
 };
 qi.onkeydown=ev=>{if((ev.metaKey||ev.ctrlKey)&&ev.key==='Enter')qs.click()};
 if(!raw)ReviewMoments.attach(e,owner,items,qi,qs);
}

function auditSources(o,e){
 const clip=o.clips.find(c=>c.id===(e?e.clip:o.clip));
 const prompt=clip?.prompt||planForTake(o,clip)?.prompt||(!e||clip?.id===o.clip?o.prompt:'');
 const still=clip?.ref||o.ref||o.portrait;
 const settings=(e?e.settings:o.post)||{};
 const layers=Object.keys(labels).filter(k=>k!=='visual'&&settings[k]).map(k=>labels[k][1]);
 return {clip,prompt,still,settings,layers};
}
function auditPost(s,fps){
 const rows=[];
 function row(label,text){
  if(text)rows.push(`<div><small>${esc(label)}</small><p>${esc(text)}</p></div>`);
 }
 // When one line is registered in both subtitle and chat tracks, show its two roles once.
 const cues=[];
 function addCue(q,text,label){
  if(!text)return;
  const at=Number.isFinite(q.at)?q.at:(fps&&Number.isFinite(q.frame)?q.frame/fps:null);
  const previous=at==null?null:cues.find(c=>c.at!=null&&Math.abs(c.at-at)<0.001&&c.text===text);
  if(previous){
   if(!previous.labels.includes(label))previous.labels.push(label);
  }else cues.push({at,text,labels:[label]});
 }
 if(s.copy){
  if(Array.isArray(s.copyPages)&&s.copyPages.length)s.copyPages.forEach(q=>addCue(q,q.lines,'字幕'));
  else row('字幕',s.lines);
 }
 if(s.bubble&&Array.isArray(s.messages))s.messages.forEach(q=>addCue(q,q.text,q.sender||'气泡'));
 cues.sort((a,b)=>(a.at??Infinity)-(b.at??Infinity));
 for(const c of cues)row(c.labels.join(' / ')+(c.at==null?'':' · '+fmt(c.at)),c.text);
 if(Array.isArray(s.choices))row('选项',s.choices.map(v=>typeof v==='string'?v:v?.text||v?.label).filter(Boolean).join(' / '));
 if(s.music)row('配乐',s.track);
 if(s.tail){
  const duration=s.endSec>0?s.endSec:(s.endRange?.[1]-s.endRange?.[0]);
  row('片尾',[duration>0?Number(duration).toFixed(2)+' s':'',s.cta].filter(Boolean).join(' · '));
 }
 return rows.join('');
}
function renderAuditReference(box,e){
 const {selected,options}=ReviewRefMatch.resolve(db,e);
 if(!selected){
  box.innerHTML='<div class="auditLine"><span>参考片</span><b>未绑定</b></div>';
  return;
 }
 const label=options.find(x=>x.file===selected)?.label||selected;
 box.innerHTML=`<button type="button" class="auditLink" title="${esc(label)}"><span>参考片</span><b>${esc(label)}</b>${icon('film')}</button>`;
 box.querySelector('button').onclick=()=>ReviewPair.showReference(selected);
}
function processAuditHtml(o,e){
 const {clip,prompt,still,settings,layers}=auditSources(o,e);
 const frameLabel=clip?.ref?'本镜首帧':'角色图';
 const layerText=esc(layers.join(' · '))||'未启用';
 if(!e){
  const preview=(file,title)=>file?`<button class="plain" data-preview-media="${esc(file)}" data-preview-title="${title} · ${esc(o.name)}">看${title}</button>`:'';
  return `<details class="pipeDetails"><summary><span>制作详情</span><em>展开</em></summary><div class="pipeBody">
   <div class="row pipeThumb">${still?`<img src="${url(still)}" alt="${frameLabel}">`:''}${preview(settings.referenceFile||o.refAd,'参考片')}${preview(clip?.file,'原片')}</div>
   <p class="small">${clip?esc(clip.model||clip.file):'待生成'}${clip?.meta?' · '+spec(clip.meta):''}</p>
   ${prompt?`<p class="promptRead">${esc(prompt)}</p>`:''}
   <div class="auditPost"><b>${layerText}</b>${auditPost(settings,clip?.meta?.fps)}</div></div></details>`;
 }
 return `<div class="auditRows">
  <div data-film-reference></div>
  <button type="button" class="auditLink auditLayers" data-audit-view="post"><span>后期图层</span><b>${layerText}</b>${icon('right')}</button>
  ${still||prompt?`<div class="auditActions">
   ${still?`<button type="button" data-audit-view="still">${frameLabel}</button>`:''}
   ${prompt?'<button type="button" data-audit-view="prompt">镜头提示词</button>':''}</div>`:''}
 </div>`;
}
function bindAuditPreviews(){
 const box=document.querySelector('#reviewInspector [data-film-reference]');
 const e=currentExport();
 if(box&&e){
  renderAuditReference(box,e);
  const o=db.roles.find(r=>r.id===e.role);
  const {clip,prompt,still,settings,layers}=auditSources(o,e);
  all('#reviewInspector [data-audit-view]').forEach(b=>b.onclick=()=>{
   $('finalVideo')?.pause();
   const view=b.dataset.auditView;
   if(view==='still')openReview(b.textContent,`<img class="auditVideo" alt="${esc(b.textContent)}" src="${url(still)}"><p class="small">${esc(still)}</p>`,'writeModal');
   if(view==='prompt'){
    const info=[clip?.model,clip?.meta&&spec(clip.meta),clip?.meta?.duration&&clip.meta.duration.toFixed(2)+' s'].filter(Boolean);
    openReview('镜头提示词',`<div class="auditPost"><small>${esc(info.join(' · '))}</small>
     <p>${esc(clip?.file)}</p><small>${clip?.prompt?'本镜提示词':'角色计划 · 未单独登记本镜提示词'}</small><p>${esc(prompt)}</p></div>`,'writeModal');
   }
   if(view==='post')openReview('后期图层',`<div class="auditPost"><b>${esc(layers.join(' · '))||'未启用叠加图层'}</b>
    ${auditPost(settings,e.meta.fps)}<div><small>成片文件</small><p>${esc(e.file)}</p></div></div>`,'writeModal');
  });
 }
 all('[data-preview-media]').forEach(b=>b.onclick=()=>{
  const view=document.querySelector('#library .filmView');
  const bar=document.querySelector('#library .viewer-bar');
  if(tab==='library'&&$('deskPlayer')){ReviewDesk.preview(b.dataset.previewMedia,b.dataset.previewTitle);return}
  if(!view||!bar)return;
  $('finalVideo')?.pause();
  bar.innerHTML='<span>'+esc(b.dataset.previewTitle)+'</span><div class="row"><button class="ghost sm" id="copyPreviewFile">'+icon('copy')+'复制文件</button><a class="accent sm" download href="'+url(b.dataset.previewMedia)+'?download">'+icon('download')+'导出视频</a><button class="ghost sm" id="backToMain">返回</button></div>';
  view.classList.remove('emptyStage');
  view.innerHTML='<video playsinline controls autoplay preload="auto" id="finalVideo" src="'+url(b.dataset.previewMedia)+'"></video>';
  $('copyPreviewFile').onclick=()=>copyLocalFile('media',b.dataset.previewMedia);
  $('backToMain').onclick=()=>library();
 });
}

function povSiblings(e){
 const p=e.settings?.povTest;
 if(!p?.group||!['A','B','C'].includes(p.variant))return [];
 return db.exports.filter(v=>v.batch===e.batch&&v.role===e.role&&v.settings?.povTest?.group===p.group);
}
function povChooser(e,versions){
 if(!versions.length)return '';
 const buttons=['A 原句','B 换句','C 角色卡'].map(label=>{
  const variant=label[0],target=versions.find(v=>v.settings.povTest.variant===variant);
  const active=e.settings.povTest.variant===variant;
  return '<button type="button" aria-pressed="'+active+'" data-pov-choice="'+variant+'"'+(target?'':' disabled')+'>'+label+'</button>';
 }).join('');
 return '<section class="povChooser" aria-label="同组版本对比"><div class="pills">'+buttons+'</div>'+
  '<div class="row between"><span>A/B 看末句 · B/C 看片尾</span><button class="plain" id="povReplay">'+icon('play')+'查看分歧点</button></div></section>';
}
function bindPovChooser(e,versions){
 if(!versions.length)return;
 $('povReplay').onclick=()=>{
  if(!$('finalVideo').getAttribute('src').startsWith('/out/'))library();
  const player=$('finalVideo');player.currentTime=Math.max(0,Math.min(e.meta.duration-.25,Number(e.settings?.povTest?.start)||0));
  player.play().catch(()=>{});
 };
 all('[data-pov-choice]').forEach(btn=>btn.onclick=()=>{
  const next=versions.find(v=>v.settings.povTest.variant===btn.dataset.povChoice);
  if(!next)return;
  const prev=$('finalVideo'),onFilm=prev.getAttribute('src').startsWith('/out/');
  if(next.id===e.id&&onFilm)return;
  const time=onFilm?prev.currentTime:0,playing=onFilm&&!prev.paused&&!prev.ended;
  prev.pause();
  if(!document.querySelector('#library [data-review-id="'+CSS.escape(next.id)+'"]'))ReviewDesk.resetFilter();
  focusFinal=next.id;library();
  const player=$('finalVideo');
  player.muted=prev.muted;player.volume=prev.volume;player.playbackRate=prev.playbackRate;
  player.currentTime=Math.min(time,next.meta.duration);
  if(playing)player.play().catch(()=>{});
  document.querySelector('#library [data-pov-choice][aria-pressed="true"]')?.focus({preventScroll:true});
 });
}

function library(){
 const arr=db.exports||[];
 if(!arr.length){
  const cur=db.roles.find(x=>x.id===focusRole)||db.roles[0];
  focusRole=cur?cur.id:'';
  const roleCards=db.roles.map(o=>'<button data-role-pick="'+esc(o.id)+'" class="item '+(cur&&cur.id===o.id?'on':'')+'"><img alt="" src="'+url(o.ref||o.portrait)+'"><div class="portrait"><b>'+esc(o.name)+'</b><small>'+esc(o.title)+'</small><div class="classify"><span>'+esc(o.kind)+'</span><span>'+(o.clips.length?'待出片':'待生成')+'</span></div></div></button>').join('');
  const curNotes=cur?cur.notes.filter(n=>ReviewHandoff.pending(cur,n)):[];
  $('library').innerHTML=
   '<aside class="sidebar"><h2>成片审片 <small>00</small></h2><div class="filmList">'+roleCards+'</div></aside>'+
   '<article class="filmStage"><div class="viewer-bar"><span>'+(cur?esc(cur.name)+'　/　'+esc(cur.title):'暂无项目')+'</span><button class="ghost sm" id="gotoRefs">查看参考 ›</button></div>'+
   '<div class="filmView emptyStage">'+(cur?'<div class="posterWrap"><img src="'+url(cur.ref||cur.portrait)+'" alt="'+esc(cur.name)+'"><span class="posterBadge">等待首版成片</span></div>':'<p class="empty">暂无待审成片</p>')+'</div>'+
   '<div class="meta"><span>成片审阅</span><span>成片导出后将直接在此播放</span></div></article>'+
   '<aside class="tools filmInfo"><div class="row between"><h2>项目意见</h2>'+(cur?'<span class="tag">'+esc(cur.kind)+'</span>':'')+'</div>'+
   (cur?'<h3 class="filmTitle">'+esc(cur.name)+'</h3><div class="quickNote"><textarea id="roleQuickInput" rows="3" placeholder="填写意见…"></textarea><button class="accent sm full" id="roleQuickSave">保存意见</button></div>'+
    (curNotes.length?curNotes.map(n=>'<div class="note"><p>'+esc(n.text)+'</p></div>').join(''):'<p class="tip">暂无意见</p>')+
    processAuditHtml(cur,null):'<p class="tip">暂无项目</p>')+'</aside>';
  $('gotoRefs').onclick=()=>switchTab('refs');
  all('[data-role-pick]').forEach(b=>b.onclick=()=>{focusRole=b.dataset.rolePick;library()});
  if(cur&&$('roleQuickSave')){
   const qi=$('roleQuickInput'),qs=$('roleQuickSave');
   qs.onclick=async()=>{
    const lines=qi.value.split(/\n+/).map(s=>s.trim()).filter(Boolean);
    if(!lines.length){qi.focus();return toast('请先输入意见')}
    const added=lines.map(line=>({id:uuid(),stage:'raw',shot:null,output:null,file:'',version:'首帧',dept:grouping(line),text:line,time:0,done:false,created:Date.now()}));
    qs.disabled=true;cur.notes.push(...added);save();
    try{await flush()}catch{cur.notes.splice(-added.length);qs.disabled=false;return}
    noteBadge();library();toast('已保存 '+added.length+' 条意见');
   };
   qi.onkeydown=ev=>{if((ev.metaKey||ev.ctrlKey)&&ev.key==='Enter')qs.click()};
  }
  bindAuditPreviews();
  return;
 }

 ReviewDesk.render();
}

function bindReview(){
 $('notes').onclick=()=>reviewCenter();
 dlg.addEventListener('close',()=>dlg.classList.remove('reviewModal','writeModal'));
 document.addEventListener('keydown',e=>{
  if(document.querySelector('dialog[open]')||['TEXTAREA','INPUT','SELECT'].includes(e.target.tagName)||e.isComposing)return;
  if((tab==='library'||tab==='raw')&&e.key.toLowerCase()==='m'&&!e.metaKey&&!e.ctrlKey){e.preventDefault();focusQuickNote()}
 });
}
