'use strict';
const Endings = (() => {
 const glyphs={
  play:'M7 4v16l13-8z',pause:'M8 5v14 M16 5v14', audio:'M3 9h4l6-5v16l-6-5H3z M16 8q4 4 0 8 M19 5q7 7 0 14',
  muted:'M3 9h4l6-5v16l-6-5H3z M17 9l5 6m0-6-5 6',check:'M4 12l5 5L20 6',plus:'M5 12h14M12 5v14',back:'M20 12H4M11 5l-7 7 7 7',
  compare:'M3 4h7v16H3z M14 4h7v16h-7z',search:'M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0M15 15l6 6',up:'M5 19 19 5 M7 5h12v12',
  arrow:'M5 12h14m-6-6 6 6-6 6',repeat:'M4 5v6h6M5 10a8 8 0 1 1 1 8'
 };
 Object.assign(icons,glyphs);
 // Only for requests saved before the native clip library was introduced.
 const legacyTemplates={
  ticket:'冷白车票从底部上移，圆角、两侧缺口、虚线分隔。上方放品牌和一句短文案，下方放深蓝圆角行动按钮。',
  seal:'背景略微压暗，金色日落线标与品牌在中下方浮现。下方依次出现片名和奶油色圆角行动按钮。',
  credits:'下方用深色渐变收尾。左对齐的小品牌名、衬线片名和细横线依次淡入，行动短句配右箭头。'
 };
 const owner=e=>db.roles.find(o=>o.id===e.role);
 const raw=e=>owner(e)?.clips.find(c=>c.id===e.clip);
 const seconds=t=>Number(t.toFixed(2))+'s';
 let catalog=new Map(), binding=null, trial=null, hover=null;
 function build(){
  catalog=new Map();
  for(const e of db.exports){
   const index=Object.hasOwn(endingIndex,e.file)?endingIndex[e.file]:null;
   const p=e.settings||{},end=e.meta.duration;
   const start=index?.start??p.endRange?.[0]??(p.tail&&+p.endSec>0?end-Number(p.endSec):null);
   if(start==null||!Number.isFinite(start)||start<0||start>=end)continue;
   catalog.set(e.id,{film:e,name:index?.style||p.endingStyle||e.name,
    start,stop:Math.min(end,p.endRange?.[1]>start?p.endRange[1]:end),
    spec:index?.desc||p.endingDescription||'借用片尾排版、动效与节奏，沿用目标片品牌与内容。'});
  }
 }
 const range=e=>{
  const entry=catalog.get(e.id);
  return {start:entry?.start??Math.max(0,e.meta.duration-2),stop:entry?.stop??e.meta.duration};
 };
 function copyFor(e){
  const p=e.settings||{}, title=owner(e)?.name||e.name;
  return {title,brand:p.endBrand||p.label||'',cta:p.cta||'',line:p.endingLine||p.copyPages?.at(-1)?.lines||title};
 }
 // The film catalog supplies edit points only. Posters and previews must share a local clip.
 function cards(){
   const unique=new Map();
   for(const r of db.localEndings||[]){
     const style=r.name.trim().normalize('NFKC').toLowerCase()||r.id;
     if(!unique.has(style))unique.set(style,r);
   }
   return Array.from(unique.values());
 }
 function requests(e){
   return (owner(e)?.notes||[]).filter(n=>n.output===e.id&&(!n.file||n.file===e.file)&&n.endingRequest);
 }
 function pending(e){
   const o=owner(e);
   return requests(e).find(n=>ReviewHandoff.pending(o,n));
 }
 // Legacy picks without a ticket are suggestions, not instructions for unrelated edits.
 function legacy(e){
   if(requests(e).length)return [];
   return (owner(e)?.endingPicks?.[e.id]||[]).map(id=>{
     const entry=catalog.get(id);
     if(!entry)return null;
     const {film,name,start,stop,spec,archive}=entry;
     return {id,name,start,stop,spec,duration:stop-start,file:film.file,folder:archive?'media':'out'};
   }).filter(Boolean);
 }
 function textFor(e,queue){
   if(!e)return '';
   const o=owner(e);
   return requests(e).filter(n=>ReviewHandoff.pending(o,n)&&(!queue||queue.includes(n))).map(n=>{
    const q=n.endingRequest;
    if(q.instruction)return q.instruction;
    return ['【片尾改稿 · '+ReviewFolders.filmName(e)+'】','目标 workspace/out/'+e.file+' · '+fmt(q.start)+' – '+fmt(q.stop),
      q.sample?'片尾样片 workspace/'+(q.local?'media/':'out/')+q.sample+' · '+fmt(q.inPoint)+' – '+fmt(q.outPoint):'旧版模板 '+q.template,
      q.spec||(!q.sample&&legacyTemplates[q.template]),q.copy?'本片文案 '+JSON.stringify(q.copy):'',
      '用本片净版替换原有片尾图层，保留原来的声音与其他段落。根据本次意见调整文案，另出新版。'].filter(Boolean).join('\n');
   }).join('\n\n');
 }
 function release(v){
   v.onplaying=v.onerror=null;
   v.pause();v.removeAttribute('src');v.load();v.remove();
 }
 function nativeClip(item){
   const v=document.createElement('video');
   v.playsInline=true;v.loop=true;v.disablePictureInPicture=true;
   v.poster=url(item.poster);v.src=url(item.file);
   return v;
 }
 function stopHover(){
   if(!hover)return;
   const h=hover;hover=null;
   cancelAnimationFrame(h.frame);
   release(h.v);h.box.classList.remove('running');
 }
 function startHover(box,item){
   if(hover?.box===box)return;
   stopHover();
   const v=nativeClip(item);
   v.muted=true;v.setAttribute('aria-hidden','true');
   const h=hover={v,box,frame:0};
   function progress(){
     if(hover!==h)return;
     if(!box.isConnected)return stopHover();
     box.style.setProperty('--tail-progress',Math.min(1,v.currentTime/(v.duration||item.duration)));
     h.frame=requestAnimationFrame(progress);
   }
   const fail=()=>{if(hover===h)stopHover()};
   v.onerror=fail;
   v.onplaying=()=>{
     if(hover!==h)return;
     box.classList.add('running');
     cancelAnimationFrame(h.frame);progress();
   };
   box.prepend(v);
   v.play().catch(fail);
 }
 function exitTrial(refocus=false){
   if(!trial)return false;
   const s=trial;trial=null;
   s.main.removeEventListener('play',s.resume);
   s.main.removeEventListener('seeking',s.resume);
   release(s.v);s.wrap.remove();s.bar.remove();
   if(refocus&&s.button.isConnected&&$('library').dataset.pane!=='notes')s.button.focus({preventScroll:true});
   update();
   return true;
 }
 function show(item,button){
   if(!binding)return;
   const {main}=binding;
   stopHover();ReviewPair.close();exitTrial();
   if($('library').dataset.pane==='notes')$('deskShade').click();
   // Leave the review timeline and audio preferences untouched, even for long samples.
   main.pause();
   const wrap=document.createElement('div');
   wrap.className='tailOverlay';
   const v=nativeClip(item);
   v.controls=true;v.muted=main.muted;v.volume=main.volume;
   v.setAttribute('aria-label','片尾预览 · '+item.name);
   v.onkeydown=ev=>{if(ev.key!=='Escape')ev.stopPropagation()};
   wrap.append(v);
   const bar=document.createElement('div');
   bar.className='tailPreviewBar';
   bar.innerHTML=`<span>片尾预览 · ${esc(item.name)}</span>
     <button type="button" title="返回成片 (Esc)">${icon('back')}返回成片</button>`;
   const s=trial={item,main,v,button,wrap,bar,resume:()=>exitTrial()};
   const fail=()=>{
     if(trial!==s)return;
     exitTrial();toast('无法载入片尾，请检查本机片尾文件');
   };
   v.onerror=fail;
   bar.querySelector('button').onclick=()=>exitTrial(true);
   main.addEventListener('play',s.resume);
   main.addEventListener('seeking',s.resume);
   main.parentElement.append(wrap);
   $('deskPlayer').querySelector('.transport').append(bar);
   update();
   v.focus({preventScroll:true});
   v.play().catch(err=>{
     if(trial!==s||err.name==='AbortError')return;
     if(err.name==='NotAllowedError')toast('点击播放查看片尾');
     else fail();
   });
 }
 // Freeze the target, sample and instructions on the ticket when the author chooses.
 function requestFor(item,e){
   const {start,stop}=range(e),clip=raw(e),content=copyFor(e);
   const inPoint=item.start??0,outPoint=item.stop??item.duration,local=item.folder!=='out';
   const point=(a,b)=>fmt(a)+' – '+fmt(b)+'（'+seconds(b-a)+'）';
   const instruction=[
     '【片尾改稿 · '+ReviewFolders.filmName(e)+'】使用「'+item.name+'」'+(item.label?'（'+item.label+'）':'')+' · '+item.id,
     '目标成片  workspace/out/'+e.file+'  ·  '+point(start,stop),
     clip?.file?'本片底片  workspace/media/'+clip.file:'',
     '参考样片  workspace/'+(local?'media/':'out/')+item.file+'  ·  '+point(inPoint,outPoint),
     item.spec,
     [content.title,content.brand,content.cta?'按钮 “'+content.cta+'”':''].filter(Boolean).join(' · '),
     content.line&&content.line!==content.title?'本片短句  '+content.line:'',
     StudioPrompts.get('ending'),
     '按本版意见调整文案，另出新版放回审片台，保留旧版。'
   ].filter(Boolean).join('\n');
   return {styleId:item.id,name:item.name,label:item.label||'',sample:item.file,local,
     start,stop,inPoint,outPoint,spec:item.spec,copy:content,instruction};
 }
 const summary=q=>'片尾改为「'+q.name+'」';
 const matches=(q,item)=>q&&(q.styleId?q.styleId===item.id:q.sample===item.file&&q.name===item.name);
 let changing=false;
 async function change(b,item,remove){
   if(changing||(!remove&&!StudioPrompts.ready()))return false;
   changing=true;update();
   try{
     if(!await ReviewHandoff.sync()){toast('未能核对签收状态，请稍后再试');return false}
     if(b&&(binding!==b||!b.host.isConnected||currentExport()!==b.e))return false;
     const e=b?.e||db.exports.find(x=>x.id===remove.output);
     const o=e&&owner(e);
     if(!o)return false;
     const old=remove||pending(e),index=old?o.notes.indexOf(old):-1;
     if(old&&(index<0||!requests(e).includes(old)||!ReviewHandoff.pending(o,old))){
       toast('片尾意见状态已更新，请重新核对');return false;
     }
     const prior=old&&{...old};
     let note;
     if(remove){
       o.notes.splice(index,1);
     }else{
       const latest=old||requests(e).at(-1);
       if(matches(latest?.endingRequest,item)){
         toast(old?'本版已选用这款片尾':'这款片尾已交接，如需修改请编辑原意见');
         return false;
       }
       const q=requestFor(item,e);
       note=old||{id:uuid(),stage:'final',output:e.id,shot:e.clip,file:e.file,
         version:finalTag(e)+' · '+clipTag(o,e.clip),time:q.start,created:Date.now(),done:false};
       const previous=old&&summary(old.endingRequest);
       const text=old?.text?.startsWith(previous)?old.text.replace(previous,()=>summary(q)):
         old?.text&&old.endingRequest.styleId?summary(q)+'\n'+old.text:summary(q);
       Object.assign(note,{text,dept:'tail',endingRequest:q});
       if(old)ReviewHandoff.renew(note);
       else o.notes.push(note);
     }
     save();
     try{await flush()}catch{
       if(remove)o.notes.splice(index,0,old);
       else if(old){delete old.receiptVersion;Object.assign(old,prior)}
       else if(o.notes.includes(note))o.notes.splice(o.notes.indexOf(note),1);
       noteBadge();return false;
     }
     if(binding?.e===e)exitTrial();
     noteBadge();refreshFilmNotes();
     toast(remove?'已撤销本版片尾意见':old?'已更新片尾意见':'已加入本版意见和意见汇总');
     return true;
   }finally{changing=false;update()}
 }
 function update(){
   const b=binding;
   if(!b||!b.host.isConnected)return;
   const note=pending(b.e),last=note||requests(b.e).at(-1);
   for(const tile of b.host.querySelectorAll('.tailTile')){
     const item=b.items[Number(tile.dataset.pos)],active=trial?.item.id===item.id;
     tile.classList.toggle('viewing',active);
     tile.querySelector('.tailPeek').setAttribute('aria-pressed',String(active));
     const chosen=!!matches(last?.endingRequest,item);
     const pick=tile.querySelector('.tailPrompt');
     const label=chosen?(note?'已选用':last.done?'已完成':'已交接'):'选用片尾';
     pick.textContent=label;
     pick.setAttribute('aria-label',label+' · '+item.name);
     pick.title=chosen?label+' · '+item.name:'将「'+item.name+'」加入本版意见';
     pick.setAttribute('aria-pressed',String(chosen));
     pick.disabled=changing||chosen;
   }
   const info=b.host.querySelector('.tailStatus');
   const action=b.host.querySelector('.tailAction');
   const old=legacy(b.e);
   info.textContent=note?'待发 · '+note.endingRequest.name:last?
     (last.done?'已完成 · ':'已交接 · ')+last.endingRequest.name:old.length?'旧版已选 · '+old[0].name:'';
   info.title=info.textContent;
   info.parentElement.hidden=!info.textContent;
   action.hidden=!note&&!old.length;
   action.disabled=changing;
   action.textContent=note?'撤销选用':'加入本版意见';
   action.onclick=()=>note?change(b,null,note):old.length&&change(b,old[0]);
 }
 function leave(){
   stopHover();binding=null;exitTrial();
 }
 function openShelf(){
   if(!binding)return;
   ReviewDesk.openNotes();
   const scroll=binding.host.closest('.insScroll');
   if(scroll)scroll.scrollTop+=binding.host.getBoundingClientRect().top-scroll.getBoundingClientRect().top-14;
 }
 function filmLink(e){
   leave();
   const host=$('endingLink'),main=$('finalVideo');
   if(!host||!main)return;
   const items=cards();
   const b=binding={host,main,e,items};
   function tile(item,i){
     const name=esc(item.name);
     const label=name+(item.label?' · '+esc(item.label):'');
     return `<div class="tailTile" data-pos="${i}">
       <button class="tailPeek" type="button" aria-label="预览片尾 · ${label}" title="预览片尾 · ${label}">
        <img loading="lazy" src="${esc(url(item.poster))}" alt="">
        <span class="tailBadge">${icon('play')}</span>
        <span class="tailDuration">${seconds(item.duration)}</span>
        <span class="tailProgress"></span>
       </button>
       <span class="tailName" title="${label}">${name}</span>
       ${item.label?`<span class="sampleTitle" title="${label}">${esc(item.label)}</span>`:''}
       <button class="tailPrompt" type="button">选用片尾</button>
      </div>`;
   }
   host.innerHTML=`<div class="tailHeading"><h3>片尾库</h3><small>${items.length} 款</small>
     ${items.length?'<small class="tailHint">悬停预览 · 点击放大</small>':''}</div>
     <div class="tailFoot" hidden><span class="tailStatus" role="status"></span><button class="tailAction" type="button"></button></div>
     <div class="tailTiles">${items.map(tile).join('')||`<small>${esc(db.endingError||'暂无本机片尾')}</small>`}</div>`;
   host.querySelectorAll('.tailTile').forEach(box=>{
     const item=items[+box.dataset.pos],btn=box.querySelector('.tailPeek');
     btn.onpointerenter=ev=>{if(ev.pointerType!=='touch')startHover(btn,item)};
     btn.onpointerleave=btn.onblur=()=>{if(hover?.box===btn)stopHover()};
     btn.onfocus=()=>{if(btn.matches(':focus-visible')&&!trial)startHover(btn,item)};
     btn.onclick=()=>show(item,btn);
     box.querySelector('.tailPrompt').onclick=()=>change(b,item);
   });
   update();
 }
 window.addEventListener('studio:compare-start',()=>{stopHover();exitTrial()});
 window.addEventListener('blur',stopHover);
 document.addEventListener('visibilitychange',()=>{if(document.hidden)stopHover()});
 return {build,leave,filmLink,exitTrial,openShelf,update,textFor,get busy(){return changing},remove:n=>change(null,null,n),startFor:e=>catalog.get(e.id)?.start};
})();
