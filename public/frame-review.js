'use strict';
// Reviews belong to the specific task, take, script and pair, not to an actor.
window.FrameReview=(()=>{
 const image=x=>ProductionModel.pathOK(x)&&/\.(?:png|jpe?g|webp)$/i.test(x)?x:'';
 const busy=new Set();
 function pairs(cur){
  const stage=refStage(cur),model=RefBB.model(cur),list=[];
  const stamp=RefBB.sourceKey(stage.body);
  function add(t,s,historical){
   const firstFrame=image(s.firstFrame),lastFrame=image(s.lastFrame);
   if(!firstFrame&&!lastFrame)return;
   const shotId=s.id,version=t.title?.match(/\bV\d+\b/i)?.[0]?.toUpperCase()||'V'+stage.version;
   const en=historical?'':model?.shots.find(x=>x.id===shotId)?.en?.trim()||'';
   // Recording a delivery does not change the creative brief for the other shots.
   const binding=cur.match?.frameReviewBinding;
   const same=binding?.taskId===t.id&&binding.updatedAt===t.updatedAt&&Number.isSafeInteger(binding.sourceAt)
    &&binding.sourceAt>0&&binding.sourceAt<=t.updatedAt;
   const link={refId:cur.id,taskId:t.id,taskUpdatedAt:same?binding.sourceAt:t.updatedAt||0,shotId,firstFrame,lastFrame};
   if(!historical)Object.assign(link,{scriptVersion:stage.version,stamp,cast:stage.cast,en});
   const key=t.id+'-'+shotId+'-'+RefBB.sourceKey(JSON.stringify(link));
   const pending=(cur.frameNotes||[]).some(n=>!n.done&&n.frameRequest?.key===key);
   const approved=!historical&&!pending&&!!cur.frameReviews?.[key]?.approvedAt;
   list.push({key,taskId:t.id,name:s.name||'',shotId,version,firstFrame:firstFrame?url(firstFrame):'',
    lastFrame:lastFrame?url(lastFrame):'',approved,pending,partial:!firstFrame||!lastFrame,historical,link});
  }
  const history=(db.references||[]).some(r=>r.sourceHistory?.some(x=>x.id===cur.id));
  for(const t of cur.productionTasks||[]){
   if(t.refId!==cur.id)continue;
   for(const s of t.slots||[])if(s.kind==='video')add(t,s,history||stage.mode!=='approve'||t!==stage.task||!(t.updatedAt>0)||!t.script?.trim());
  }
  const archive=typeof ArchivedFramePairs==='undefined'?[]:ArchivedFramePairs[cur.id]||[];
  for(const t of archive)for(const s of t.slots)add(t,s,true);
  return list.sort((a,b)=>Number(a.historical)-Number(b.historical));
 }
 async function hash(src){
  const res=await fetch(src,{cache:'no-store'});
  if(!res.ok)throw Error('无法读取原图');
  const buf=await res.arrayBuffer();
  if(!buf.byteLength)throw Error('图片为空');
  const digest=await crypto.subtle.digest('SHA-256',buf);
  return Array.from(new Uint8Array(digest),x=>x.toString(16).padStart(2,'0')).join('');
 }
 async function update(cur,key,action,text=''){
  if(busy.has(cur.id))return false;
  const get=()=>pairs(cur).find(x=>x.key===key),p=get();
  if(!p||action==='confirm'&&(p.historical||p.partial||p.pending||p.approved)||
    action==='revoke'&&!p.approved||action==='request'&&!text.trim())return false;
  busy.add(cur.id);
  try{
   if(action==='request'&&cur.frameNotes?.some(n=>n.frameRequest?.key===key)&&!await ReviewHandoff.sync()){
    toast('无法核对交接记录，请稍后重试');return false;
   }
   const reviews={...cur.frameReviews},notes=[...(cur.frameNotes||[])];
   const {link,version}=p;
   if(action==='confirm'){
    const [firstHash,lastHash]=await Promise.all([hash(p.firstFrame),hash(p.lastFrame)]);
    if(!get()||get().historical||get().pending||ProductionModel.lookup(cur.id)!==cur)throw Error('镜头已变更');
    reviews[key]={key,...link,version,firstHash,lastHash,approvedAt:Date.now()};
   }else delete reviews[key];
   if(action==='request'){
    const {refId,taskId,shotId,firstFrame,lastFrame}=link;
    const old=notes.findIndex(n=>n.frameRequest?.key===key&&ReviewHandoff.pending({id:'frame:'+refId},n));
    const note={id:old>=0?notes[old].id:uuid(),stage:'frame',dept:'visual',time:0,shot:shotId,
     file:firstFrame||lastFrame,version:version+' · 镜头 '+shotId,text:text.trim(),at:Date.now(),done:false,
     frameRequest:{key,refId,taskId,shotId,firstFrame,lastFrame,version}};
    if(old>=0){ReviewHandoff.renew(note);notes[old]=note}
    else notes.push(note);
   }
   const previous=[cur.frameReviews,cur.frameNotes];
   cur.frameReviews=reviews;cur.frameNotes=notes;
   try{save();await flush()}catch(e){[cur.frameReviews,cur.frameNotes]=previous;throw e}
   noteBadge();
   toast({confirm:'已确认本轮首尾帧',revoke:'已撤回确认',request:'已加入意见汇总'}[action]);
   return true;
  }catch(e){toast('未保存首尾帧审核，请刷新核对图片与版本');return false}
  finally{busy.delete(cur.id)}
 }
 function owners(){
  return ReviewRefMatch.entries(db).filter(x=>x.frameNotes?.length).map(r=>({
   id:'frame:'+r.id,name:r.title||r.id,kind:'首尾帧',clips:[],notes:r.frameNotes,ref:r
  }));
 }
 return {pairs,owners,confirm:(r,k)=>update(r,k,'confirm'),revoke:(r,k)=>update(r,k,'revoke'),request:(r,k,t)=>update(r,k,'request',t)};
})();
