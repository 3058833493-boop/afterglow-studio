'use strict';
// Use only a uniquely matched local image. Never pass an absolute host path to a model.
const RefImages=(()=>{
 const bare=name=>String(name||'').split(/[（(]/,1)[0].trim().toLowerCase();
 const valid=file=>ProductionModel.pathOK(file)&&/\.(png|jpe?g|webp)$/i.test(file);
 function selected(id,cast){
  const ref=ProductionModel.lookup(id);
  if(!ref||!bare(cast))return [];
  const rows=(ref.match?.referenceImages||[]);
  const explicit=Array.isArray(rows)?rows.filter(i=>i&&bare(i.role)===bare(cast)&&valid(i.file)):[];
  if(explicit.length)return explicit;
  const roles=(db.roles||[]).filter(r=>bare(r.name)===bare(cast));
  const file=roles.length===1&&(roles[0].ref||roles[0].portrait);
  return valid(file)?[{label:'角色参考',file}]:[];
 }
 function handoff(id,cast){
  const images=selected(id,cast);
  if(!images.length)return '';
  return ['角色图仅供核对身份，首尾帧需另行确认。不要把路径发给模型。',...images.map(i=>(i.label||'参考图')+' · workspace/media/'+i.file)].join('\n');
 }
 function panel(id,cast){
  const images=selected(id,cast);
  if(!images.length)return '';
  return '<section class="refIdentity" aria-label="角色参考图"><div class="refIdentityLinks">'+images.map(i=>
   '<a href="'+url(i.file)+'" target="_blank" rel="noopener" title="workspace/media/'+esc(i.file)+'"><img src="'+url(i.file)+'" alt="">'+esc(i.label||'参考图')+' ↗</a>').join('')+'</div>'+
   images.map(i=>'<div>'+esc(i.label||'参考图')+' · workspace/media/'+esc(i.file)+'</div>').join('')+'</section>';
 }
 return {handoff,panel};
})();
