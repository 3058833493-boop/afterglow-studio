'use strict';
// Reference records own the explicit tasks. Do not migrate earlier renders into invented jobs.
const ProductionModel=(()=>{
  const filmRef=e=>e.referenceId||e.settings?.referenceId;
  const pathOK=x=>typeof x==='string'&&/^[a-z0-9_][a-z0-9._-]{0,159}$/i.test(x)
    &&!x.endsWith('.')&&!/^(?:con|prn|aux|nul|(?:com|lpt)[1-9])(?:\.|$)/i.test(x);
  const fileOK=s=>pathOK(s.file)&&(s.kind==='audio'?/\.(mp3|aac|wav|m4a|flac|ogg)$/i:/\.(mp4|m4v|mov|webm)$/i).test(s.file);
  const ownerOf=e=>db.roles.find(o=>o.id===e?.role);
  const rawOf=e=>ownerOf(e)?.clips.find(c=>c.id===e.clip);
  const flat=()=>db.roles.flatMap(o=>o.clips.map(c=>({...c,owner:o.id,who:o.name})));
  const lookup=id=>ReviewRefMatch.entries(db).find(x=>x.id===id);
  const tasks=ref=>(ref.productionTasks||[]).filter(t=>!t.archived);
  const linked=(e,t)=>e.taskId===t.id||e.settings?.taskId===t.id||(t.filmIds||[]).includes(e.id);
  function forRef(ref) {
    const jobs=tasks(ref);
    const films=db.exports.filter(e=>filmRef(e)===ref.id||jobs.some(t=>linked(e,t))).sort((a,b)=>b.at-a.at);
    const used=new Set(films.map(e=>rawOf(e)?.file).filter(Boolean));
    const clips=flat().filter(c=>used.has(c.file)||c.referenceId===ref.id||jobs.some(t=>t.slots.some(s=>s.file===c.file)));
    return {tasks:jobs,films,clips};
  }
  const short=t=>(t||'').replace(/^\s*\d+\s*[｜|·]\s*/,'').trim();
  // Candidate identity only. Never auto-bind a clip by name, role, or recency.
  function proposal(ref){
    const m=ref.match||{};
    let role=(m.selectedCharacter||'').trim();
    const title=short(ref.title);
    if(!role){
      const found=db.roles.filter(o=>title.toLowerCase().startsWith(o.name.split(' (')[0].toLowerCase()+' '));
      role=found.length===1?found[0].name:(m.character||'').split(/\s*(?:\/|（|\(| - )/)[0].trim();
    }
    return {id:'task-'+crypto.randomUUID().slice(0,12),refId:ref.id,role,title,
      brief:[m.direction,ref.hook,ref.notes].filter(Boolean).join('\n'),script:'',edit:'',slots:[],filmIds:[],updatedAt:0};
  }
  function nextSlot(t,kind) {
    const prefix=kind==='audio'?'VO':'S';
    let n=1,id;
    do{id=prefix+String(n++).padStart(2,'0')}while(t.slots.some(s=>s.id===id));
    return {id,kind,name:kind==='audio'?'人物配音':'人物镜头',seconds:'',prompt:'',...(kind==='video'?{promptZh:'',lastFrame:''}:{}),firstFrame:'',model:'',
      file:t.id+'-'+id+(kind==='audio'?'.wav':'.mp4')};
  }
  function validate(t){
    if(/(?:\/Users\/|\/home\/|\b[a-z]:[\\/]|file:\/\/)/i.test([t.title,t.role,t.brief,t.script,t.edit,...t.slots.flatMap(s=>[s.name,s.model,s.prompt,s.promptZh])].join(' ')))return '交接内容请用项目相对路径';
    if(!t.title.trim()||!t.role.trim())return '请填写任务名和角色';
    for(const s of t.slots){
      if(!fileOK(s))return s.id+' 请填写 media 下的音频或视频文件名，不含目录';
      if(s.kind==='video'&&s.promptZh!==undefined){
        if(typeof s.promptZh!=='string'||s.promptZh.length>20000||/\/(?:Volumes|private|tmp)\/|\.\.[\\/]/i.test(s.promptZh))return s.id+' 请检查中文审核稿长度或本机路径';
        const zh=s.promptZh.trim(),en=(s.prompt||'').trim();
        if(zh&&(!/[一-鿿]/.test(zh)||/[\r\n]/.test(zh)))return s.id+' 请把中文审核稿写成一整段';
        if(zh&&en&&(!/[A-Za-z]/.test(en)||/[一-鿿\r\n]/.test(en)))return s.id+' 请把英文纯画面词写成一整段';
      }
      for(const name of [s.firstFrame,s.lastFrame]){
        if(name&&(s.kind!=='video'||typeof name!=='string'||!pathOK(name)||!/\.(png|jpe?g|webp)$/i.test(name)))return s.id+' 首尾帧请填写视频镜头的图片文件名，不含目录';
      }
      if(s.seconds!==''&&!(Number(s.seconds)>0&&Number(s.seconds)<=600))return s.id+' 时长需在 0 到 600 秒之间';
    }
    return '';
  }
  function state(t,films,verified){
    const done=t.slots.filter(s=>verified.get(s.file)?.ok).length;
    const waiting=t.slots.some(s=>!verified.has(s.file));
    if(films.length){
      if(films.some(e=>!e.decision))return 'review';
      return films.some(e=>e.decision==='keep')?'keep':'drop';
    }
    if(!t.script.trim())return 'script';
    if(t.slots.some(s=>!fileOK(s)))return 'bb';
    if(waiting)return 'check';
    if(t.slots.some(s=>+s.seconds>0&&verified.get(s.file)?.seconds+0.06<+s.seconds))return 'short';
    return done&&done===t.slots.length&&t.slots.some(s=>s.kind==='video')?'edit':'bb';
  }
  function records(){
    const rows=[];
    for(const ref of ReviewRefMatch.entries(db)){
      const {tasks:jobs,films,clips}=forRef(ref);
      for(const t of jobs)rows.push({ref,t,films:films.filter(e=>linked(e,t)),clips:clips.filter(c=>t.slots.some(s=>s.file===c.file)),id:t.id,at:t.updatedAt});
      const past=films.filter(e=>filmRef(e)===ref.id&&!jobs.some(t=>linked(e,t)));
      if(past.length){
        const used=new Set(past.map(e=>rawOf(e)?.file));
        const roles=[...new Set(past.map(e=>ownerOf(e)?.name).filter(Boolean))];
        const t={...historyInfo(ref),role:roles.join(' / ')||ref.match?.character||'未指定角色'};
        rows.push({ref,t,id:t.id,history:true,films:past,clips:clips.filter(c=>used.has(c.file)),at:past[0].at});
      }
    }
    return rows.sort((a,b)=>Number(!!a.history)-Number(!!b.history)||b.at-a.at);
  }
  // Films without a reference belong to their saved batch. Never invent a
  // reference or attach them to a task by guessing from a cast member.
  function groups(){
    const rows=[],seen=new Set(),byBatch=new Map();
    for(const ref of ReviewRefMatch.entries(db)){
      const {tasks:jobs,films,clips}=forRef(ref);
      const finished=jobs.filter(j=>films.some(f=>linked(f,j)));
      for(const t of jobs){
        if(finished.includes(t))continue;
        rows.push({id:t.id,t,ref,films:[],clips:clips.filter(c=>t.slots.some(s=>s.file===c.file)),at:t.updatedAt});
      }
      if(!films.length&&(!clips.length||jobs.length))continue;
      const people=[...new Set(films.map(e=>ownerOf(e)?.name).filter(Boolean))];
      const t={...historyInfo(ref),role:people.join(' / ')||ref.match?.character||''};
      const files=new Set(films.map(e=>rawOf(e)?.file));
      finished.forEach(j=>j.slots.forEach(s=>files.add(s.file)));
      const used=clips.filter(c=>files.has(c.file)||c.referenceId===ref.id);
      rows.push({id:t.id,t,ref,history:true,films,clips:used,plans:finished,at:films[0]?.at||0});
      films.forEach(f=>seen.add(f.id));
    }
    for(const e of db.exports){
      if(seen.has(e.id))continue;
      const batch=e.batch||'';
      if(!byBatch.has(batch))byBatch.set(batch,[]);
      byBatch.get(batch).push(e);
    }
    const clips=flat();
    for(const [batch,films] of byBatch){
      films.sort((a,b)=>b.at-a.at);
      const keys=new Set(films.map(e=>rawOf(e)?.file).filter(Boolean));
      const people=[...new Set(films.map(e=>ownerOf(e)?.name).filter(Boolean))];
      const t={title:batch||'未分批成片',role:people.join(' / '),slots:[]};
      rows.push({history:true,id:'batch-'+batch,t,films,clips:clips.filter(c=>keys.has(c.file)),at:films[0].at});
    }
    return rows.sort((a,b)=>Number(!!a.films.length)-Number(!!b.films.length)||b.at-a.at);
  }
  function historyInfo(ref){
    return {id:'history-'+ref.id,title:short(ref.title),refId:ref.id,brief:ref.match?.direction||ref.hook||'',script:'',edit:'',slots:[],filmIds:[]};
  }

  function plan(t,raw){
    let o;
    try{o=JSON.parse(raw.trim().replace(/^```(?:json)?\s*/i,'').replace(/\s*```$/,''))}catch{throw Error('请粘贴编剧交回的完整 JSON。')}
    if(!o||o.id!==t.id||o.refId&&o.refId!==t.refId)throw Error('任务编号或对标参考不匹配。');
    if(!Array.isArray(o.slots)||!o.slots.length||o.slots.length>60)throw Error('请提供 1–60 条镜头或音轨。');
    const str=(v,max=20000)=>{
      if(v==null)return '';
      if(typeof v!=='string'||v.length>max||/\/(?:Users|home|Volumes|private|tmp)\/|\b[A-Za-z]:[\\/]|file:\/\/|\.\.[\\/]/i.test(v))throw Error('请检查文本长度或本机路径。');
      return v.trim();
    };
    const result={...t,script:str(o.script),edit:str(o.edit??t.edit)};
    if(!result.script)throw Error('还缺分镜与对白。');
    const ids=new Set();
    result.slots=o.slots.map(s=>{
      const kind=s?.kind,id=str(s?.id,20);
      if(!['video','audio'].includes(kind)||!(/^[a-z0-9_-]+$/i.test(id))||ids.has(id.toLowerCase()))throw Error('请检查镜号是否唯一，kind 仅支持 video 或 audio。');
      ids.add(id.toLowerCase());
      const before=t.slots.find(x=>x.id===id&&x.kind===kind);
      const file=str(s.file,160)||before?.file||t.id+'-'+id+(kind==='video'?'.mp4':'.wav');
      const prompt=str(s.prompt===undefined?before?.prompt:s.prompt);
      const keep=prompt===(before?.prompt||'').trim();
      const promptZh=kind==='video'?str(s.promptZh===undefined?(keep?before?.promptZh:''):s.promptZh):'';
      return {kind,id,file,name:str(s.name,180)||id,seconds:s.seconds==null||s.seconds===''?'':Number(s.seconds),
        firstFrame:str(s.firstFrame??before?.firstFrame,160),prompt,model:str(s.model,180),
        ...(kind==='video'||s.lastFrame?{lastFrame:str(s.lastFrame??before?.lastFrame,160)}:{}),
        ...(kind==='video'&&(promptZh||before?.promptZh!==undefined||s.promptZh!==undefined)?{promptZh}:{})};
    });
    const error=validate(result);if(error)throw Error(error);
    return result;
  }
  function archive(ref){
    const legacy=ref.match?.gptPrompt||'';
    // Keep creative examples, never transplant an operator's old local instructions.
    const source=legacy.includes('【固定规范】')?legacy.split('【本窗口任务').slice(1).join('\n'):legacy;
    return source.split(/\r?\n/).filter(line=>line.trim()&&!/(?:\/Users\/|[A-Za-z]:\\|~\/|\/home\/|file:\/\/|本机|工作台路径|积分|输出命名|任务：|^：|^请按|^请用|^请参考|^请为)/.test(line.trim())).join('\n').trim().slice(0,8000);
  }
  return {groups,archive,plan,forRef,proposal,nextSlot,validate,fileOK,pathOK,records,flat,ownerOf,lookup,rawOf,filmRef,linked,state,short,historyInfo};
})();
