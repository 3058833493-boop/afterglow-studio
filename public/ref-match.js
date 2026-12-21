'use strict';
// A production brief and the original ad can be different records for the same video.
// Resolve the export first, deduplicate by local file and display the actual ad title.
const ReviewRefMatch=(()=>{
  const clean=value=>typeof value==='string' ? value.trim().replace(/^\/?(?:workspace\/)?media\//,'') : '';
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
    const excluded=new Set([
      ...roles.flatMap(o=>(o.clips||[]).map(c=>c.file)),e.file,
      ...exports.flatMap(x=>[x.file,x.settings?.baseClip]),
      ...refs.filter(r=>/^原底片[：:]/.test(r.platforms||'')).map(r=>r.video)
    ].map(v=>clean(v).toLowerCase()));
    function file(value){
      const f=clean(value);
      return /^[^/\\?#:\x00-\x1f]+\.(mp4|m4v|mov|webm)$/i.test(f)&&!excluded.has(f.toLowerCase())?f:'';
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
    const none={selected:'',refId:'',options:[]};
    const values=(...args)=>args.flatMap(list).filter(v=>key(v));
    const single=values=>{
      const files=new Set(values);
      return files.size===1?[...files][0]:'';
    };
    // An ID can denote a script variant or an archived ad. Resolve that exact
    // record, not the currently featured video in its group.
    const identify=id=>single(byId.get(key(id))||[]);
    const choose=(selected,source,ids=[])=>{
      if(!selected)return none;
      const eligible=refs.filter(r=>file(r.video)===selected);
      const exact=ids.map(id=>eligible.find(r=>r.id===id)).find(Boolean);
      const ad=eligible.find(r=>r.adId&&ids.some(id=>key(id)===key(r.adId)));
      const record=exact||ad||catalog.get(selected);
      const label=sourceTitle(record)||[record?.competitor,record?.title].filter(Boolean).join(' · ')||selected;
      return {selected,refId:record?.id||'',options:[{file:selected,label,source}]};
    };
    // Raw-page navigation can use the take's own reference. Never borrow it
    // for an export, as the same take is often used for different ads.
    if(!e.id){
      const ids=values(clip?.referenceId);
      const files=values(clip?.referenceFile,clip?.referenceVideos).map(file);
      return choose(single([...ids.map(identify),...files]),'原片参考',ids);
    }
    const ids=values(settings.referenceId,e.referenceId,settings.referenceAdId,e.referenceAdId,
                     settings.adId,e.adId);
    const direct=values(settings.referenceFile,e.referenceFile);
    const originals=values(settings.originalReferenceFile,e.originalReferenceFile,
                           settings.primaryReference,e.primaryReference);
    // Legacy imports may retain a retired original ID. Only an explicit local
    // file mapping can stand in when that record is no longer present.
    const oldIds=values(settings.originalReferenceId,e.originalReferenceId);
    const originalKeys=oldIds.filter(id=>byId.has(key(id)));
    if(originals.length||originalKeys.length){
      const links=originals.concat(originalKeys);
      return choose(single(links.map(v=>file(v)||identify(v))),'原始参考',links.concat(ids));
    }
    const manual=owner?.referenceByExport?.[e.id];
    if(manual)return choose(file(manual),'本版指定',ids);
    if(oldIds.length&&!direct.length)return none;
    // Some series register their source file only on the export. Independent
    // files and IDs must agree; never choose between conflicting references.
    if(direct.length||ids.length){
      return choose(single([...direct.map(file),...ids.map(identify)]),'本版参考',ids);
    }
    const tasks=values(e.taskId,settings.taskId);
    const jobs=refs.filter(r=>r.productionTasks?.some(t=>
      tasks.includes(t.id)||t.filmIds?.includes(e.id)));
    return jobs.length===1?choose(file(jobs[0].video),'制作任务',[jobs[0].id]):none;
  }
  return {resolve,scripts,entries};
})();
