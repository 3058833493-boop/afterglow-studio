'use strict';
const $=s=>document.getElementById(s),all=s=>[...document.querySelectorAll(s)],esc=s=>String(s??'').replace(/[&<>"']/g,k=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[k])),uuid=()=>crypto.randomUUID().slice(0,8);
const icons={
 film:'M3 5h18v14H3z M7 5v14M17 5v14M3 10h4M3 14h4M17 10h4M17 14h4',
 camera:'M5 5h9q2 0 2 2v10q0 2-2 2H5q-2 0-2-2V7q0-2 2-2 M16 10l5-3v10l-5-3',
 refs:'M5 4h14v17l-7-5-7 5z',ending:'M3 5h18v14H3z M7 9h5v6H7z M15 10h3 M15 14h3',grid:'M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z',chat:'M4 4h16v13h-9l-6 4v-4H4z M8 9h8 M8 13h5',addnote:'M4 4h16v13h-9l-6 4v-4H4z M9 10h6 M12 7v6',download:'M4 14v6h16v-6M12 3v12M7 10l5 5 5-5',video:'M3 4h18v16H3z M10 9l5 3-5 3z',close:'M5 5l14 14M19 5L5 19',copy:'M9 8h12v13H9z M5 16H3V3h12v2',right:'M9 5l7 7-7 7'};
const icon=k=>'<i><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linejoin="round" stroke-linecap="round"><path d="'+(icons[k]||'')+'"/></svg></i>';
all('[data-i]').forEach(x=>x.outerHTML=icon(x.dataset.i));
const dlg=$('dialog'),url=f=>'/media/'+encodeURIComponent(f);
let db,r,tab='library',timer,queue=Promise.resolve(),changeId=0,saving=false;
const labels={visual:['video','人物原片'],logo:['grid','品牌 Logo'],copy:['chat','剧情字幕'],bubble:['chat','聊天气泡'],rain:['grid','雨滴效果'],music:['grid','背景音乐'],tail:['grid','独立片尾']};
const fmt=t=>[Math.floor(Math.round(t*100)/6000),Math.floor(Math.round(t*100)/100%60)].map(x=>String(x).padStart(2,'0')).join(':')+'.'+String(Math.round(t*100)%100).padStart(2,'0');
const spec=x=>x.w+' × '+x.h+'　'+(+x.fps.toFixed(2))+' fps';

let toastTimer;
function toast(t){let el=$('toast');clearTimeout(toastTimer);if(dlg.open){let b=$('dialogInfo');if(!b){b=document.createElement('p');b.id='dialogInfo';b.className='tip tone';dlg.append(b)}b.textContent=t;return}el.textContent=t;el.hidden=false;toastTimer=setTimeout(()=>el.hidden=true,3400)}
function modal(title,html){$('dialogInfo')?.remove();$('dtitle').textContent=title;$('content').innerHTML=html;if(!dlg.open)dlg.showModal()}
$('close').onclick=()=>dlg.close();dlg.onclose=()=>{$('content').innerHTML='';$('dialogInfo')?.remove()};

async function post(route,data){
 const res=await fetch('/api/'+route,{method:'POST',headers:{'X-Studio':db.token},body:JSON.stringify(data)});
 const reply=await res.json();
 if(!res.ok)throw Error(reply.error);
 return reply;
}
function save(){changeId++;$('saved').dataset.state='working';$('saved').textContent='保存中…';clearTimeout(timer);timer=setTimeout(flush,320)}
function flush(){
 clearTimeout(timer);const id=changeId;saving=true;
 queue=queue.catch(()=>{}).then(async()=>{
  const decisions=Object.fromEntries((db.exports||[]).map(e=>[e.id,e.decision||'']));
  const x=await post('store',{...ReviewFolders.payload(db),references:db.references||[],decisions,rev:db.rev||0});
  db.rev=x.rev;
  if(changeId===id){$('saved').dataset.state='saved';$('saved').textContent='已存本机';saving=false}
 }).catch(e=>{$('saved').dataset.state='error';$('saved').textContent='保存失败';toast(e.message);throw e});
 return queue;
}
window.addEventListener('beforeunload',e=>{if(saving||$('saved').textContent.includes('保存中')){e.preventDefault();e.returnValue=''}});
async function copyText(str,notice='已复制到剪贴板'){try{await navigator.clipboard.writeText(str);toast(notice)}catch{modal('选中后复制','<textarea rows="10" id="fallback">'+esc(str)+'</textarea>');$('fallback').select()}}
async function copyLocalFile(folder,file,exportId){
 try{
  const res=await post('copyfile',{folder,file,exportId});
  if(res.mode==='file')return toast('已复制文件到剪贴板，直接 ⌘V 即可粘贴');
  await copyText(res.path);
  toast('已复制本地路径（用 Start.command 启动可直接复制文件本体）');
 }catch(e){toast(e.message)}
}

function switchTab(next,followFilm=true){
 if(!['library','raw','refs'].includes(next))return;
 if(next==='refs'&&followFilm){
  const from=tab==='library'?currentExport():tab==='raw'&&focusRawId?{role:focusRawRole,clip:focusRawId}:null;
  if(from)focusReference(ReviewRefMatch.resolve(db,from).refId);
 }
 if(next==='raw'&&tab==='library'&&focusFinal&&followFilm){
  const film=currentExport(),owner=db.roles.find(x=>x.id===film?.role);
  if(owner?.clips.some(c=>c.id===film.clip)){focusRawRole=film.role;focusRawId=film.clip}
 }
 const position=linkedTakeTime(tab,next);
 if(tab==='library'&&tab!==next)ReviewDesk.leave();
 tab=next;
 document.body.dataset.tab=next;
 const section=document.querySelector('#tabs [data-tab="'+next+'"]').textContent.trim();
 document.title=document.querySelector('.brand .edition').textContent.trim()+' · Afterglow Studio · '+section;
 const page=new URL(location.href);
 for(const key of ['endings','tasks','step','ref','final','raw','clip'])page.searchParams.delete(key);
 if(tab!=='refs'){page.searchParams.delete('bb');page.searchParams.delete('frame')}
 if(tab==='library'&&focusFinal)page.searchParams.set('final',focusFinal);
 if(page.href!==location.href)history.replaceState(history.state,'',page);
 all('#library video,#refs video').forEach(v=>v.pause());
 $('library').hidden=tab==='refs';
 $('refs').hidden=tab!=='refs';
 all('#tabs [data-tab]').forEach(b=>{b.classList.toggle('on',b.dataset.tab===tab);b.setAttribute('aria-pressed',String(b.dataset.tab===tab))});
 noteBadge();
 if(tab==='refs'){$('library').innerHTML='';renderRefs();return}
 $('refs').innerHTML='';
 if(tab==='raw')rawLibrary();else library();
 const player=$('finalVideo');
 if(player&&Number.isFinite(position))player.currentTime=position;
}
all('#tabs [data-tab]').forEach(b=>b.onclick=()=>{if(b.dataset.tab!==tab)switchTab(b.dataset.tab)});

async function init(){
 const res=await fetch('/api/state');
 db=await res.json();
 db.references=db.references||[];
 r=db.roles[0]||null;
 $('saved').dataset.state='saved';$('saved').textContent='已存本机';
 const params=new URLSearchParams(location.search);
 Endings.build();
 await Promise.all([ReviewHandoff.sync(),StudioPrompts.load()]);
 const ending=params.get('endings');
 const target=params.get('final')||ending;
 if(target&&db.exports.some(f=>f.id===target)){
  focusFinal=target;
  switchTab('library');
  if(ending===target)Endings.openShelf?.();
  return;
 }
 if(params.has('ref')){if(params.get('ref'))focusReference(params.get('ref'));return switchTab('refs',false)}
 if(params.has('raw')){
  focusRawRole=params.get('raw');
  focusRawId=params.get('clip')||'';
  return switchTab('raw',false);
 }
 if(params.has('tasks'))return Production.legacy(params.get('tasks'));
 switchTab('library');
}
