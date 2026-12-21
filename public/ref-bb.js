'use strict';
// A frame review belongs to a particular take, even before it has a BB prompt.
const RefFrames=(()=>{
 const drafts=new Map();
 function pairs(cur){
  if(!cur||typeof window==='undefined'||!window.FrameReview)return [];
  return window.FrameReview.pairs(cur).filter(p=>p.firstFrame||p.lastFrame);
 }
 function find(list,id){
  if(!id)return;
  const matches=list.filter(p=>p.shotId===id);
  return list.find(p=>p.key===id)||(matches.length===1?matches[0]:undefined);
 }
 const incomplete=p=>p.partial||!p.firstFrame||!p.lastFrame;
 const reviewable=p=>!p.historical&&!p.approved&&!p.pending&&!incomplete(p);
 const status=p=>p.historical?(p.pending?'历史帧 · 已提意见':'历史帧'):p.pending?'待修改':incomplete(p)?'待补帧':p.approved?'本轮已确认':'待确认';
 const version=p=>/^\d+$/.test(p.version)?'V'+p.version:p.version;
 const label=p=>[p.shotId,version(p)].filter(Boolean).join(' · ');
 function choose(list,id){
  return find(list,id)||list.find(reviewable)||list.find(p=>!p.historical&&!p.approved)||list.find(p=>!p.historical)||list[0];
 }
 function markup(cur){
  const list=pairs(cur);
  if(!list.length)return '';
  const id=new URL(location.href).searchParams.get('frame'),p=choose(list,id);
  const open=!!find(list,id)||list.some(t=>!t.historical&&!t.approved);
  return '<details id="frameReview"'+(open?' open':'')+'><summary>首尾帧审核 <span class="frTitle"></span><span class="frState" role="status"></span></summary>'+
   '<div class="frBody" data-frame-key="'+esc(p.key)+'"></div></details>';
 }
 function content(list,p){
  const item=(src,title)=>src?'<a href="'+esc(src)+'" target="_blank" rel="noopener" title="查看'+title+'大图"><img src="'+esc(src)+'" alt="'+esc(label(p))+' '+title+'"><span>'+title+' ↗</span></a>':
   '<span class="frMissing">'+title+'待回填</span>';
  const tabs=list.length<2?'':'<div class="frTabs" role="group" aria-label="选择审核镜头">'+list.map((t,i)=>
   '<button type="button" data-select-frame="'+i+'" aria-pressed="'+(p===t)+'" title="'+esc([t.taskId,t.name,status(t)].filter(Boolean).join(' · '))+'">'+
   esc(label(t))+'<small>'+status(t)+'</small></button>').join('')+'</div>';
  const action=p.historical?'<span>历史帧仅供参考</span>':p.pending?'<span>已提意见，等待新一轮首尾帧</span>':incomplete(p)?'<span>两张图齐全后可确认</span>':
   p.approved?'<button type="button" data-frame-action="revoke">撤回确认</button>':
   '<button type="button" data-frame-action="confirm" disabled>确认本镜首尾帧</button>';
  return tabs+
   '<div class="frShot" title="'+esc(p.taskId)+'">'+esc(p.name||p.shotId)+'</div>'+
   '<div class="bbPair" aria-label="首尾帧预览">'+item(p.firstFrame,'首帧')+item(p.lastFrame,'尾帧')+'</div>'+
   '<div class="frError" role="alert" hidden></div>'+
   '<div class="frActions"><button type="button" data-frame-action="edit" aria-expanded="false" aria-controls="frameNote">'+
   icon('refEdit')+'提意见</button>'+action+'</div>'+
   '<form id="frameNote" hidden><textarea rows="2" aria-label="本镜首尾帧修改意见" placeholder="说明要改首帧、尾帧，或两张图之间的动作…" required></textarea>'+
   '<div class="frActions"><button type="button" data-frame-action="cancel">取消</button>'+
   '<button type="submit" disabled>保存到意见汇总</button></div></form>';
 }
 function bind(cur,onChange){
  const panel=$('frameReview');
  if(!panel)return;
  const body=panel.querySelector('.frBody'),state=panel.querySelector('.frState');
  const current=()=>body.dataset.frameKey;
  let busy=false;
  function locationFor(key){
   const loc=new URL(location.href);
   if(key){loc.searchParams.set('frame',key);loc.searchParams.delete('bb')}
   else loc.searchParams.delete('frame');
   if(loc.href!==location.href)history.replaceState(history.state,'',loc);
  }
  function draw(key){
   const list=pairs(cur),p=choose(list,key);
   if(!p){panel.hidden=true;locationFor('');return}
   body.dataset.frameKey=p.key;body.dataset.task=p.taskId;body.dataset.shot=p.shotId;
   panel.querySelector('.frTitle').textContent=label(p);
   state.textContent=status(p);
   state.classList.toggle('isApproved',!!p.approved&&!p.pending&&!p.historical);
   body.innerHTML=content(list,p);
   const q=selector=>body.querySelector(selector),button=name=>q('[data-frame-action="'+name+'"]');
   const form=q('form'),input=q('textarea'),submit=q('[type=submit]'),edit=button('edit'),confirm=button('confirm');
   const storageKey=JSON.stringify([cur.id,p.key]),warning=q('.frError');
   const pictures=[...body.querySelectorAll('img')];
   const loaded=img=>img.complete&&img.naturalWidth>0;
   function update(){
    const failed=pictures.some(img=>img.complete&&!img.naturalWidth);
    warning.hidden=!failed;
    warning.textContent=failed?'图片未能加载，请核对文件后刷新。':'';
    if(confirm)confirm.disabled=busy||!form.hidden||pictures.length!==2||!pictures.every(loaded);
    submit.disabled=busy||!input.value.trim();
   }
   pictures.forEach(img=>{img.onload=img.onerror=update});
   function editing(show){
    form.hidden=!show;
    edit.setAttribute('aria-expanded',String(show));
    if(show){
     input.value=drafts.get(storageKey)||'';
     input.focus();
    }
    update();
   }
   edit.onclick=()=>editing(form.hidden);
   button('cancel').onclick=()=>{drafts.delete(storageKey);input.value='';editing(false);edit.focus()};
   input.oninput=()=>{drafts.set(storageKey,input.value);update()};
   input.onkeydown=e=>{
    if(e.isComposing)return;
    if((e.ctrlKey||e.metaKey)&&e.key==='Enter'){e.preventDefault();if(!submit.disabled)form.requestSubmit()}
    if(e.key==='Escape'){e.preventDefault();editing(false);edit.focus()}
   };
   async function saveAction(action){
    if(busy||!body.isConnected||current()!==p.key)return;
    if(action==='confirm'&&(!confirm||confirm.disabled)||action==='request'&&!input.value.trim())return;
    busy=true;
    body.setAttribute('aria-busy','true');
    body.querySelectorAll('button,textarea').forEach(b=>b.disabled=true);
    let ok=false;
    try{
     const api=window.FrameReview;
     ok=action==='request'?await api.request(cur,p.key,input.value.trim()):await api[action](cur,p.key);
     if(ok&&action==='request')drafts.delete(storageKey);
    }catch{toast('无法保存首尾帧审核，请检查工作台连接')}
    finally{
     busy=false;
     if(body.isConnected){
      body.removeAttribute('aria-busy');
      draw(p.key);
      if(ok)onChange();
     }
    }
   }
   form.onsubmit=e=>{e.preventDefault();saveAction('request')};
   if(confirm)confirm.onclick=()=>saveAction('confirm');
   if(button('revoke'))button('revoke').onclick=()=>saveAction('revoke');
   body.querySelectorAll('[data-select-frame]').forEach(el=>el.onclick=()=>{
    if(busy)return;
    const key=list[Number(el.dataset.selectFrame)].key;
    if(key!==current()){draw(key);locationFor(key)}
   });
   if(drafts.get(storageKey)){form.hidden=false;input.value=drafts.get(storageKey);edit.setAttribute('aria-expanded','true')}
   update();
  }
  draw(current());
  panel.ontoggle=()=>{if(panel.isConnected&&!panel.open)locationFor('')};
  function show(key){
   if(busy||!panel.isConnected)return;
   if(key!==current())draw(key);
   panel.open=true;
   locationFor(current());
   const info=$('refInfo');
   info.scrollTop+=panel.getBoundingClientRect().top-info.getBoundingClientRect().top;
  }
  const loc=new URL(location.href);
  if(loc.searchParams.has('frame'))show(current());
  show.refresh=()=>{
   const next=pairs(cur).find(p=>p.taskId===body.dataset.task&&p.shotId===body.dataset.shot);
   if(!busy&&next&&next.key!==current()){
    draw(next.key);
    if(new URL(location.href).searchParams.has('frame'))locationFor(next.key);
   }
  };
  return show;
 }
 return {markup,bind,pairs,find,content,choose};
})();

// The production request is built only from the English takes visible in this panel.
// A reference video, a creative brief and an individual camera take are separate assets.
const RefBB=(()=>{
 const noPath=/(?:file:\/\/|\/(?:Users|home|Volumes|private|tmp)\/|[A-Za-z]:[\\/]|(?:^|\s)(?:workspace\/)?media\/|https?:\/\/)/i;
 const two=i=>String(i+1).padStart(2,'0');
 const clean=s=>String(s??'').trim();
 function sourceKey(body){
  // A lightweight revision marker for the local, prewritten drafts.
  let n=2166136261;
  for(const c of body)n=Math.imul(n^c.codePointAt(0),16777619);
  return (n>>>0).toString(16);
 }
 function model(cur){
  const {mode,body,version,cast,task}=refStage(cur);
  if(mode!=='approve')return null;
  const stamp=sourceKey(body),key=JSON.stringify([cur.id,cast,version,stamp,task?.id||'',task?.updatedAt||0]);
  const seed=typeof RefBBSeed!=='undefined'&&Object.hasOwn(RefBBSeed,cur.id)?RefBBSeed[cur.id]:null;
  const legacy=!task&&version===1&&seed?.stamp===stamp&&seed.cast===cast;
  const video=task?(task.slots||[]).filter(s=>s.kind==='video'):null;
  const fromTask=video?.filter(s=>clean(s.prompt)||clean(s.promptZh)).map(s=>({
   id:s.id,name:s.name,seconds:s.seconds,model:s.model,firstFrame:s.firstFrame,lastFrame:s.lastFrame,en:s.prompt,zh:s.promptZh,needsEnglish:!!s.needsEnglish
  }));
  const base=(fromTask||(legacy?seed.shots:[])).map((s,i)=>({
   id:s.id||'S'+two(i),name:clean(s.name)||'人物镜头',seconds:s.seconds||'',firstFrame:clean(s.firstFrame),
   lastFrame:clean(s.lastFrame),model:clean(s.model),en:clean(s.en),zh:clean(s.zh),needsEnglish:!!s.needsEnglish
  }));
  const saved=cur.match.bbDraft;
  const edits=saved?.key===key&&Array.isArray(saved.shots)?saved.shots:[];
  const merge=(row,edit)=>{
   const slot=video?.find(t=>t.id===row.id);
   return {...row,...edit,firstFrame:slot?.firstFrame||row.firstFrame||'',lastFrame:slot?.lastFrame||row.lastFrame||''};
  };
  const shots=base.map(s=>merge(s,edits.find(t=>t.id===s.id)));
  for(const edit of edits)if(!shots.some(s=>s.id===edit.id)&&(!video||video.some(t=>t.id===edit.id)))shots.push(merge(edit));
  return {key,shots,base,cast,version,task,example:!!legacy&&!!base.length,reuse:!shots.length&&(legacy||!!video?.length&&video.every(s=>!s.prompt&&db.roles.some(r=>r.clips?.some(c=>c.file===s.file))))};
 }
 function reason(s){
  if(!s||!clean(s.en))return '请先补齐英文画面词';
  if(s.needsEnglish)return '中文已修改，请同步英文或核对原文';
  if(/[\r\n]/.test(clean(s.en)))return '请将每镜英文合为一段';
  if(noPath.test(s.en)||/<\/?BB_PROMPT>/i.test(s.en)||/[\u3400-\u9fff]/.test(s.en)||!/[a-z]/i.test(s.en))return 'BB 只接收英文画面词，路径和中文请移出正文';
  return '';
 }
 // A full production handoff always includes the approved brief. BB is optional.
 // Display-only examples are never inferred to be approved generation requests.
 function production(cur){
  const m=model(cur);
  if(!m)return null;
  const edited=cur.match.bbDraft,own=edited?.key===m.key;
  const shots=m.task?m.shots:own?m.shots.filter(s=>edited.shots.some(t=>t.id===s.id)):[];
  const missing=shots.find(s=>reason(s));
  if(missing)return {problem:missing.id+' · '+reason(missing)};
  const {body}=refStage(cur);
  const media=cur.video?'workspace/media/'+cur.video:cur.url?.split(/[?#]/)[0];
  const images=typeof RefImages==='undefined'?'':RefImages.handoff(cur.id,m.cast);
  const page=new URL('/',location.origin);
  page.searchParams.set('ref',cur.id);
  const meta=[cur.id,'V'+m.version,sourceKey(body),m.cast,m.task?.id,m.task?.updatedAt].filter(Boolean).join(' · ');
  const mode=shots.length?'已保存的原片词，仅在对应镜头确需补拍时使用 / Saved takes for missing shots only':
   m.reuse?'按稿优先复用原片或录屏 / Reuse footage or screen recordings first':
   '按需补写缺镜的 BB 原片词 / Derive prompts only for missing shots';
  const text=[StudioPrompts.get('produce'),'参考 / Reference  '+meta,page.href,media,images,'翻拍定稿 / Approved brief\n'+body,
    clean(cur.notes)?'参考意见 / Review notes\n'+clean(cur.notes):'',mode,...shots.map(shotText)].filter(Boolean).join('\n\n');
  return {text};
 }
 function shotText(s){
  const label=[s.id,s.name,s.seconds?s.seconds+'s':'',s.model,s.firstFrame?'首帧 workspace/media/'+s.firstFrame:'首帧待生成',s.lastFrame?'尾帧 workspace/media/'+s.lastFrame:'尾帧待生成'].filter(Boolean).join(' · ');
  return label+'\n<BB_PROMPT>\n'+clean(s.en)+'\n</BB_PROMPT>';
 }
 async function verifiedCopy(cur,makeText,notice){
  const before=makeText();
  if(!before)return;
  const saved=()=>$('saved').dataset.state;
  if(saved()==='error')return toast('保存失败，请先核对本机版本');
  const panel=$('refInfo');
  try{
   if(saved()!=='saved')await flush();
   // Long-running production can update other shots while the reader is open.
   const res=await fetch('/api/state',{cache:'no-store'});
   if(!res.ok)throw Error();
   const latest=ReviewRefMatch.entries(await res.json()).find(r=>r.id===cur.id);
   const signature=r=>JSON.stringify([r.id,r.video,r.match,r.notes,r.productionTasks]);
   if(!latest||signature(cur)!==signature(latest))return toast('稿件已变化，请刷新后核对再复制');
   if(!panel.isConnected||saved()!=='saved'||before!==makeText())return toast('内容已变化，请重新复制');
   await copyText(before,notice);
  }catch{return toast('未能核对本机稿件，请检查工作台连接')}
 }
 function packet(cur,checked){
  const m=model(cur);
  if(!m||!checked.length||checked.some(s=>reason(s)||!m.shots.some(t=>t.id===s.id&&t.en===s.en&&!reason(t))))return '';
  const images=typeof RefImages==='undefined'?'':RefImages.handoff(cur.id,m.cast);
  const meta=[cur.id,'V'+m.version,m.cast,m.task?.id,m.task?.updatedAt].filter(Boolean).join(' · ');
  const lines=checked.map(shotText);
  return [StudioPrompts.get('approve'),meta+' · 共 '+checked.length+' 镜',images,...lines].filter(Boolean).join('\n\n');
 }
 // No credential or authorization crosses windows. A copy never starts a job.
 function windowPrompt(cur,s,index){
  const m=model(cur);
  if(!m||reason(s)||!m.shots.some(t=>t.id===s.id&&t.en===s.en&&!reason(t)))return '';
  const project=[cur.id,'V'+m.version,m.cast,m.task?.id,m.task?.updatedAt].filter(Boolean).join(' · ');
  const media=cur.video?'workspace/media/'+cur.video:'';
  const images=typeof RefImages==='undefined'?'':RefImages.handoff(cur.id,m.cast);
  const safe=str=>String(str).replace(/[^a-z0-9_-]/gi,'_');
  return ['窗口 '+two(index)+' · '+project,StudioPrompts.get('parallel'),media,images,
   '输出 / Output  JOB/windows/'+safe(cur.id)+'/'+safe(s.id)+'/V'+m.version+'/take-<本轮编号>/',
   '镜头 / Take\n'+shotText(s)].filter(Boolean).join('\n\n');
 }
 function framePair(shot){
  const ok=x=>ProductionModel.pathOK(x)&&/\.(png|jpe?g|webp)$/i.test(x);
  if(!ok(shot.firstFrame)&&!ok(shot.lastFrame))return '';
  const frame=(label,name)=>ok(name)?'<a href="'+url(name)+'" target="_blank" rel="noopener"><img alt="'+label+'" src="'+url(name)+'"><span>'+label+' ↗</span></a>':'<span>'+label+'待回填</span>';
  return '<div class="bbPair" aria-label="首尾帧预览">'+frame('首帧',shot.firstFrame)+frame('尾帧',shot.lastFrame)+'</div>';
 }
 function windowList(shots){
  if(shots.length<2)return '';
  return '<details id="bbWindows"><summary>多窗口提示词 · '+shots.length+'</summary>'+
   '<p>同意分窗后，每窗只领一镜。先确认首尾帧，再生成视频。</p>'+
   shots.map((s,i)=>'<div><button type="button" data-copy-window="'+i+'">'+icon('copy')+'复制窗口 '+two(i)+'</button>'+
    '<details><summary>'+esc(s.name)+'</summary><p data-window-body="'+i+'"></p></details></div>').join('')+'</details>';
 }
 function panel(cur){
  const count=model(cur).shots.length;
  return '<details id="bbPanel"><summary id="bbTab">BB 原片词 <small>'+(count?count+' 镜':'可选')+'</small></summary>'+
   '<section id="bbContent" aria-label="BB 人物原片提示词" hidden></section>'+
   '<div id="bbProblem" hidden role="status"></div>'+
   '<div class="refActionRow" id="bbFoot"><button class="plain" type="button" id="bbBack">返回脚本</button>'+
   '<div id="bbSend"><select aria-label="生成范围" id="bbScope" hidden></select><button type="button" id="bbAgent"></button></div></div></details>';
 }
 function bind(cur,reviewText,showFrame){
  const box=$('bbContent');
  if(!box)return;
  const m=model(cur),{shots,base}=m;
  const fold=$('bbPanel'),info=$('refInfo'),agent=$('bbAgent'),scope=$('bbScope');
  let index=0,open=false;
  const current=()=>shots[index];
  const chosen=()=>scope.value==='all'?shots:[current()];
  const head=s=>[s.name,s.seconds?s.seconds+'s':'',s.model].filter(Boolean).join(' · ');
  function setURL(){
   const loc=new URL(location.href);
   if(open){loc.searchParams.set('bb',String(index+1));loc.searchParams.delete('frame')}else loc.searchParams.delete('bb');
   if(loc.href!==location.href)history.replaceState(history.state,'',loc);
  }
  function reveal(){
   info.scrollTop+=fold.getBoundingClientRect().top-info.getBoundingClientRect().top;
  }
  function toggle(next){
   if(!fold.isConnected)return;
   if(next&&!$('refCastForm').hidden){
    fold.open=false;
    $('refCastInput').focus();
    return toast('先选定人选，或取消更换');
   }
   open=fold.open=next;
   box.hidden=!open;
   if(open){
    scope.value='one';
    render();
    reveal();
   }
   setURL();
  }
  fold.ontoggle=()=>{if(open!==fold.open)toggle(fold.open)};
  function persist(){
   const changed=shots.filter(s=>{
    const old=base.find(t=>t.id===s.id);
    return old?s.en!==old.en||s.zh!==old.zh||s.needsEnglish!==old.needsEnglish:!!(clean(s.en)||clean(s.zh));
   });
   if(changed.length)cur.match.bbDraft={key:m.key,shots:changed.map(s=>({...s}))};
   else delete cur.match.bbDraft;
   const badge=$('bbTab').querySelector('small');
   if(badge)badge.textContent=shots.length?shots.length+' 镜':'可选';
   save();
   showFrame?.refresh?.();
   update();reviewText();
  }
  function update(){
   const s=current();
   if(!s)return;
   const problem=chosen().find(x=>reason(x));
   const warn=$('bbProblem');
   warn.textContent=problem?(chosen().length>1?problem.id+' · ':'')+reason(problem):'';
   warn.hidden=!problem;
   $('bbChecked').hidden=!s.needsEnglish;
   $('bbCopy').disabled=!!reason(s);
   agent.disabled=!!problem;
   agent.innerHTML=icon('copy')+'只生成原片 · 复制指令';
   const draft=base.find(x=>x.id===s.id);
   $('bbRevert').hidden=!draft||(s.en===draft.en&&s.zh===draft.zh&&!s.needsEnglish);
   $('bbStatus').textContent=(!draft||!$('bbRevert').hidden)?'本地修改':m.task?'任务稿':m.example?'示例 · 未纳入整片':'草稿';
   box.querySelectorAll('[data-copy-window]').forEach(b=>{
    const i=Number(b.dataset.copyWindow),t=shots[i];
    b.disabled=!!reason(t);
    box.querySelector('[data-window-body="'+i+'"]').textContent=reason(t)||windowPrompt(cur,t,i);
   });
   if($('bbRequestPreview')?.open)$('bbRequestText').textContent=problem?'请先核对镜头词':packet(cur,chosen());
  }
  function resize(el){
   el.style.height='auto';
   el.style.height=(el.scrollHeight+3)+'px';
  }
  function fit(){if(open&&box.isConnected)box.querySelectorAll('textarea').forEach(resize)}
  function render(){
   const s=current();
   scope.hidden=shots.length<2;
   if(!s){
    box.innerHTML='<div class="bbEmpty"><h3>'+(m.reuse?'这版计划复用已有原片':'需要补拍时再写')+'</h3><p>'+
     (m.reuse?'按现有脚本无需补拍。需要新镜头时，可以另写一镜。':'制作整片时，Agent 会先查已有素材，只为缺少的镜头写原片词。想提前审核，可以先让 Agent 写回中英文原片词。')+
     '</p><button type="button" id="bbAdd">＋ 我有原片词</button></div>';
    $('bbAdd').onclick=()=>{
     const slot=m.task?.slots?.find(t=>t.kind==='video');
     shots.push({id:slot?.id||'S01',name:slot?.name||'人物镜头',seconds:slot?.seconds||'',firstFrame:slot?.firstFrame||'',lastFrame:slot?.lastFrame||'',model:slot?.model||'',zh:'',en:''});
     render();$('bbEn').focus();
    };
    agent.disabled=false;
    agent.innerHTML=icon('copy')+'复制补写原片词指令';
    return;
   }
   const review=showFrame&&RefFrames.pairs(cur).find(p=>p.shotId===s.id&&p.taskId===m.task?.id);
   const pair=review?'':framePair(s);
   const frame=review?'<button id="bbReviewLink" type="button" class="plain">查看本镜首尾帧 ↑</button>':'补拍前先确认首尾帧';
   box.innerHTML='<div class="bbTakes" aria-label="人物镜头">'+shots.map((t,i)=>'<button type="button" data-shot="'+i+'" aria-pressed="'+(index===i)+'">'+
    '<b>'+two(i)+'</b>'+esc(head(t))+'</button>').join('')+'</div>'+
    '<div class="bbMeta"><span id="bbStatus"></span> · '+frame+'<span class="bbAuto">可直接编辑 · 自动保存</span><button class="plain" id="bbRevert" type="button" hidden>还原本镜</button></div>'+
    pair+windowList(shots)+
    '<div class="bbLabel"><label for="bbEn">英文 · BB 实际提交</label><button type="button" id="bbCopy">'+icon('copy')+'复制英文</button></div>'+
    '<textarea id="bbEn" rows="3" lang="en" spellcheck="false" maxlength="20000" placeholder="粘贴本镜的英文纯画面提示词"></textarea>'+
    '<div class="bbLabel"><label for="bbZh">中文对照</label><small>中文不提交至 BB</small></div>'+
    '<textarea id="bbZh" rows="2" lang="zh-CN" maxlength="20000" placeholder="补充中文对照，中文不会提交到 BB"></textarea>'+
    '<button class="plain" id="bbChecked" hidden>英文已核对</button>'+
    '<details id="bbRequestPreview"><summary>原片指令预览</summary><div id="bbRequestText"></div></details>';
   if(review)$('bbReviewLink').onclick=()=>{
    const live=RefFrames.pairs(cur).find(p=>p.shotId===s.id&&p.taskId===m.task?.id);
    if(live)showFrame(live.key);
   };
   const en=$('bbEn'),zh=$('bbZh');
   en.defaultValue=en.value=s.en;zh.defaultValue=zh.value=s.zh;
   en.oninput=()=>{s.en=en.value;s.needsEnglish=false;resize(en);persist()};
   zh.oninput=()=>{s.zh=zh.value;s.needsEnglish=true;resize(zh);persist()};
   $('bbChecked').onclick=()=>{s.needsEnglish=false;persist()};
   $('bbRevert').onclick=()=>{
    const draft=base.find(x=>x.id===s.id);
    if(!draft)return;
    shots[index]={...draft};persist();render();
   };
   box.querySelectorAll('[data-copy-window]').forEach(b=>b.onclick=()=>{
    if(!StudioPrompts.ready())return;
    const i=Number(b.dataset.copyWindow);
    verifiedCopy(cur,()=>open&&windowPrompt(cur,shots[i],i),'已复制窗口 '+two(i)+' 指令，先审首尾帧');
   });
   $('bbCopy').onclick=()=>{if(!reason(s))copyText(clean(s.en),'已复制本镜英文原文')};
   $('bbRequestPreview').ontoggle=()=>{if(box.isConnected&&current()===s)update()};
   box.querySelectorAll('button[data-shot]').forEach(btn=>btn.onclick=()=>{
    index=Number(btn.dataset.shot);scope.value='one';render();setURL();reveal();
   });
   update();fit();
  }
  scope.innerHTML='<option value="one">仅本镜</option><option value="all">全部 '+shots.length+' 镜</option>';
  scope.onchange=update;
  const show=()=>toggle(true);
  agent.onclick=async()=>{
   if(!open||!StudioPrompts.ready())return;
   if(!$('refCastForm').hidden)return toast('请先选定角色或取消更换');
   if(!current()){
    const text=[StudioPrompts.get('prepare'),cur.id+' · V'+m.version+' · '+m.cast,location.href,cur.video?'workspace/media/'+cur.video:'',refStage(cur).body,cur.notes?.trim()].filter(Boolean).join('\n\n');
    copyText(text,'已复制补写指令，待审核后再生成');return;
   }
   if(!packet(cur,chosen()))return toast('请先核对人物原片词');
   await verifiedCopy(cur,()=>open&&packet(cur,chosen()),'已复制 '+chosen().length+' 镜原片指令，发给 Agent 后才执行');
  };
  $('refPrimary').onclick=()=>{
   if(!$('refCastForm').hidden)return toast('请先选定角色或取消更换');
   if(!StudioPrompts.ready())return;
   const r=production(cur);
   if(r?.problem){index=Math.max(0,shots.findIndex(s=>reason(s)));show();return toast(r.problem)}
   verifiedCopy(cur,()=>production(cur)?.text,'已复制整片指令，补拍前会先请你确认首尾帧');
  };
  $('bbBack').onclick=()=>{
   toggle(false);
   info.scrollTop=0;
   $('copyRefPrompt').focus({preventScroll:true});
  };
  $('refSize').addEventListener('click',fit);
  if(window.ResizeObserver){
   const observer=new ResizeObserver(()=>{if(!box.isConnected)observer.disconnect();else fit()});
   observer.observe(box.parentNode);
  }
  const desired=Number(new URL(location.href).searchParams.get('bb'));
  if(desired>0){index=Number.isInteger(desired)&&desired<=shots.length?desired-1:0;show()}
 }
 return {model,panel,bind,reason,packet,sourceKey,production,windowPrompt};
})();
