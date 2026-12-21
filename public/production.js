'use strict';
// Local records stay in ProductionModel. Reviewers only navigate to actual media.
const Production=(()=>{
 const M=ProductionModel;
 function review(id){
   if(!db.exports.some(e=>e.id===id))return toast('找不到这一版成片');
   ReviewDesk.resetFilter();focusFinal=id;switchTab('library');
 }
 function raw(clip){
   focusRawRole=clip.owner;focusRawId=clip.id;switchTab('raw',false);
 }
 // A task link must never open a sibling task's cut just because they share a reference.
 function legacy(id){
   const ref=ReviewRefMatch.entries(db).find(r=>r.productionTasks?.some(t=>t.id===id));
   const task=ref?.productionTasks.find(t=>t.id===id);
   const group=task?null:M.groups().find(g=>g.id===id);
   const films=task?db.exports.filter(f=>M.linked(f,task)).sort((a,b)=>b.at-a.at):group?.films||[];
   const latest=films.find(f=>f.decision!=='drop');
   if(latest)return review(latest.id);
   const source=ref||group?.ref||ReviewRefMatch.entries(db).find(r=>'history-'+r.id===id);
   if(source){focusReference(source.id);return switchTab('refs',false)}
   if(films.length)return review(films[0].id);
   switchTab('library');
   if(id)toast('未找到关联素材，已返回成片审阅');
 }
 // Both the raw take and the reference expose the same direct link and optional menu.
 function linkFilms(box,uses,go=film=>review(film.id)){
   if(!box||!uses.length)return;
   const film=uses.find(f=>f.id===focusFinal)||uses[0];
   box.classList.add('linkedFilms');
   box.innerHTML='<a href="?final='+encodeURIComponent(film.id)+'" title="'+esc(ReviewFolders.filmName(film))+'">'+
     icon('film')+'查看成片'+icon('right')+'</a>';
   box.querySelector('a').onclick=ev=>{
     if(ev.metaKey||ev.ctrlKey||ev.shiftKey||ev.altKey||ev.button!==0)return;
     ev.preventDefault();go(film);
   };
   if(uses.length===1)return;
   const more=document.createElement('label');
   more.innerHTML=uses.length+' 版'+icon('chev')+'<select aria-label="选择关联成片版本"></select>';
   const select=more.querySelector('select');
   for(const f of uses)select.add(new Option(finalTag(f)+' · '+ReviewFolders.filmName(f),f.id));
   select.value=film.id;
   select.onchange=()=>go(uses[select.selectedIndex]);
   box.append(more);
 }
 function sourceLink(owner,clip){
   if(!clip)return;
   const linked=f=>f.clip===clip.id&&f.role===owner.id&&f.decision!=='drop';
   const uses=db.exports.filter(linked).sort((a,b)=>b.at-a.at);
   linkFilms($('rawLinked'),uses,f=>{
     if(!db.exports.some(x=>x.id===f.id&&linked(x)))return toast('找不到关联成片');
     // Keep the current time and any filters that still match this cut.
     focusFinal=f.id;switchTab('library');
   });
 }
 return {legacy,review,raw,forRef:M.forRef,sourceLink,linkFilms};
})();
