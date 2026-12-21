'use strict';
// Raw review is per take. The character's selected clip and earlier exports never change.
const RawLibrary=(()=>{
 const states={pending:'待审',usable:'可用',retake:'退回重拍'};
 const state=c=>c.rawReview==='retake'?'retake':c.approved||c.rawReview==='usable'?'usable':'pending';
 const linked=o=>Boolean(String(o.characterId??'').trim());
 const version=(o,c)=>'V'+(o.clips.indexOf(c)+1);
 const mark=c=>'<span class="rawMark '+state(c)+'">'+states[state(c)]+'</span>';
 const matches=(c,n)=>n.rawRetake===true&&n.stage==='raw'&&n.shot===c.id&&n.file===c.file&&!n.output;
 let savingTake=false;

 function collect(roles){
  return roles.flatMap(o=>o.clips.map(c=>({
   o,c,index:[o.name,o.id,o.characterId,c.id,c.label,c.file,c.model,version(o,c)].join(' ').toLowerCase()
  }))).sort((a,b)=>(b.c.at||0)-(a.c.at||0));
 }
 function filter(takes,search,owner){
  const terms=search.trim().toLowerCase().split(/\s+/);
  return takes.filter(({o,index})=>(!owner||(owner==='online'?linked(o):owner==='local'?!linked(o):owner==='id:'+o.id))
   &&terms.every(term=>index.includes(term)));
 }
 function ownerOptions(takes){
  const roles=[...new Set(takes.map(t=>t.o))].sort((a,b)=>a.name.localeCompare(b.name));
  return '<option value="">全部角色</option>'+['站内角色','本地角色'].map((title,i)=>{
   const group=roles.filter(o=>linked(o)===(i===0));
   if(!group.length)return '';
   return '<optgroup label="'+title+'"><option value="'+(i?'local':'online')+'">'+title+' · 全部 '+group.length+'</option>'+
    group.map(o=>'<option value="id:'+esc(o.id)+'">'+esc(o.name)+'</option>').join('')+'</optgroup>';
  }).join('');
 }
 function renderRows(rows,selected){
  const groups=new Map();
  rows.forEach(({o},i)=>{
   if(!groups.has(o))groups.set(o,[]);
   groups.get(o).push(i);
  });
  return [...groups].map(([o,indices])=>{
   const tag=linked(o)?'站内角色':'本地角色';
   return '<div class="rawOwner" title="'+esc(o.name+(linked(o)?' · '+o.characterId:''))+'"><b>'+esc(o.name)+'</b>'+
    '<small>'+tag+' · '+indices.length+'</small></div>'+indices.map(i=>{
     const {c}=rows[i],thumb=c.ref||o.ref||o.portrait;
     const label=takeTitle(o,c);
     return '<button class="item '+(rows[i]===selected?'on':'')+'" aria-pressed="'+(rows[i]===selected)+'" data-take="'+i+'" title="'+esc(o.name+' · '+label+'\n'+c.file)+'">'+
      (thumb?'<img loading="lazy" alt="" src="'+url(thumb)+'">':'')+
      '<span class="portrait"><b><span class="rawMobileName">'+esc(o.name)+' · </span>'+esc(label)+'</b>'+
      '<small>'+mark(c)+' · '+c.meta.duration.toFixed(2)+' s</small></span></button>';
    }).join('');
  }).join('');
 }
 function controls(o,c){
  const ref=ReviewRefMatch.resolve(db,{role:o.id,clip:c.id}).refId;
  return '<div class="row between rawHeading"><h2>'+esc(o.name)+'</h2>'+mark(c)+'</div>'+
   '<div class="row between rawOrigin"><span title="'+esc(o.characterId||'')+'">'+
    (linked(o)?'站内角色 · '+esc(o.characterId):'本地角色')+'</span>'+
   (ref?'<a href="?ref='+encodeURIComponent(ref)+'">查看参考'+icon('right')+'</a>':'')+'</div>'+
   '<div class="decisionRow">'+['usable','retake'].map((s,i)=>{
    const active=state(c)===s;
    return '<button class="'+(i?'btnDrop':'btnKeep')+(active?' on':'')+'" data-raw-decision="'+(active?'pending':s)+'" aria-pressed="'+active+'">'+
     (active?(i?'撤销退回':'撤销可用'):states[s])+'</button>';
   }).join('')+'</div>';
 }

 // Only retract this take's outstanding automatic request. A signed receipt is immutable.
 async function decide(o,c,next,reason='',time=0){
  if(savingTake||state(c)===next)return;
  savingTake=true;
  try{
   const records=o.notes.filter(n=>matches(c,n));
   if(records.length&&!await ReviewHandoff.sync()){
    toast('无法核对交接记录，请稍后重试');
    return;
   }
   const sent=records.some(n=>ReviewHandoff.state(o,n)==='sent');
   const pending=records.filter(n=>ReviewHandoff.pending(o,n));
   if(next!=='retake'&&sent&&state(c)==='retake'&&!confirm('重拍意见已交接。此次仅更改本地标记，无法撤回已交接的请求。继续吗？'))return;
   const before={approved:c.approved,rawReview:c.rawReview};
   const removed=[],added=[];
   if(next==='retake'&&!pending.length){
    const note={id:uuid(),stage:'raw',dept:'visual',shot:c.id,output:null,file:c.file,rawRetake:true,
     version:'原片 · '+clipTag(o,c.id),time,done:false,created:Date.now(),
     text:'退回重拍'+(reason?'：'+reason:'。')+'\n请保留原片，先提交新一轮首尾帧，确认后再生成视频。'};
    o.notes.push(note);added.push(note);
   }else if(next!=='retake'){
    for(const note of pending){
     const i=o.notes.indexOf(note);
     if(i!==-1){removed.push([i,note]);o.notes.splice(i,1)}
    }
   }
   c.rawReview=next;c.approved=next==='usable';
   save();
   try{await flush()}catch{
    for(const [key,value] of Object.entries(before))if(value===undefined)delete c[key];else c[key]=value;
    for(const note of added)if(o.notes.includes(note))o.notes.splice(o.notes.indexOf(note),1);
    for(const [i,note] of removed.reverse())o.notes.splice(i,0,note);
    noteBadge();
    return;
   }
   noteBadge();
   return next==='retake'?'已退回重拍，已加入意见汇总':removed.length?'已撤销待发重拍意见，当前为'+states[next]:'已标记为'+states[next];
  }finally{savingTake=false}
 }

 function render(paint){
  const takes=collect(db.roles);
  const root=$('library');
  if(!takes.length){
   root.innerHTML='<div class="empty">暂无原片。导入后会自动显示在这里。</div>';
   return;
  }
  root.innerHTML='<aside class="sidebar libNav rawBrowser"><h2>人物原片 <small id="rawTotal"></small></h2>'+
   '<div class="rawFilters"><input type="search" id="rawQuery" aria-label="搜索原片" placeholder="搜索角色、ID、文件名">'+
   '<select id="rawRole" aria-label="按角色筛选">'+ownerOptions(takes)+'</select></div>'+
   '<div id="rawStates" role="group" aria-label="按审阅状态筛选"></div><div class="filmList" id="rawList"></div></aside>'+
   '<article class="filmStage" id="rawPlayer"></article><aside class="tools filmInfo" id="rawInfo"></aside>';
  const list=$('rawList'),query=$('rawQuery'),role=$('rawRole'),pills=$('rawStates');
  let status='',selected;
  function draw(){
   if(!list.isConnected)return;
   const pool=filter(takes,query.value,role.value);
   const rows=pool.filter(t=>!status||state(t.c)===status);
   $('rawTotal').textContent=rows.length===takes.length?takes.length:rows.length+' / '+takes.length;
   pills.innerHTML=['',...Object.keys(states)].map(s=>'<button data-state="'+s+'" aria-pressed="'+(s===status)+'">'+
    (s==='retake'?'退回':states[s]||'全部')+'<small>'+pool.filter(t=>!s||state(t.c)===s).length+'</small></button>').join('');
   if(!rows.length){
    list.innerHTML='<div class="rawEmpty">没有匹配的原片<button class="plain" id="rawClear">清空筛选</button></div>';
    $('rawClear').onclick=()=>{status=role.value=query.value='';draw()};
    $('finalVideo')?.pause();
    $('rawPlayer').innerHTML='';$('rawInfo').innerHTML='';selected=null;
    return;
   }
   const prev=selected;
   selected=rows.find(t=>t.o.id===focusRawRole&&t.c.id===focusRawId)||
    rows.find(t=>t.o.id===focusRawRole&&t.c.id===t.o.clip)||rows.find(t=>t.o.id===focusRawRole)||rows[0];
   const {o,c}=selected;
   focusRawRole=o.id;focusRawId=c.id;
   rawLocation(o.id,c.id);
   list.innerHTML=renderRows(rows,selected);
   list.onclick=ev=>{
    const button=ev.target.closest('[data-take]');
    if(!button)return;
    const t=rows[+button.dataset.take];
    if(t===selected)return;
    focusRawRole=t.o.id;focusRawId=t.c.id;draw();
    list.querySelector('.item.on')?.focus({preventScroll:true});
   };
   const current=list.querySelector('.item.on');
   const box=list.getBoundingClientRect(),row=current.getBoundingClientRect();
   if(row.top<box.top||row.bottom>box.bottom)list.scrollTop+=row.top-box.top-(box.height-row.height)/2;
   if(row.left<box.left||row.right>box.right)list.scrollLeft+=row.left-box.left-(box.width-row.width)/2;
   if(prev!==selected){
    $('finalVideo')?.pause();
    paint(o,c);
    $('rawInfo').scrollTop=0;
   }
   $('rawActions').innerHTML=controls(o,c);
   $('rawActions').onclick=ev=>{
    const next=ev.target.closest('[data-raw-decision]')?.dataset.rawDecision;
    if(!next||savingTake)return;
    const commit=async(reason,time)=>{
     const message=await decide(o,c,next,reason,time);
     if(!message)return;
     if($('rawReason'))dlg.close();
     draw();
     if(list.isConnected&&selected?.c===c)refreshFilmNotes();
     toast(message);
    };
    if(next!=='retake')return commit();
    const video=$('finalVideo');
    video.pause();
    const time=+video.currentTime.toFixed(3);
    openReview('退回重拍',
     '<div class="refLine"><span class="stageTag raw">原片</span><div><b>'+esc(o.name)+'</b><p>'+esc(clipTag(o,c.id))+'</p></div><span class="mono">'+fmt(time)+'</span></div>'+
     '<textarea id="rawReason" aria-label="重拍原因（选填）" rows="4" maxlength="2000" placeholder="哪里需要重拍？（选填）"></textarea>'+
     '<p class="tip">这条意见会带上当前时间，加入本版意见和意见汇总。不会自动生成视频。</p>'+
     '<div class="buttons"><button class="ghost" id="rawCancel">取消</button><button class="accent" id="rawSubmit">确认退回</button></div>','writeModal');
    const submit=$('rawSubmit');
    $('rawCancel').onclick=()=>dlg.close();
    submit.onclick=async()=>{
     if(submit.disabled)return;
     submit.disabled=true;
     try{await commit($('rawReason').value.trim(),time)}finally{submit.disabled=false}
    };
    $('rawReason').focus();
   };
  }
  query.oninput=role.onchange=draw;
  pills.onclick=ev=>{
   const b=ev.target.closest('[data-state]');
   if(!b)return;
   status=b.dataset.state;draw();
   pills.querySelector('[aria-pressed="true"]').focus({preventScroll:true});
  };
  draw();
 }
 return {render};
})();
