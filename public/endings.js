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
 function pending(e){
   const o=owner(e);
   return o?.notes.find(n=>n.output===e.id&&n.endingRequest&&ReviewHandoff.pending(o,n));
 }
 // Old choices and pending notes remain available in the existing handoff.
 function legacy(e){
  return (owner(e)?.endingPicks?.[e.id]||[]).map(k=>catalog.get(k)).filter(Boolean);
 }
 function textFor(e){
  if(!e)return '';
  const q=pending(e)?.endingRequest;
  if(q)return ['【片尾改稿 · '+ReviewFolders.filmName(e)+'】','目标 workspace/out/'+e.file+' · '+fmt(q.start)+' – '+fmt(q.stop),
    q.sample?'片尾样片 workspace/'+(q.local?'media/':'out/')+q.sample+' · '+fmt(q.inPoint)+' – '+fmt(q.outPoint):'旧版模板 '+q.template,
    q.spec||(!q.sample&&legacyTemplates[q.template]),q.copy?'本片文案 '+JSON.stringify(q.copy):'',
    '用本片净版替换原有片尾图层，保留原来的声音与其他段落。根据本次意见调整文案，另出新版。'].filter(Boolean).join('\n');
  const old=legacy(e);
  if(!old.length)return '';
  return ['【旧版片尾选择 · '+ReviewFolders.filmName(e)+'】','目标 workspace/out/'+e.file,
   ...old.map(a=>a.name+' · workspace/out/'+a.film.file+' · '+fmt(a.start)+' – '+fmt(a.stop)+' · '+a.spec)].join('\n');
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
 // A single card is a self-contained instruction, independent of the notes queue.
 function promptFor(item,e){
   const {start,stop}=range(e),clip=raw(e);
   const point=(a,b)=>fmt(a)+' – '+fmt(b)+'（'+seconds(b-a)+'）';
   const content=copyFor(e);
   return [
     '请只重做《'+ReviewFolders.filmName(e)+'》的片尾，使用「'+item.name+'」'+(item.label?'（'+item.label+'）':'')+'。',
     '目标成片  workspace/out/'+e.file+'  ·  '+point(start,stop),
     clip?.file?'本片底片  workspace/media/'+clip.file:'',
     '参考样片  workspace/media/'+item.file+'  ·  '+point(0,item.duration),
     item.spec,
     [content.title,content.brand,content.cta?'按钮 “'+content.cta+'”':''].filter(Boolean).join(' · '),
     content.line&&content.line!==content.title?'本片短句  '+content.line:'',
     StudioPrompts.get('ending'),
     '另出新版放回审片台，保留旧版。'
   ].filter(Boolean).join('\n');
 }
 function update(){
   const b=binding;
   if(!b||!b.host.isConnected)return;
   const note=pending(b.e);
   const selected=trial?.item.id;
   for(const tile of b.host.querySelectorAll('.tailTile')){
     const item=b.items[Number(tile.dataset.pos)];
     const active=selected===item.id;
     tile.classList.toggle('viewing',!!active);
     tile.querySelector('.tailPeek').setAttribute('aria-pressed',String(!!active));
   }
   const info=b.host.querySelector('.tailStatus');
   const copy=b.host.querySelector('.tailCopy');
   const old=legacy(b.e);
   copy.hidden=!note&&!old.length;
   info.textContent=note?'待交接 · '+note.endingRequest.name:old.length?'旧版已选 '+old.length+' 款':
     '';
   info.title=info.textContent;
   info.parentElement.hidden=!info.textContent;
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
       <button class="tailPrompt" type="button" aria-label="一键复制提示词 · ${label}" title="复制「${label}」的片尾改稿提示词">一键复制提示词</button>
      </div>`;
   }
   host.innerHTML=`<div class="tailHeading"><h3>片尾库</h3><small>${items.length} 款</small>
     ${items.length?'<small class="tailHint">悬停预览 · 点击放大</small>':''}</div>
     <div class="tailFoot" hidden><span class="tailStatus" role="status"></span><button class="tailCopy" type="button">${icon('copy')}复制已有意见</button></div>
     <div class="tailTiles">${items.map(tile).join('')||`<small>${esc(db.endingError||'暂无本机片尾')}</small>`}</div>`;
   host.querySelectorAll('.tailTile').forEach(box=>{
     const item=items[+box.dataset.pos],btn=box.querySelector('.tailPeek');
     btn.onpointerenter=ev=>{if(ev.pointerType!=='touch')startHover(btn,item)};
     btn.onpointerleave=btn.onblur=()=>{if(hover?.box===btn)stopHover()};
     btn.onfocus=()=>{if(btn.matches(':focus-visible')&&!trial)startHover(btn,item)};
     btn.onclick=()=>show(item,btn);
     box.querySelector('.tailPrompt').onclick=()=>{
       if(binding===b&&StudioPrompts.ready())return copyText(promptFor(item,e));
     };
   });
   host.querySelector('.tailCopy').onclick=async()=>{
    if(!await ReviewHandoff.sync()||binding!==b)return toast('请重新核对当前片尾');
    const n=pending(e);
    if(n)return ReviewHandoff.copyFilm(owner(e),e,[n],false,raw(e));
    if(legacy(e).length)return copyText(textFor(e));
    toast('当前片尾意见已签收');
   };
   update();
 }
 window.addEventListener('studio:compare-start',()=>{stopHover();exitTrial()});
 window.addEventListener('blur',stopHover);
 document.addEventListener('visibilitychange',()=>{if(document.hidden)stopHover()});
 return {build,leave,filmLink,exitTrial,openShelf,update,textFor,startFor:e=>catalog.get(e.id)?.start};
})();
