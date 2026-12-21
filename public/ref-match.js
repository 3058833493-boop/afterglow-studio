'use strict';
// A production brief and the original ad can be different records for the same video.
// Resolve the export first, deduplicate by local file and display the actual ad title.
const ReviewRefMatch=(()=>{
  const clean=value=>typeof value==='string' ? value.trim().replace(/^\/?media\//,'') : '';
  const list=value=>Array.isArray(value)?value:[value];
  const key=value=>String(value??'').trim().replace(/^https?:\/\/[^#]*[?&]id=(\d+).*$/i,'$1');
  // One video per shelf entry. Jobs and older exports still resolve their exact brief.
  const scripts=ref=>[ref,...(ref.scriptVariants||[])];
  const entries=db=>(db.references||[]).flatMap(ref=>[...scripts(ref),...(ref.sourceHistory||[])]);
  function sourceTitle(ref){
    if(!ref||ref.adId)return '';
    const name=String(ref.platforms||'').trim().match(/^(?:对标)?(?:实投)?(?:原视频|原底片|对照旧片)[：:]\s*(.+)/)?.[1];
    if(!name)return '';
    return name.replace(/^实投\s*/,'')
      .replace(/\s*[（(][^()（）]*(?:ROAS|CTR|营收|单购|[%％$￥])[^()（）]*[)）]/gi,'')
      .replace(/\s*·\s*(?:复刻|复用|重写).*$/,'').trim();
  }
  function resolve(db,e){
    const roles=db.roles||[],exports=db.exports||[],refs=entries(db);
    const owner=roles.find(o=>o.id===e.role),clip=owner?.clips?.find(c=>c.id===e.clip);
    const settings=e.settings||{};
    // Some briefs point to an in-house character clip instead of a reference ad.
    // Neither that nor a previous export belongs in the reference player.
    const excluded=new Set([...roles.flatMap(o=>(o.clips||[]).map(c=>c.file)),...exports.map(x=>x.file)]);
    function file(value){
      const f=clean(value);
      return /^[^/\\?#:\x00-\x1f]+\.(mp4|m4v|mov|webm)$/i.test(f)&&!excluded.has(f)?f:'';
    }
    const catalog=new Map(),byId=new Map();
    for(const ref of refs){
      const f=file(ref.video);
      if(!f)continue;
      const prev=catalog.get(f);
      if(!prev||ref.adId||(!prev.adId&&!sourceTitle(prev)&&sourceTitle(ref)))catalog.set(f,ref);
      for(const id of [ref.id,ref.adId,ref.url].map(key).filter(Boolean)){
        if(!byId.has(id))byId.set(id,new Set());
        byId.get(id).add(f);
      }
    }
    const options=new Map();
    function add(value,source){
      const f=file(value);
      if(!f||options.has(f))return;
      const ref=catalog.get(f);
      const label=sourceTitle(ref)||[ref?.competitor,ref?.title].filter(Boolean).join(' · ')||f;
      options.set(f,{file:f,label,source});
    }
    function candidates(...values){
      const found=new Set();
      for(const value of values.flatMap(list)){
        if(file(value))found.add(file(value));
        else for(const f of byId.get(key(value))||[])found.add(f);
      }
      return [...found];
    }
    const manual=file(owner?.referenceByExport?.[e.id]);
    const direct=file(settings.referenceFile)||file(e.referenceFile);
    const ids=[settings.primaryReference,e.primaryReference,settings.referenceId,e.referenceId,
      settings.referenceAdId,e.referenceAdId,settings.adId,e.adId];
    const taskIds=[e.taskId,settings.taskId].filter(Boolean);
    const jobs=refs.filter(r=>r.productionTasks?.some(t=>
      taskIds.includes(t.id)||(e.id&&t.filmIds?.includes(e.id))));
    const job=jobs.length===1?jobs[0]:null;
    if(!ids.some(Boolean)&&job)ids.push(job.id);
    const matches=candidates(...ids);
    const explicit=direct||(matches.length===1?matches[0]:'');
    const linked=candidates(clip?.referenceFile,clip?.referenceId,clip?.referenceVideos);
    // An unknown or ambiguous explicit ID must not silently fall through to the clip.
    const linkedOnly=!ids.some(Boolean)&&!settings.referenceFile&&!e.referenceFile&&linked.length===1;
    const selected=manual||explicit||(linkedOnly?linked[0]:'');
    add(manual,'手动指定');
    add(explicit,'本版参考');
    for(const f of matches)add(f,'本版候选');
    for(const f of linked)add(f,linkedOnly?'原片参考':'原片候选');
    add(owner?.refAd,'角色候选');
    for(const ref of db.references||[])add(ref.video,'参考库');
    // Some production series (e.g. POV) register an ad only on their exports.
    for(const x of exports)add(x.settings?.referenceFile||x.referenceFile,'本地参考');
    // Two scripts can use the same ad. The player needs the file, but the
    // reference list must also preserve the precise script handed to the editor.
    const eligible=selected?refs.filter(r=>file(r.video)===selected):[];
    const identity=[...ids,job?.id,clip?.referenceId].flatMap(list).filter(Boolean);
    const exact=identity.map(id=>eligible.find(r=>r.id===id)).find(Boolean);
    const ad=eligible.find(r=>r.adId&&identity.some(id=>key(id)===key(r.adId)));
    const record=exact||ad||catalog.get(selected);
    return {selected,refId:record?.id||'',options:[...options.values()]};
  }
  return {resolve,scripts,entries};
})();
