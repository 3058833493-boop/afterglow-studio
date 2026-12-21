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
function refPromptFor(cur){
 const m=cur.match||{};
 const stored=typeof m.remakePrompt==='string'?m.remakePrompt.trim():'';
 const brief=stored||[
  '参考「'+(cur.title||cur.video||cur.id)+'」设计一条竖屏短片。',
  cur.video?'参考文件  workspace/media/'+cur.video:cur.url,
  ...[['开场',cur.hook],['角色',m.character],['改编方向',m.direction],['结构',cur.structure],
      ['画面',m.persona],['文案',m.script||cur.copy],['可借鉴的做法',cur.takeaway]]
    .filter(([,value])=>value).map(([label,value])=>label+'  '+value),
 ].filter(Boolean).join('\n');
 const advice=typeof cur.notes==='string'?cur.notes.trim():'';
 return [brief,'【交给 Agent】'+StudioPrompts.get('reference'),advice?'【本条参考建议】'+advice:''].filter(Boolean).join('\n\n');
}
function refCard(x,activity,selected){
 const {films,clips}=activity;
 const title=x.title||x.video||'未命名参考',actor=x.match?.character?.split(/[（(]/)[0].trim();
 const status=films.length?films.length+' 个成片':clips.length?'原片 '+clips.length:'';
 const subtitle=[x.competitor,refCategory(x),actor&&!title.includes(actor)?actor:''].filter(Boolean).join(' · ');
 const seconds=Math.round(x.meta?.duration||0);
 const time=seconds>0?fmt(seconds).split('.')[0]:'';
 const img=x.video?'<img alt="" loading="lazy" decoding="async" src="/public/thumb-ref-'+encodeURIComponent(x.id)+'.jpg">':'';
 return '<section class="refEntry'+(selected?' active':'')+'">'+
  '<button type="button" data-ref-id="'+esc(x.id)+'" class="refCard" aria-pressed="'+selected+'" '+
  (selected?'aria-expanded="true" aria-controls="refInfo" ':'')+'title="'+esc(title)+'">'+
  icon('right')+'<span class="refCover">'+icon('video')+img+'</span>'+
  '<span class="refNames"><b>'+esc(title)+'</b><small>'+esc(subtitle)+'</small></span>'+
  '<span class="refStats">'+(time?'<time>'+time+'</time>':'')+(status?'<small>'+status+'</small>':'')+'</span></button>'+
  (selected?refProductionDetail(x,activity):'')+'</section>';
}
function refProductionDetail(cur,activity){
 const {films,clips}=activity;
 const m=cur.match||{},prompt=refPromptFor(cur);
 const picker=!films.length&&clips.length>1?'<select id="refVersion" aria-label="选择关联原片版本">'+
   clips.map((v,i)=>'<option value="'+i+'">'+esc(v.name||v.label||v.file)+'</option>').join('')+'</select>':'';
 const record=films.length?'<span id="refLinked"></span>':clips.length?
   '<button type="button" id="refHistory">查看原片'+icon('refVisit')+'</button>':'';
 const research=[['受众与分类',[cur.audience||'通用',refCategory(cur)].filter(Boolean).join(' · ')],
   ['原片结构',cur.structure],['原片文案',cur.copy],['可借鉴的做法',cur.takeaway],
   ['关联主题',[m.character,m.hotTag].filter(Boolean).join(' · ')],['画面设定',m.persona],['对白参考',m.script]]
  .filter(([,value])=>value)
  .map(([label,value])=>'<dt>'+label+'</dt><dd>'+esc(value)+'</dd>').join('');
 return '<div id="refInfo">'+
  (cur.hook?'<p class="refHook"><b>开场</b>'+esc(cur.hook)+'</p>':'')+
  (m.direction?'<p class="refDirection">'+esc(m.direction)+'</p>':'')+
  picker+'<div class="refTools">'+
  '<button type="button" id="copyRefPrompt" title="一键复制提示词">'+icon('copy')+'复制提示词</button>'+
  '<button type="button" id="refWrite" aria-expanded="false" aria-controls="refNoteInput">'+icon('refEdit')+
  '<span>'+(cur.notes?.trim()?'编辑建议':'写建议')+'</span></button>'+record+'</div>'+
  '<textarea id="refNoteInput" aria-label="参考建议" hidden rows="3" placeholder="想保留的动作、节奏或其他细节…">'+esc(cur.notes||'')+'</textarea>'+
  '<div class="refRead"><details><summary>参考拆解</summary><dl>'+research+'</dl></details>'+
  '<details><summary>翻拍提示词</summary><div class="refPromptText">'+esc(prompt)+'</div></details></div>'+
  '</div>';
}
function refPlayer(cur){
 const source=String(cur.platforms||'').match(/^(?:对标)?(?:实投)?(?:原视频|原底片|对照旧片)[：:]\s*(.+)/)?.[1]
   ||[cur.competitor,cur.title].filter(Boolean).join(' · ')||cur.video||'参考视频';
 const ext=/^https?:\/\//i.test(cur.url||'')?'<a class="ghost sm" href="'+esc(cur.url)+'" target="_blank" rel="noopener noreferrer">原链接 ↗</a>':'';
 const local=cur.video?'<button class="ghost sm" id="copyRefFile">'+icon('copy')+'复制文件</button><a class="ghost sm" download href="'+url(cur.video)+'?download">'+icon('download')+'导出视频</a>':'';
 const stageMedia=cur.video
  ?'<div class="filmView"><video playsinline preload="auto" id="refVideo" aria-label="参考视频" src="'+url(cur.video)+'"></video></div>'
  :'<div class="refPreviewWrap"><div class="refPreviewCard"><h3>'+esc(source)+'</h3><p class="small">尚未收录本地参考视频</p>'+ext+'</div></div>';
 return '<article class="filmStage"><div class="viewer-bar"><span>参考视频</span><div class="row">'+(cur.video?ext:'')+local+'</div></div>'+
  stageMedia+'<div class="refSource"><strong>'+esc(source)+'</strong><small>'+esc([cur.video,cur.startedAt].filter(Boolean).join(' · '))+'</small></div></article>';
}
function renderRefs(){
 const list=db.references||[];
 const byRef=new Map(list.map(x=>[x,refActivity(x)]));
 const audience=x=>x.audience||'通用';
 const values=items=>['全部',...new Set(items.filter(v=>v&&v!=='全部'))];
 const matches=(x,status)=>status==='全部'||(status==='有成片')===!!byRef.get(x).films.length;
 const indexed=new Map(list.map(x=>[x,[x.title,x.competitor,refCategory(x),x.match?.character,x.hook,
  x.video,x.adId,...(Array.isArray(x.tags)?x.tags:[])].filter(Boolean).join(' ').toLowerCase()]));
 const choice=(id,label,options,current,count)=>'<label>'+label+'<select id="'+id+'" aria-label="按'+label+'筛选">'+
  options.map(v=>'<option value="'+esc(v)+'" '+(current===v?'selected':'')+'>'+esc(v)+(count?' · '+count(v):'')+'</option>').join('')+'</select></label>';
 const root=$('refs');
 const oldY=root.querySelector('.refList')?.scrollTop||0;
 root.innerHTML='<div class="refPlayerHost"></div><aside class="refNav">'+
  '<div class="refHeading"><h2>模仿参考 <small id="refCount" aria-live="polite"></small></h2>'+
  '<button class="plain" id="refClear" hidden>清空</button>'+
  '<button class="icon" id="refFind" aria-label="搜索参考" title="搜索参考" aria-controls="refSearch" aria-expanded="false">'+icon('refSearch')+'</button>'+
  '<button class="icon" id="refFilter" aria-label="筛选参考" title="筛选参考" aria-controls="refFilterBox" aria-expanded="false">'+icon('refFilter')+'</button></div>'+
  '<input type="search" id="refSearch" aria-label="搜索参考" placeholder="搜标题、角色、来源…" value="'+esc(refQuery)+'" '+(refQuery?'':'hidden')+'>'+
  '<div id="refFilterBox" hidden></div><div class="refList"></div></aside>';
 const nav=root.querySelector('.refNav'),listEl=nav.querySelector('.refList'),host=root.querySelector('.refPlayerHost');
 const search=$('refSearch'),filters=$('refFilterBox'),find=$('refFind'),filter=$('refFilter');
 let playerRef=null;
 function reveal(el){
  if(!el)return;
  const item=el.getBoundingClientRect(),box=listEl.getBoundingClientRect();
  if(item.top<box.top||item.height>=box.height)listEl.scrollTop+=item.top-box.top;
  else if(item.bottom>box.bottom)listEl.scrollTop+=item.bottom-box.bottom;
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
  find.setAttribute('aria-expanded',String(!search.hidden));
  filters.hidden=!refFiltersOpen;
  if(refFiltersOpen){
   filters.innerHTML=choice('refAudSel','受众',values(list.map(audience)),refAudience,v=>v==='全部'?list.length:list.filter(x=>audience(x)===v).length)+
    choice('refStatusSel','成片状态',['全部','无成片','有成片'],refStatus,v=>aList.filter(x=>matches(x,v)).length)+
    choice('refCompSel','来源',comps,refComp)+choice('refCatSel','分类',cats,refCat);
   if(from)$(from)?.focus({preventScroll:true});
  }
  if(!host.firstChild||playerRef!==cur){
   $('refVideo')?.pause();
   const message=unlinked&&list.length?'没有关联的参考片，请从列表选一条预览。':'暂无匹配的参考视频';
   host.innerHTML=cur?refPlayer(cur):'<article class="filmStage"><div class="refPreviewWrap"><p class="small">'+message+'</p></div></article>';
   bindPreviewControls($('refVideo'));
   playerRef=cur;
   if($('copyRefFile'))$('copyRefFile').onclick=()=>copyLocalFile('media',cur.video);
  }
  const pos=scrollTo??listEl.scrollTop;
  listEl.innerHTML=filtered.map(x=>refCard(x,byRef.get(x),x===cur)).join('')||'<p class="empty">没有匹配的参考</p>';
  listEl.scrollTop=pos;
  if(!cur)return;
  const entry=listEl.querySelector('.refEntry.active');
  reveal(entry);
  $('copyRefPrompt').onclick=()=>StudioPrompts.ready()&&copyText(refPromptFor(cur));
  const {films,clips}=byRef.get(cur);
  if(films.length)Production.linkFilms($('refLinked'),films);
  else if(clips.length)$('refHistory').onclick=()=>Production.raw(clips[Number($('refVersion')?.value||0)]);
  const note=$('refNoteInput'),write=$('refWrite');
  write.onclick=()=>{
   note.hidden=!note.hidden;
   write.setAttribute('aria-expanded',String(!note.hidden));
   if(!note.hidden){reveal(note);note.focus({preventScroll:true})}
  };
  note.oninput=e=>{
   cur.notes=e.target.value;
   entry.querySelector('.refPromptText').textContent=refPromptFor(cur);
   write.querySelector('span').textContent=cur.notes.trim()?'编辑建议':'写建议';
   save();
  };
  entry.querySelectorAll('details').forEach(d=>d.ontoggle=()=>{
   if(!d.open)return;
   entry.querySelectorAll('details').forEach(other=>{if(other!==d)other.open=false});
   reveal(d);
  });
 }
 search.oninput=()=>{refQuery=search.value;refresh()};
 search.onkeydown=e=>{
  if(e.key==='Escape'&&!search.value){search.hidden=true;find.setAttribute('aria-expanded','false');find.focus()}
 };
 find.onclick=()=>{
  if(!search.hidden&&search.value){search.select();return}
  search.hidden=!search.hidden;
  find.setAttribute('aria-expanded',String(!search.hidden));
  if(!search.hidden)search.focus();
  reveal(listEl.querySelector('.refEntry.active'));
 };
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
  refAudience=refStatus=refComp=refCat='全部';
  refQuery=search.value='';
  refFiltersOpen=false;
  search.hidden=true;
  refresh();
 };
 listEl.addEventListener('error',ev=>{if(ev.target.matches('.refCover img'))ev.target.remove()},true);
 listEl.onclick=e=>{
  const b=e.target.closest('[data-ref-id]');
  if(!b)return;
  if(focusRef===b.dataset.refId){
   const detail=$('refInfo');
   detail.hidden=!detail.hidden;
   b.setAttribute('aria-expanded',String(!detail.hidden));
   reveal(b.parentElement);
   return;
  }
  focusRef=b.dataset.refId;
  refresh();
  listEl.querySelector('.refEntry.active button')?.focus({preventScroll:true});
 };
 refresh('',oldY);
}
