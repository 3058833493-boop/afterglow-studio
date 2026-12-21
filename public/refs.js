'use strict';
let refAudience='全部',refStatus='全部',refComp='全部',refCat='全部',focusRef='';

// Counts describe this particular concept, not every concept that shares its video.
function refActivity(ref){
 const {clips,films}=Production.forRef(ref);
 return {clips:clips.sort((a,b)=>b.at-a.at),films:films.filter(f=>f.decision!=='drop')};
}
function refCategory(x){
 // Some older category labels contained a status which is now calculated live.
 return (x.category||'').replace(/^未参考·/,'');
}
Object.assign(icons,{
 refSearch:'M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0M15 15l6 6',
 refFilter:'M3 4h18l-7 8v6l-4 2v-8z',
 refEdit:'M4 16 16 4a2.8 2.8 0 0 1 4 4L8 20l-5 1zM14 6l4 4',
 refVisit:'M5 19 19 5M7 5h12v12'
});
let refQuery='',refFiltersOpen=false;
// A direct reference link takes precedence over an earlier search or filter.
function focusReference(id){
 refAudience=refStatus=refComp=refCat='全部';
 refQuery='';
 refFiltersOpen=false;
 focusRef=db.references?.some(x=>x.id===id)?id:null;
 return !!focusRef;
}
function refParagraphs(cur){
 const raw=String(cur.match?.remakePrompt||'').trim();
 // Keep older, single-language briefs intact until a reviewed translation is available.
 if(raw){
  const pair=raw.split(/\r?\n[ \t]*\r?\n+/);
  if(pair.length===2&&/[\u3400-\u9fff]/.test(pair[0])&&/^[A-Za-z0-9"'“‘(]/.test(pair[1]))return pair.map(x=>x.replace(/\s+/g,' '));
  return [raw.replace(/\s+/g,' ')];
 }
 return StudioPrompts.get('script').split(/\n\s*\n/);
}
function refPromptFor(cur,mode='reference'){
 const existing=!!cur.match?.remakePrompt?.trim();
 const key=mode==='reference'&&!existing?'script':mode;
 const pair=StudioPrompts.get(key).split(/\r?\n\s*\r?\n/);
 const parts=existing&&key!=='approve'?refParagraphs(cur):[];
 const src=[cur.id,cur.title,cur.video?'workspace/media/'+cur.video:cur.url].filter(Boolean).join(' · ');
 const advice=key!=='approve'&&String(cur.notes||'').trim();
 const source=i=>(i?'Reference · ':'参考 · ')+src;
 if(parts.length===1||pair.length!==2)return [source(0),...parts,...pair,advice].filter(Boolean).join('\n\n');
 return pair.map((text,i)=>[parts[i],text,source(i),advice?(i?'Feedback · ':'建议 · ')+advice:''].filter(Boolean).join(' ')).join('\n\n');
}
function refName(x){
 if(x.competitor==='本地导入')return x.title;
 const t=String(x.title||x.video||'未命名参考').replace(/^\d+\s*[｜|]\s*/,'');
 const m=t.match(/^([A-Za-z][a-zA-Z ’'&-]*?)\s+(?=[\u3400-\u9fff])/);
 return m?m[1]:t.replace(/\s*[（(]\d+s[)）]$/,'');
}
function refCard(x,activity,selected,n){
 const title=x.title||x.video||'未命名参考';
 const status=activity.films.length?' · '+activity.films.length+' 个成片':activity.clips.length?' · 已有原片':'';
 const img=refImportCover(x)||(x.video?'<img alt="" loading="lazy" decoding="async" src="/public/thumb-ref-'+encodeURIComponent(x.id)+'.jpg">':'');
 const meta=[x.competitor,refCategory(x)].filter(Boolean).join(' · ')+status;
 return '<button type="button" data-ref-id="'+esc(x.id)+'" class="refCard" aria-label="'+esc(title)+'" aria-pressed="'+selected+'" title="'+esc(title+status)+'">'+
  '<span class="refCover">'+icon('video')+img+'<span>'+String(n).padStart(2,'0')+'</span></span>'+
  '<span class="refNames"><b>'+esc(title)+'</b><small>'+esc(meta)+'</small></span></button>';
}
function refProductionDetail(cur,activity){
 const {films,clips}=activity;
 const m=cur.match||{},parts=refParagraphs(cur),draft=!m.remakePrompt?.trim();
 const links=films.length?'<span id="refLinked"></span>':clips.length?
  (clips.length>1?'<select id="refVersion" aria-label="选择关联原片版本">'+clips.map((v,i)=>'<option value="'+i+'">'+esc(v.name||v.label||v.file)+'</option>').join('')+'</select>':'')+
   '<button type="button" id="refHistory">查看原片'+icon('refVisit')+'</button>':'';
 const research=[['参考标题',cur.title],['受众与分类',[cur.audience,refCategory(cur)].filter(Boolean).join(' · ')],
  ['原片结构',cur.structure],['原片文案',cur.copy],['可借鉴的做法',cur.takeaway],['关联主题',[m.character,m.hotTag].filter(Boolean).join(' · ')],['画面设定',m.persona],['对白参考',m.script]]
  .filter(([,v])=>v).map(([label,v])=>'<dt>'+label+'</dt><dd>'+esc(v)+'</dd>').join('');
 const story=[cur.hook,m.direction].filter(Boolean).map(x=>'<p>'+esc(x)+'</p>').join('');
 return '<div id="refInfo" class="filmInfo"><div class="refTitle"><h2 title="'+esc(cur.title)+'">'+esc(refName(cur))+'</h2><span id="refIndex" aria-live="polite"></span></div>'+
  '<div class="refPromptHead"><h3>'+(draft?'让 AI 写脚本':'翻拍提示词')+'</h3><button type="button" id="refSize" aria-label="调整提示词字号" title="调整字号">Aa</button></div>'+
  '<div class="refPromptText">'+parts.map((p,i)=>'<p lang="'+(i?'en':'zh-CN')+'">'+esc(p)+'</p>').join('')+'</div>'+
  '<div class="refRead">'+(story?'<details><summary>开场与剧情</summary>'+story+'</details>':'')+
  (research?'<details><summary>参考拆解</summary><dl>'+research+'</dl></details>':'')+'</div></div>'+
  '<div class="refActions"><textarea id="refNoteInput" aria-label="参考建议" hidden rows="3" placeholder="写下希望保留或调整的细节，复制时一并带上…">'+esc(cur.notes||'')+'</textarea>'+
  '<div class="refActionRow"><button type="button" id="refWrite" aria-expanded="false" aria-controls="refNoteInput">'+icon('refEdit')+
  '<span>'+(cur.notes?.trim()?'编辑建议':'写建议')+'</span></button><div class="refSend">'+
  '<button class="accent" id="copyRefPrompt" title="复制给 Agent，审核脚本后再生成">'+icon('copy')+(draft?'复制写脚本提示词':'复制提示词')+'</button>'+
  '<details id="refNext"><summary aria-label="更多提示词与 BB 提交指令" title="更多提示词与 BB 提交指令">'+icon('chev')+'</summary><div>'+
  '<button id="copyRefScript" '+(draft?'hidden':'')+'>复制写脚本提示词</button><button id="copyRefApprove">定稿后 · 复制 BB 提交指令</button></div></details></div></div></div>'+
  (links?'<div class="refLinks">'+links+'</div>':'');
}
function refPlayer(cur){
 const source=String(cur.platforms||'').match(/^(?:对标)?(?:实投)?(?:原视频|原底片|对照旧片)[：:]\s*(.+)/)?.[1]
   ||(cur.competitor==='本地导入'?cur.title:'')||[cur.competitor,refCategory(cur)].filter(Boolean).join(' · ')||cur.video||cur.title;
 const ext=/^https?:\/\//i.test(cur.url||'')?'<a href="'+esc(cur.url)+'" target="_blank" rel="noopener noreferrer">原链接 ↗</a>':'';
 const local=cur.video?'<button id="copyRefFile">'+icon('copy')+'复制文件</button><a download href="'+url(cur.video)+'?download">'+icon('download')+'导出视频</a>':'';
 const media=cur.video?'<div class="filmView"><video playsinline preload="auto" id="refVideo" aria-label="参考视频" src="'+url(cur.video)+'"></video></div>'
  :'<div class="refPreviewWrap"><p class="small">尚未收录本地参考视频</p>'+ext+'</div>';
 return '<article class="filmStage"><div class="viewer-bar"><span>参考原片</span>'+
  (local?'<details id="refMenu"><summary title="更多操作" aria-label="原片操作">•••</summary><div>'+ext+local+'</div></details>':'')+
  '</div>'+media+'<div class="refSource" title="'+esc([cur.video,cur.startedAt].filter(Boolean).join(' · '))+'">'+esc(source)+'</div></article>';
}
function renderRefs(){
 const list=db.references||[];
 const byRef=new Map(list.map(x=>[x,refActivity(x)]));
 const audience=x=>x.audience||'通用';
 const values=items=>['全部',...new Set(items.filter(v=>v&&v!=='全部'))];
 const matches=(x,status)=>status==='全部'||(status==='有成片')===!!byRef.get(x).films.length;
 const indexed=new Map(list.map(x=>[x,[x.title,x.competitor,refCategory(x),x.match?.character,x.hook,
  x.video,x.adId,x.match?.remakePrompt,...(Array.isArray(x.tags)?x.tags:[])].filter(Boolean).join(' ').toLowerCase()]));
 const choice=(id,label,options,current,count)=>'<label>'+label+'<select id="'+id+'" aria-label="按'+label+'筛选">'+
  options.map(v=>'<option value="'+esc(v)+'" '+(current===v?'selected':'')+'>'+esc(v)+(count?' · '+count(v):'')+'</option>').join('')+'</select></label>';
 const root=$('refs');
 const oldY=root.querySelector('.refList')?.scrollTop||0;
 root.innerHTML='<aside class="refNav" aria-label="参考列表">'+
  '<div class="refHeading"><button class="icon" id="refFind" aria-label="搜索参考" title="搜索与筛选参考" aria-controls="refSearch" aria-expanded="false">'+icon('refSearch')+'</button>'+
  '<input type="search" id="refSearch" aria-label="搜索参考" placeholder="搜角色、标题、关键词…" value="'+esc(refQuery)+'" hidden>'+
  '<button class="icon" id="refFilter" aria-label="筛选参考" title="筛选参考" aria-controls="refFilterBox" aria-expanded="false">'+icon('refFilter')+'</button>'+
  '<button class="icon" id="refDismiss" aria-label="收起搜索" title="收起搜索">×</button></div>'+
  '<button type="button" id="refImport" aria-label="导入参考视频" title="导入参考视频 · 也可拖入本地文件">＋<span>导入参考视频</span></button><input type="file" id="refFile" accept=".mp4,.mov,.m4v" multiple hidden>'+
  '<div id="refFilterBox" hidden></div><div class="refResults"><span id="refCount" aria-live="polite"></span><button class="plain" id="refClear" hidden>清空</button></div>'+
  '<div class="refList"></div></aside><div class="refPlayerHost"></div><aside class="refReader" aria-label="审阅翻拍提示词"></aside>';
 const nav=root.querySelector('.refNav'),listEl=nav.querySelector('.refList'),host=root.querySelector('.refPlayerHost'),reader=root.querySelector('.refReader');
 const search=$('refSearch'),filters=$('refFilterBox'),find=$('refFind'),filter=$('refFilter');
 let playerRef=null;
 const sizes=[16,18,20,22];
 let size=16;
 try{size=Number(localStorage.getItem('refTextSize'))||16}catch{}
 function setSize(value){
  size=sizes.includes(value)?value:16;
  reader.style.setProperty('--ref-text',size+'px');
  if($('refSize'))$('refSize').title='当前字号 '+size+'，点击切换至 '+sizes[(sizes.indexOf(size)+1)%sizes.length];
 }
 function reveal(el){
  if(!el)return;
  const item=el.getBoundingClientRect(),box=listEl.getBoundingClientRect();
  if(item.top<box.top)listEl.scrollTop+=item.top-box.top;
  if(item.bottom>box.bottom)listEl.scrollTop+=item.bottom-box.bottom;
  if(item.left<box.left)listEl.scrollLeft+=item.left-box.left;
  if(item.right>box.right)listEl.scrollLeft+=item.right-box.right;
 }
 function refresh(from='',scrollTo=null){
  const aList=list.filter(x=>refAudience==='全部'||audience(x)===refAudience);
  const base=aList.filter(x=>matches(x,refStatus));
  const comps=values(base.map(x=>x.competitor));
  if(!comps.includes(refComp))refComp='全部';
  const subset=base.filter(x=>refComp==='全部'||x.competitor===refComp);
  const cats=values(subset.map(refCategory));
  if(!cats.includes(refCat))refCat='全部';
  const words=refQuery.toLowerCase().trim().split(/\s+/);
  const filtered=subset.filter(x=>(refCat==='全部'||refCategory(x)===refCat)&&words.every(w=>indexed.get(x).includes(w)));
  const unlinked=focusRef===null&&!refQuery&&[refAudience,refStatus,refComp,refCat].every(x=>x==='全部');
  const cur=unlinked?null:filtered.find(x=>x.id===focusRef)||filtered[0]||null;
  if(cur)focusRef=cur.id;
  const loc=new URL(location.href);
  if(cur)loc.searchParams.set('ref',cur.id);else loc.searchParams.delete('ref');
  if(loc.href!==location.href)history.replaceState(history.state,'',loc);
  const filteredBy=[refAudience,refStatus,refComp,refCat].some(v=>v!=='全部');
  $('refCount').textContent=filtered.length===list.length?list.length:filtered.length+' / '+list.length;
  $('refClear').hidden=!filteredBy&&!refQuery;
  filter.classList.toggle('on',filteredBy||refFiltersOpen);
  filter.setAttribute('aria-expanded',String(refFiltersOpen));
  find.classList.toggle('on',filteredBy||!!refQuery);
  filters.hidden=!refFiltersOpen;
  if(refFiltersOpen){
   filters.innerHTML=choice('refAudSel','受众',values(list.map(audience)),refAudience,v=>v==='全部'?list.length:list.filter(x=>audience(x)===v).length)+
    choice('refStatusSel','成片状态',['全部','无成片','有成片'],refStatus,v=>aList.filter(x=>matches(x,v)).length)+
    choice('refCompSel','来源',comps,refComp)+choice('refCatSel','分类',cats,refCat);
   if(from)$(from)?.focus({preventScroll:true});
  }
  const pos=scrollTo??listEl.scrollTop,left=listEl.scrollLeft;
  listEl.innerHTML=filtered.map((x,i)=>refCard(x,byRef.get(x),x===cur,i+1)).join('')||'<p class="empty">暂无参考</p>';
  listEl.scrollTop=pos;listEl.scrollLeft=left;
  const active=listEl.querySelector('[aria-pressed=true]');
  reveal(active);
  if(!host.firstChild||playerRef!==cur){
   $('refVideo')?.pause();
   const message=unlinked&&list.length?'未关联参考片，请从左侧选一条。':list.length?'没有匹配的参考片':'拖入视频，或点左侧「＋」导入参考片';
   host.innerHTML=cur?refPlayer(cur):'<article class="filmStage"><div class="refPreviewWrap"><p class="small">'+message+'</p></div></article>';
   reader.innerHTML=cur?refProductionDetail(cur,byRef.get(cur)):'';
   playerRef=cur;
   if(!cur)return;
   const links=reader.querySelector('.refLinks');
   if(links)host.querySelector('.viewer-bar>span').after(links);
   bindPreviewControls($('refVideo'));
   if($('copyRefFile'))$('copyRefFile').onclick=()=>copyLocalFile('media',cur.video);
   bindReader(cur);
  }
  if(cur)$('refIndex').textContent=String(filtered.indexOf(cur)+1).padStart(2,'0')+' / '+filtered.length;
 }
 function bindReader(cur){
  const {films,clips}=byRef.get(cur);
  if(films.length)Production.linkFilms($('refLinked'),films);
  else if(clips.length)$('refHistory').onclick=()=>Production.raw(clips[Number($('refVersion')?.value||0)]);
  const note=$('refNoteInput'),write=$('refWrite');
  write.onclick=()=>{
   note.hidden=!note.hidden;
   write.setAttribute('aria-expanded',String(!note.hidden));
   if(!note.hidden)note.focus({preventScroll:true});
  };
  note.oninput=()=>{
   cur.notes=note.value;
   write.querySelector('span').textContent=cur.notes.trim()?'编辑建议':'写建议';
   save();
  };
  setSize(size);
  $('refSize').onclick=()=>{
   setSize(sizes[(sizes.indexOf(size)+1)%sizes.length]);
   try{localStorage.setItem('refTextSize',size)}catch{}
  };
  $('copyRefPrompt').onclick=()=>StudioPrompts.ready()&&copyText(refPromptFor(cur));
  $('copyRefScript').onclick=()=>StudioPrompts.ready()&&copyText(refPromptFor(cur,'script'));
  $('copyRefApprove').onclick=()=>StudioPrompts.ready()&&copyText(refPromptFor(cur,'approve'));
 }
 function expand(on){
  nav.classList.toggle('expanded',on);
  find.setAttribute('aria-expanded',String(on));
  search.hidden=!on;
  if(on)search.focus({preventScroll:true});
  else{find.focus({preventScroll:true});reveal(listEl.querySelector('[aria-pressed=true]'))}
 }
 search.oninput=()=>{refQuery=search.value;refresh()};
 search.onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing&&playerRef)expand(false)};
 find.onclick=()=>expand(!nav.classList.contains('expanded'));
 $('refDismiss').onclick=()=>expand(false);
 filter.onclick=()=>{refFiltersOpen=!refFiltersOpen;refresh()};
 filters.onchange=e=>{
  const t=e.target;
  if(t.id==='refAudSel'){refAudience=t.value;refComp=refCat='全部'}
  if(t.id==='refStatusSel'){refStatus=t.value;refComp=refCat='全部'}
  if(t.id==='refCompSel'){refComp=t.value;refCat='全部'}
  if(t.id==='refCatSel')refCat=t.value;
  refresh(t.id);
 };
 $('refClear').onclick=()=>{
  refAudience=refStatus=refComp=refCat='全部';refQuery=search.value='';refFiltersOpen=false;
  if(focusRef===null)focusRef='';
  refresh();
 };
 listEl.addEventListener('error',ev=>{if(ev.target.matches('.refCover img'))ev.target.remove()},true);
 function selectCard(b){
  if(!b)return;
  focusRef=b.dataset.refId;refresh();
  if(nav.classList.contains('expanded'))expand(false);
  listEl.querySelector('[aria-pressed=true]')?.focus({preventScroll:true});
 }
 listEl.onclick=e=>selectCard(e.target.closest('[data-ref-id]'));
 listEl.onkeydown=e=>{
  const target=e.target.closest('[data-ref-id]');
  if(!target||!['ArrowDown','ArrowRight','ArrowUp','ArrowLeft'].includes(e.key))return;
  e.preventDefault();
  selectCard(['ArrowUp','ArrowLeft'].includes(e.key)?target.previousElementSibling:target.nextElementSibling);
 };
 root.onkeydown=e=>{
  if(e.key!=='Escape')return;
  if(nav.classList.contains('expanded'))expand(false);
  root.querySelectorAll('#refMenu,#refNext').forEach(d=>d.open=false);
 };
 root.onclick=e=>{
  if(nav.classList.contains('expanded')&&!nav.contains(e.target)&&e.target.isConnected)expand(false);
  root.querySelectorAll('#refMenu,#refNext').forEach(d=>{if(!d.contains(e.target)||e.target.closest('button,a'))d.open=false});
 };
 bindRefImport(root);
 refresh('',oldY);
}

// Imported reference clips use the original first frame, never a sample poster.
function refImportCover(x){
 if(!/^refAd-/i.test(x.video||''))return '';
 return '<video muted playsinline aria-hidden="true" preload="none" data-ref-cover="'+esc(url(x.video))+'"></video>';
}
function bindRefImport(root){
 const button=$('refImport'),input=$('refFile');
 if(!button||!input)return;
 const busy=on=>{
  root.classList.toggle('refImportBusy',on);
  const current=$('refImport');
  if(current){current.disabled=on;current.setAttribute('aria-busy',String(on))}
 };
 busy(root.classList.contains('refImportBusy'));
 button.onclick=()=>input.click();
 input.onchange=()=>{
  const files=Array.from(input.files);
  input.value='';
  ingest(files);
 };
 root.ondragover=e=>{
  if(!Array.from(e.dataTransfer?.types||[]).includes('Files'))return;
  e.preventDefault();
  e.dataTransfer.dropEffect=button.disabled?'none':'copy';
  if(!button.disabled)root.classList.add('refDragging');
 };
 root.ondragleave=e=>{if(!root.contains(e.relatedTarget))root.classList.remove('refDragging')};
 root.ondrop=e=>{
  root.classList.remove('refDragging');
  const files=Array.from(e.dataTransfer?.files||[]);
  if(!files.length)return;
  e.preventDefault();
  ingest(files);
 };
 // Search and filters replace the list without re-binding the whole reference view.
 root.stopRefCovers?.();
 function show(video){
  video.src=video.dataset.refCover+'#t=0.04';
  video.preload='metadata';
  delete video.dataset.refCover;
 }
 const observer=typeof IntersectionObserver==='undefined'?null:new IntersectionObserver(entries=>{
  for(const item of entries)if(item.isIntersecting&&item.target.dataset.refCover){
   observer.unobserve(item.target);
   show(item.target);
  }
 },{rootMargin:'120px'});
 function watch(){
  observer?.disconnect();
  root.querySelectorAll('video[data-ref-cover]').forEach(v=>observer?observer.observe(v):show(v));
 }
 const changes=new MutationObserver(watch);
 changes.observe(root,{childList:true,subtree:true});
 root.stopRefCovers=()=>{changes.disconnect();observer?.disconnect()};
 watch();

 async function ingest(files){
  if(!files.length||root.classList.contains('refImportBusy'))return;
  if(db.engine===false)return toast('导入视频需要 FFmpeg，请先配置后重启工作台');
  busy(true);
  const guard=e=>{e.preventDefault();e.returnValue=''};
  window.addEventListener('beforeunload',guard);
  const added=[],skipped=[],errors=[];
  const original=db;
  try{
   const candidates=files.filter(f=>{
    let reason='';
    if(!/\.(mp4|mov|m4v)$/i.test(f.name))reason='仅支持 MP4、MOV 或 M4V';
    else if(!f.size||f.size>512*1024*1024)reason='文件为空或超过 512 MB';
    if(reason)errors.push(f.name+' · '+reason);
    return !reason;
   });
   // Compare bytes only for clips with the same length, including legacy imports.
   const index=new Map();
   const record=(r,n)=>{
    if(!index.has(n))index.set(n,[]);
    index.get(n).push(r);
   };
   if(candidates.length){
    const unique=new Map();
    for(const r of original.references)if(r.video&&!unique.has(r.video))unique.set(r.video,r);
    const unknown=[];
    for(const r of unique.values())if(r.meta?.bytes)record(r,Number(r.meta.bytes));else unknown.push(r);
    const scan=async()=>{
     while(unknown.length){
      const r=unknown.pop();
      const res=await fetch(url(r.video),{method:'HEAD'});
      if(res.status===404)continue;
      if(!res.ok)throw Error('无法核对原有视频，请检查本地连接');
      record(r,Number(res.headers.get('Content-Length')));
     }
    };
    await Promise.all(Array.from({length:Math.min(4,unknown.length)},scan));
   }
   for(const [i,file] of candidates.entries()){
    toast('正在导入 '+(i+1)+' / '+candidates.length+' · '+file.name);
    try{
     let duplicate;
     for(const r of index.get(file.size)||[]){
      if(await sameVideo(file,r.video)){duplicate=r;break}
     }
     if(duplicate){skipped.push(duplicate);continue}
     const suffix=file.name.split('.').pop().toLowerCase();
     const res=await fetch('/api/upload?type=refAd&suffix='+suffix,{
      method:'POST',headers:{'X-Studio':original.token},body:file
     });
     const result=await res.json().catch(()=>({}));
     if(!res.ok||!result.file)throw Error(result.error||(res.status===403?'工作台已重启，请刷新':'上传失败，请检查视频格式'));
     const meta=result.meta||await readMeta(result.file);
     const item={id:'ref-'+crypto.randomUUID().replace(/-/g,''),at:Date.now(),
      title:file.name.replace(/\.[^.]+$/,'').trim()||'未命名参考',video:result.file,
      competitor:'本地导入',category:'未分类',audience:'通用',match:{},notes:'',
      meta:{...meta,bytes:file.size},productionTasks:[]};
     added.push(item);
     record(item,file.size);
    }catch(e){errors.push(file.name+' · '+e.message)}
   }
   if(original!==db)throw Error('工作台数据已更新，未写入参考列表，请刷新后重试');
   if(added.length){
    db.references.unshift(...added);
    try{save();await flush()}
    catch(e){
     // Leave prior records and pending edits intact, including another window's changes.
     original.references=original.references.filter(r=>!added.includes(r));
     throw Error('视频已上传，参考列表未保存。'+e.message);
    }
   }
   const first=added[0]||skipped[0];
   if(first&&tab==='refs'){focusReference(first.id);renderRefs()}
   toast([added.length?'已导入 '+added.length+' 条':'',skipped.length?'跳过重复 '+skipped.length+' 条':'',
    errors.length?'失败 '+errors.length+' 条，'+errors[0]:''].filter(Boolean).join(' · '));
  }catch(e){toast(e.message)}
  finally{busy(false);window.removeEventListener('beforeunload',guard)}
 }
 async function sameVideo(file,name){
  const res=await fetch(url(name));
  if(res.status===404)return false;
  if(!res.ok)throw Error('无法核对原有视频，请重试');
  const reader=res.body.getReader();
  let offset=0;
  try{
   while(true){
    const {done,value}=await reader.read();
    if(done)return offset===file.size;
    const part=new Uint8Array(await file.slice(offset,offset+value.length).arrayBuffer());
    if(part.length!==value.length)return false;
    for(let i=0;i<part.length;i++)if(part[i]!==value[i])return false;
    offset+=part.length;
   }
  }finally{await reader.cancel().catch(()=>{})}
 }
 function readMeta(name){
  return new Promise(resolve=>{
   const v=document.createElement('video');
   const finish=data=>{
    clearTimeout(timeout);
    v.onloadedmetadata=v.onerror=null;
    v.removeAttribute('src');v.load();
    resolve(data);
   };
   const timeout=setTimeout(()=>finish({}),4000);
   v.onloadedmetadata=()=>finish({w:v.videoWidth,h:v.videoHeight,duration:Number.isFinite(v.duration)?v.duration:0});
   v.onerror=()=>finish({});
   v.preload='metadata';v.muted=true;v.src=url(name);
  });
 }
}
