'use strict';
// Folders are a view of export IDs. Never rename media, production batches or role records.
const ReviewFolders=(()=>{
  Object.assign(icons,{
    folder:'M3 6a2 2 0 0 1 2-2h5l2 3h7a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z',
    newFolder:'M3 6a2 2 0 0 1 2-2h5l2 3h7a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z M9 13.5h6M12 10.5v6',
    moveFolder:'M21 10V9a2 2 0 0 0-2-2h-7l-2-3H5a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h8 M11 15h10m-4-4 4 4-4 4',
    inbox:'M3 13l3-9h12l3 9v6H3zM3 13h5l2 3h4l2-3h5',
    folderPen:'M4 16L16 4a2.8 2.8 0 0 1 4 4L8 20l-5 1z M14 6l4 4',
    trash:'M3 6h18M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7m4-7v7',
    multi:'M4 4h16v16H4z M8 12l3 3 5-6'
  });
  const none={id:'',name:'未归类'};
  let active=null,expanded=true,selecting=false,busy=false,exporting=0,repaint;
  const selected=new Set();
  const clean=s=>s.normalize('NFKC').trim().toLowerCase();
  const layoutOf=state=>state.reviewFolders||state.roles.find(r=>r.reviewFolders)?.reviewFolders;
  // A review title belongs to an export ID. Keep the source name searchable and reversible.
  function filmLabels(e){
    const original=e.name||e.file;
    const parts=original.split(/\s+·\s+/);
    const code=parts.length>1&&/^\d{2}[A-Z]$/.test(parts[0])?parts.shift():'';
    const lead=parts.shift();
    const version=original.match(/\bV\d+(?=\s|$)/i)?.[0]||code;
    const tidy=s=>s.replace(/\bV\d+(?=\s|$)/i,'').replace(/\s*[（(]\d+(?:\.\d+)?s[)）]$/,'').trim();
    const subject=tidy(lead);
    const story=parts.map(tidy).filter(Boolean).join(' · ');
    const auto=story||subject||original;
    const titles=layoutOf(db)?.titles;
    const alias=titles&&Object.hasOwn(titles,e.id)&&typeof titles[e.id]==='string'?titles[e.id].trim():'';
    const name=alias||auto;
    const context=subject&&subject!==name?subject:'';
    return {name,auto,alias,sub:context,version:/\bV\d+\b/i.test(name)?'':version};
  }
  function filmName(e){
    const {name,version}=filmLabels(e);
    return [name,version].filter(Boolean).join(' · ');
  }
  // Keep the live export preview and older local servers consistent with studio.py.
  function exportName(e,alias=filmLabels(e).alias){
    if(!alias)return e.file;
    const ext=e.file.slice(e.file.lastIndexOf('.'));
    let stem=alias.normalize('NFC').replace(/[<>:"/\\|?*\x00-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]/gu,'_').replace(/^[\s.]+|[\s.]+$/gu,'');
    while(ext&&stem.toLowerCase().endsWith(ext.toLowerCase()))stem=stem.slice(0,-ext.length).replace(/[\s.]+$/u,'');
    if(/^(?:CON|PRN|AUX|NUL|CONIN\$|CONOUT\$|(?:COM|LPT)[1-9¹²³])$/i.test(stem.split('.')[0].trimEnd()))stem='_'+stem;
    const text=new TextEncoder();
    if(text.encode(stem).length>180){
      let bytes=0,short='';
      for(const c of stem){
        bytes+=text.encode(c).length;
        if(bytes>180)break;
        short+=c;
      }
      stem=short.replace(/[\s.]+$/u,'');
    }
    return stem?stem+ext:e.file;
  }
  function catalog(state){
    const saved=layoutOf(state);
    const items=[...(saved?.items||[])],removed=[...(saved?.removed||[])],moves={...saved?.moves};
    const known=new Set([...items.map(f=>f.id),...removed]);
    for(const e of state.exports){
      if(!e.batch)continue;
      const id='batch:'+e.batch;
      if(known.has(id))continue;
      let name=e.batch,n=1;
      while([none,...items].some(f=>clean(f.name)===clean(name)))name=e.batch+' ('+(++n)+')';
      items.push({id,name});known.add(id);
    }
    return {...saved,items,removed,moves,titles:{...saved?.titles}};
  }
  function folderOf(index,e){
    const id=Object.hasOwn(index.moves,e.id)?index.moves[e.id]:'batch:'+e.batch;
    return index.items.find(f=>f.id===id)||none;
  }
  function titleError(index,id,value){
    const title=value.trim();
    if(!title||title.length>60)return '名称需为 1–60 个字符';
    if([none,...index.items].some(f=>f.id!==id&&clean(f.name)===clean(title)))return '名称已存在，请换一个';
    return '';
  }
  function suggestedName(){
    const used=new Set(catalog(db).items.map(f=>clean(f.name)));
    let title='新建文件夹',i=1;
    while(used.has(clean(title)))title='新建文件夹 '+(++i);
    return title;
  }
  function change(index,operation){
    const {kind,id,name,ids}=operation;
    if(kind==='renameFilm'){
      if(!db.exports.some(e=>e.id===id))throw Error('找不到这条成片');
      if(name)index.titles={...index.titles,[id]:name};
      else delete index.titles[id];
      return index;
    }
    if(kind==='create'||kind==='rename'){
      const title=name.trim();
      const error=titleError(index,id,title);
      if(error)throw Error(error);
      if(kind==='create')index.items.unshift({id,name:title});
      else index.items=index.items.map(f=>f.id===id?{id,name:title}:f);
    }
    if(kind==='remove'){
      index.items=index.items.filter(f=>f.id!==id);
      if(id.startsWith('batch:'))index.removed.push(id);
      for(const key in index.moves)if(index.moves[key]===id)index.moves[key]='';
    }
    if(ids?.length){
      if(id&&!index.items.some(f=>f.id===id))throw Error('找不到目标文件夹');
      for(const key of ids)index.moves[key]=id;
    }
    return index;
  }
  // The running v1 server only accepts roles and decisions. Keep a single compatibility
  // copy with the existing saved review metadata until the project server is upgraded.
  function payload(state){
    const layout=layoutOf(state);
    if(!layout)return {roles:state.roles};
    if(state.activeBundle){
      const roles=state.roles.map(r=>{if(!r.reviewFolders)return r;const {reviewFolders,...rest}=r;return rest});
      return {roles,reviewFolders:layout};
    }
    const host=state.roles.find(r=>r.reviewFolders)||state.roles[0];
    return {roles:state.roles.map(r=>r===host?{...r,reviewFolders:layout}:r)};
  }
  function reset(){active=null;selecting=false;selected.clear()}
  function subset(pool){
    const index=catalog(db);
    if(active!==null&&active!==''&&!index.items.some(x=>x.id===active))active=null;
    return active===null?pool:pool.filter(e=>folderOf(index,e).id===active);
  }
  function nameLookup(){const index=catalog(db);return e=>folderOf(index,e).name}
  async function commit(op,success){
    if(busy)return;
    let next;
    try{next=change(catalog(db),op)}catch(error){toast(error.message);return}
    const prev=db.reviewFolders;
    busy=true;
    const panel=dlg.open?dlg.querySelector('.folderDialog'):null;
    panel?.querySelectorAll('button:not(:disabled)').forEach(b=>{b.disabled=true;b.dataset.pendingFolder='1'});
    db.reviewFolders=next;
    try{
      save();await flush();
    }catch(error){
      if(prev)db.reviewFolders=prev;else delete db.reviewFolders;
      toast(error.message||'保存失败，修改已撤回');return;
    }finally{
      busy=false;
      panel?.querySelectorAll('[data-pending-folder]').forEach(b=>{b.disabled=false;delete b.dataset.pendingFolder});
    }
    if(op.kind==='remove'&&active===op.id)active=null;
    if(op.kind==='create')expanded=true;
    if(panel?.isConnected&&dlg.open)dlg.close();
    if(op.ids?.length||op.kind==='remove'){selecting=false;selected.clear()}
    if(tab==='library'&&$('folderRows')){
      repaint(op.kind==='renameFilm'?'title':'changed');
      if(op.kind==='create')$('folderRows').scrollTop=0;
    }
    toast(success);return true;
  }
  function show(title,body){
    $('finalVideo')?.pause();
    openReview(title,'<div class="folderDialog">'+body+'</div>');
    const back=$('cancelFolder');if(back)back.onclick=()=>dlg.close();
  }
  // Rename only the shelf entry. The player and the files keep their identities.
  let editor=null;
  const findRow=id=>all('#folderRows .folderRow').find(node=>node.dataset.destination===id);
  const findFilm=id=>all('#takeList [data-review-id]').find(node=>node.dataset.reviewId===id)?.parentElement;
  async function edit(folder,film=null){
    if(editor?.saving&&!(await editor.saving))return;
    if(tab!=='library'||!$('folderRows')||dlg.open||busy||film&&selecting)return;
    if(editor?.form.isConnected)editor.cancel();
    const row=film?findFilm(film.id):folder&&findRow(folder.id);
    if((film||folder)&&!row)return;
    if(!film){expanded=true;fold()}
    const shelf=$('folderRows'),id=film?.id||folder?.id||'user:'+crypto.randomUUID();
    const form=document.createElement('form');
    const title=film&&filmLabels(film),label=film?'成片名称':'文件夹名称';
    const initial=film?title.name:folder?.name||suggestedName();
    const limit=film?Math.max(100,initial.length):60;
    form.className='nameEditor '+(film?'filmEditor':'folderEditor');
    form.innerHTML='<div class="nameEntry">'+icon(film?'film':'folder')+
      '<input id="'+(film?'filmName':'folderName')+'" aria-label="'+label+'" maxlength="'+limit+'" autocomplete="off" spellcheck="false" aria-describedby="nameError" placeholder="'+label+'">'+
      '<button type="submit" aria-label="确认名称" title="保存 (Enter)">'+icon('check')+'</button>'+
      '<button type="button" class="cancelName" aria-label="取消命名" title="取消 (Esc)">'+icon('close')+'</button></div>'+
      '<small id="nameError" role="alert" hidden></small>'+
      (film?'<div class="editCaption"><span title="'+esc(film.file)+'">'+esc(film.file)+'</span>'+
       (title.alias?'<button type="button" class="resetTitle" title="恢复为「'+esc(title.auto)+'」">恢复原名</button>':'')+'</div>':'');
    if(row){row.hidden=true;row.before(form)}else{shelf.prepend(form);shelf.scrollTop=0}
    const input=form.querySelector('input'),error=form.querySelector('small');
    const anchor=row?.querySelector(film?'.takeRow':'.folderRename')||$('createFolder');
    input.defaultValue=initial;
    function previewName(){
      const caption=form.querySelector('.editCaption span');
      if(!caption)return;
      const name=exportName(film,input.value.trim());
      caption.textContent=caption.title='导出为 '+name;
    }
    previewName();
    const current={form,cancel,film};
    editor=current;
    function cancel(focus=false){
      if(row)row.hidden=false;
      form.remove();
      if(editor===current)editor=null;
      if(focus&&anchor.isConnected)anchor.focus({preventScroll:true});
    }
    function inputTitle(){
      let name=input.value.trim();
      if(film){
        const ext=film.file.slice(film.file.lastIndexOf('.')).toLowerCase();
        while(ext&&name.toLowerCase().endsWith(ext))name=name.slice(0,-ext.length).trim();
      }
      return name;
    }
    function validate(){
      const msg=film?(/[^\s.]/u.test(inputTitle())?'':'请输入成片名称'):titleError(catalog(db),id,input.value);
      error.textContent=msg;error.hidden=!msg;
      input.setAttribute('aria-invalid',String(!!msg));
      return !msg;
    }
    async function submit(implicit,reset=false){
      if(input.readOnly||busy)return;
      const name=reset?title.auto:inputTitle();
      if(!reset&&name===initial&&(implicit||folder||title?.alias)){
        cancel(!implicit);return true;
      }
      if(!reset&&!validate()){
        if(implicit){cancel();toast('未保存'+label+' · '+error.textContent)}
        else{input.focus();form.scrollIntoView({block:'nearest'})}
        return;
      }
      input.readOnly=true;
      const op=film?{kind:'renameFilm',id,name:reset?'':name}:{kind:folder?'rename':'create',id,name};
      current.saving=commit(op,film?(op.name?'成片已重命名':'已恢复原片名'):
        folder?'已重命名为「'+name+'」':'已新建「'+name+'」');
      const saved=await current.saving;
      if(!saved){current.saving=null;input.readOnly=false;return}
      if(editor===current)editor=null;
      if(!implicit&&tab==='library'){
        const button=film?findFilm(id)?.querySelector('.takeRow'):findRow(id)?.querySelector('.folderPick');
        button?.focus({preventScroll:true});
      }
      return true;
    }
    current.leave=()=>submit(true);
    form.onsubmit=ev=>{ev.preventDefault();submit(false)};
    form.querySelector('.cancelName').onclick=()=>{if(!input.readOnly)cancel(true)};
    const reset=form.querySelector('.resetTitle');
    if(reset)reset.onclick=()=>submit(false,true);
    form.onkeydown=ev=>{
      if(ev.isComposing||ev.keyCode===229)return;
      if(ev.key==='Escape'){ev.preventDefault();ev.stopPropagation();if(!input.readOnly)cancel(true)}
    };
    input.oninput=ev=>{previewName();if(!ev.isComposing&&!error.hidden)validate()};
    input.focus({preventScroll:true});input.select();form.scrollIntoView({block:'nearest'});
  }
  // Use click, not blur: clicking the tick or cancel must finish before redrawing the shelf.
  document.addEventListener('click',ev=>{
    if(!editor?.form.isConnected){editor=null;return}
    if(editor.form.contains(ev.target))return;
    // A direct click on export may itself be the click that saves the edited title.
    const action=ev.target.closest('#exportFinal,#copyFinalFile,#packs a');
    if(editor.film&&action){
      ev.preventDefault();ev.stopPropagation();
      const activeFilm=focusFinal;
      (editor.saving||editor.leave()).then(ok=>{
        if(ok&&action.isConnected&&focusFinal===activeFilm)action.click();
      });
    }else editor.leave();
  },true);
  function remove(folder){
    const index=catalog(db),id=folder.id,n=db.exports.filter(e=>folderOf(index,e).id===id).length;
    show('删除文件夹？','<p>「'+esc(folder.name)+'」'+(n?'中的 '+n+' 条成片将回到「未归类」。':'将从列表中移除。')+'视频文件、意见和审片状态都会保留。</p>'+
      '<div class="folderActions"><button id="cancelFolder">取消</button><button id="confirmRemove" class="dangerFill">删除文件夹</button></div>');
    $('cancelFolder').focus();
    $('confirmRemove').onclick=()=>commit({kind:'remove',id},'已删除文件夹，视频已保留');
  }
  function move(ids,id){
    const index=catalog(db),target=[none,...index.items].find(f=>f.id===id);
    if(!target||!ids.length)return;
    if(db.exports.filter(e=>ids.includes(e.id)).every(e=>folderOf(index,e).id===id))return toast('已在此文件夹中');
    commit({kind:'move',id,ids},'已将 '+ids.length+' 条成片移至「'+target.name+'」');
  }
  function moveMenu(ids){
    if(!ids.length)return;
    const index=catalog(db),dest=[...index.items,none],chosen=db.exports.filter(e=>ids.includes(e.id));
    const origins=new Set(chosen.map(e=>folderOf(index,e).id));
    show('移动到','<p>'+esc(chosen.length===1?filmName(chosen[0]):'已选择 '+chosen.length+' 条成片')+'</p><div class="moveTargets">'+dest.map((f,i)=>{
      const current=origins.size===1&&origins.has(f.id);
      return '<button data-target-folder="'+i+'" '+(current?'disabled':'')+'>'+icon(f.id?'folder':'inbox')+'<span>'+esc(f.name)+'</span>'+(current?icon('check'):'')+'</button>';
    }).join('')+'</div><form id="newDestination"><div>'+icon('newFolder')+
      '<input aria-label="新文件夹名称" placeholder="新文件夹名称" maxlength="60" autocomplete="off">'+
      '<button class="accent" disabled>新建并移入</button></div><small role="alert" hidden></small></form>');
    all('[data-target-folder]').forEach(b=>b.onclick=()=>move(ids,dest[b.dataset.targetFolder].id));
    const form=$('newDestination'),field=form.querySelector('input'),error=form.querySelector('small');
    const id='user:'+crypto.randomUUID();
    field.oninput=()=>{
      const msg=field.value.trim()?titleError(index,id,field.value):'';
      error.textContent=msg;error.hidden=!msg;
      form.querySelector('button').disabled=busy||!field.value.trim()||!!msg;
    };
    form.onsubmit=ev=>{
      ev.preventDefault();
      if(busy||titleError(index,id,field.value))return;
      commit({kind:'create',id,name:field.value,ids},'已将 '+ids.length+' 条成片移至「'+field.value.trim()+'」');
    };
  }
  function choice(e){
    if(selecting)return '<span class="markSelected">'+icon('check')+'</span>';
    const label=esc(filmName(e));
    const action=(value,cls,name,iconName)=>{
      const active=e.decision===value,tip=active?'恢复待审':name;
      return '<button type="button" class="'+cls+'" data-decision="'+value+'" aria-pressed="'+active+
       '" aria-label="'+tip+' · '+label+'" title="'+tip+'">'+icon(active&&value==='drop'?'back':iconName)+'</button>';
    };
    return '<span class="takeActions">'+action('keep','takeKeep','保留','check')+
      action('drop','takeDrop','弃用','close')+'</span>'+
      '<button type="button" class="takeMore" aria-haspopup="menu" aria-label="更多操作 · '+label+'">'+icon('moreFiles')+'</button>';
  }

  // A contextual action always belongs to the clicked film, even when another is playing.
  let dismiss=null;
  function closeMenu(){dismiss?.()}
  function openMenu(button,e,pointer){
    closeMenu();
    if(busy||selecting||!button.isConnected)return;
    const row=button.parentElement,menu=document.createElement('div');
    menu.id='takeMenu';
    menu.setAttribute('role','menu');
    menu.setAttribute('aria-label',filmName(e)+' 的操作');
    menu.innerHTML='<button type="button" role="menuitem" tabindex="-1">'+icon('folderPen')+'重命名成片<kbd>F2</kbd></button>'+
      '<button type="button" role="menuitem" tabindex="-1">'+icon('moveFolder')+'移动到文件夹</button>';
    document.body.append(menu);
    const items=[...menu.querySelectorAll('button')];
    const anchor=button.getBoundingClientRect();
    const offsetX=pointer?pointer.clientX-anchor.left:null,offsetY=pointer?pointer.clientY-anchor.top:null;
    const place=(at,size,limit)=>Math.max(6,Math.min(at,limit-size-6));
    function position(){
      const rect=button.getBoundingClientRect();
      const x=rect.left+(offsetX??rect.width/2),y=offsetY==null?rect.bottom:rect.top+offsetY;
      menu.style.left=place(x,menu.offsetWidth,innerWidth)+'px';
      menu.style.top=place(y,menu.offsetHeight,innerHeight)+'px';
    }
    position();
    row.classList.add('menuOpen');
    button.setAttribute('aria-expanded','true');
    const events=new AbortController(),opts={signal:events.signal,capture:true};
    dismiss=()=>{
      dismiss=null;
      events.abort();menu.remove();
      row.classList.remove('menuOpen');
      button.setAttribute('aria-expanded','false');
    };
    const outside=ev=>{if(!menu.contains(ev.target))closeMenu()};
    for(const event of ['pointerdown','contextmenu','focusin'])document.addEventListener(event,outside,opts);
    // Embedded browsers can resize or lose focus briefly while opening the menu.
    window.addEventListener('resize',position,opts);
    const list=$('takeList'),top=list.scrollTop;
    list.addEventListener('scroll',()=>{if(list.scrollTop!==top)closeMenu()},{signal:events.signal});
    window.addEventListener('keydown',ev=>{
      if(!menu.contains(ev.target))return;
      ev.stopPropagation();
      const key=ev.key;
      if(key==='Tab'||key==='Escape'){
        if(key==='Escape')ev.preventDefault();
        closeMenu();button.focus({preventScroll:true});return;
      }
      if(key==='F2'){ev.preventDefault();items[0].click();return}
      if(['ArrowDown','ArrowUp','Home','End'].includes(key)){
        ev.preventDefault();
        const i=items.indexOf(ev.target);
        items[key==='Home'?0:key==='End'?items.length-1:(i+(key==='ArrowDown'?1:-1)+items.length)%items.length].focus({preventScroll:true});
      }
    },opts);
    items[0].onclick=()=>{closeMenu();edit(null,e)};
    items[1].onclick=()=>{closeMenu();button.focus({preventScroll:true});moveMenu([e.id])};
    items[0].focus({preventScroll:true});
  }
  // Use pointer capture so the in-app browser need not initiate an OS file drag.
  function dragFrom(ev,button,e){
    if(ev.button!==0||ev.ctrlKey||!ev.isPrimary||ev.pointerType==='touch'||busy)return;
    const {pointerId,clientX:x,clientY:y}=ev,row=button.parentElement;
    const ids=selecting&&selected.has(e.id)?[...selected]:[e.id];
    let tag=null,over=null,frame=0,px=x,py=y;
    const hit=()=>document.elementFromPoint(px,py)?.closest('#folderRows .folderRow');
    function highlight(){
      const target=hit();
      if(over===target)return;
      over?.classList.remove('over');over=target;over?.classList.add('over');
      tag.classList.toggle('ready',!!over);
    }
    function scrollShelf(){
      if(!button.isConnected)return finish();
      const shelf=$('folderRows'),rect=shelf.getBoundingClientRect();
      if(px>=rect.left&&px<rect.right&&py>=rect.top&&py<rect.bottom){
        if(py<rect.top+11)shelf.scrollTop-=4;
        if(py>rect.bottom-11)shelf.scrollTop+=4;
      }
      highlight();
      frame=requestAnimationFrame(scrollShelf);
    }
    function track(event){
      if(event.pointerId!==pointerId)return;
      px=event.clientX;py=event.clientY;
      if(!tag){
        if(Math.hypot(px-x,py-y)<6)return;
        button.setPointerCapture(pointerId);
        row.classList.add('dragging');
        row.querySelector('video')?.remove();
        if(!expanded){expanded=true;fold()}
        tag=document.createElement('div');tag.className='folderFloat';
        tag.innerHTML=icon('moveFolder')+'移动 '+ids.length+' 条';
        document.body.appendChild(tag);
        frame=requestAnimationFrame(scrollShelf);
      }
      tag.style.transform='translate('+(px+12)+'px,'+(py+12)+'px)';
      highlight();
    }
    function cancel(event){if(event.key==='Escape'){event.stopPropagation();event.preventDefault();finish()}}
    function finish(event){
      if(event?.pointerId!==undefined&&event.pointerId!==pointerId)return;
      window.removeEventListener('pointermove',track,true);
      window.removeEventListener('pointerup',finish,true);
      window.removeEventListener('pointercancel',finish,true);
      window.removeEventListener('blur',finish);
      window.removeEventListener('keydown',cancel,true);
      button.removeEventListener('lostpointercapture',finish);
      if(!tag)return;
      cancelAnimationFrame(frame);
      over?.classList.remove('over');row.classList.remove('dragging');tag.remove();
      const suppress=event=>{event.preventDefault();event.stopImmediatePropagation()};
      button.addEventListener('click',suppress,true);
      setTimeout(()=>button.removeEventListener('click',suppress,true),0);
      if(button.hasPointerCapture(pointerId))button.releasePointerCapture(pointerId);
      if(event?.type==='pointerup'){
        px=event.clientX;py=event.clientY;
        const target=hit();
        if(target)move(ids,target.dataset.destination);
      }
    }
    window.addEventListener('pointermove',track,true);
    window.addEventListener('pointerup',finish,true);
    window.addEventListener('pointercancel',finish,true);
    window.addEventListener('blur',finish);
    window.addEventListener('keydown',cancel,true);
    button.addEventListener('lostpointercapture',finish);
  }
  function bindCard(button,e,play,decide){
    const row=button.parentElement;
    if(!selecting){
      row.querySelector('.takeKeep').onclick=()=>decide(e,'keep');
      row.querySelector('.takeDrop').onclick=()=>decide(e,'drop');
      row.querySelector('.takeMore').onclick=()=>openMenu(button,e);
      button.setAttribute('aria-haspopup','menu');
      button.setAttribute('aria-keyshortcuts','F2 Shift+F10');
      button.title+=' · 右键重命名或移动';
      row.oncontextmenu=ev=>{
        ev.preventDefault();
        openMenu(button,e,ev.clientX||ev.clientY?ev:null);
      };
      row.onkeydown=ev=>{
        if(ev.key==='F2'){ev.preventDefault();edit(null,e)}
        if(ev.key==='ContextMenu'||ev.shiftKey&&ev.key==='F10'){
          ev.preventDefault();openMenu(button,e);
        }
      };
    }
    button.onclick=()=>{
      if(!selecting)return play();
      if(selected.has(e.id))selected.delete(e.id);else selected.add(e.id);
      updateMarks();
    };
    button.onpointerdown=ev=>dragFrom(ev,button,e);
    row.ondragstart=ev=>ev.preventDefault();
  }
  // An already-running desktop server can refresh the UI before it gains
  // POST /api/bundle. In that case package only the selected local media.
  async function localBundle(items,includeManifest=false){
    const table=Uint32Array.from({length:256},(_,n)=>{
      for(let b=0;b<8;b++)n=(n>>>1)^((n&1)?0xedb88320:0);
      return n;
    });
    const le=(...fields)=>{
      const bytes=new Uint8Array(fields.reduce((n,x)=>n+(Array.isArray(x)?4:2),0));
      const buf=new DataView(bytes.buffer);
      let p=0;
      for(const x of fields){
        if(Array.isArray(x)){buf.setUint32(p,x[0],true);p+=4}
        else{buf.setUint16(p,x,true);p+=2}
      }
      return bytes;
    };
    const media=[],directory=[],seen=new Set();
    const limit=0xffffffff;
    const tooLarge=()=>Error('此批较大，请分批导出或重新启动本机工作台');
    let offset=0,dirSize=0;
    if(items.length>=65535)throw tooLarge();
    const now=new Date();
    const day=(now.getFullYear()-1980)<<9|(now.getMonth()+1)<<5|now.getDate();
    const time=now.getHours()<<11|now.getMinutes()<<5|now.getSeconds()>>1;
    const names=new Set(),manifest=['Studio Preview 成片打包清单',''];
    async function add(filename,data){
      const name=new TextEncoder().encode(filename);

      if(offset+data.size+30+name.length>=limit||name.length>65535)throw tooLarge();
      let crc=0xffffffff;
      const reader=data.stream().getReader();
      for(;;){
        const {done,value}=await reader.read();
        if(done)break;
        for(let i=0;i<value.length;i++)crc=table[(crc^value[i])&255]^(crc>>>8);
      }
      // ZIP STORE, UTF-8 names. Blob parts keep the video bytes intact.
      const common=le(20,0x800,0,time,day,[~crc],[data.size],[data.size],name.length,0);
      media.push(le([0x04034b50]),common,name,data);
      directory.push(le([0x02014b50],20),common,le(0,0,0,[0],[offset]),name);
      offset+=30+name.length+data.size;
      dirSize+=46+name.length;
    }
    for(const item of items){
      const {file}=item;
      if(!file||/[\\/]/.test(file)||seen.has(file))throw Error('所选文件名异常或重复');
      seen.add(file);
      const res=await fetch('/out/'+encodeURIComponent(file));
      if(!res.ok||!res.headers.get('content-type')?.startsWith('video/'))throw Error('未找到成片 '+file);
      const base=exportName(item);
      let name=base,n=1;
      while(names.has(clean(name)))name=base.replace(/(\.[^.]+)$/, ' ('+(++n)+')$1');
      names.add(clean(name));
      await add(name,await res.blob());
      if(includeManifest){
        const notes=(db.roles.find(r=>r.id===item.role)?.notes||[]).filter(n=>n.output===item.id&&!n.done);
        manifest.push('- '+name+' | '+item.name+' | '+(item.decision||'待审')+' | 待改意见 '+notes.length+(file===name?'':' | 原文件 '+file));
        for(const note of notes)manifest.push('    ['+(note.time||0)+'s] '+note.text);
      }
    }
    if(includeManifest)await add('manifest.txt',new Blob([manifest.join('\n')]));
    if(offset+dirSize+22>=limit)throw tooLarge();
    const end=le([0x06054b50],0,0,directory.length,directory.length,[dirSize],[offset],0);
    return new Blob([...media,...directory,end],{type:'application/zip'});
  }
  async function exportGroup(scope){
    if(exporting)return toast('正在打包，请稍候');
    const items=db.exports.filter(e=>scope==='archive'||(scope==='keep'?e.decision==='keep':e.decision!=='drop'));
    if(!items.length)return toast('没有可打包的成片');
    exporting=items.length;
    try{
      const link=document.createElement('a');
      link.download='Studio-'+scope+'.zip';
      link.href=URL.createObjectURL(await localBundle(items,true));
      document.body.append(link);link.click();link.remove();
      setTimeout(()=>URL.revokeObjectURL(link.href),30000);
    }catch(err){toast(err.message||'打包失败')}finally{exporting=0}
  }
  async function exportSelected(visible){
    if(exporting||!selected.size)return;
    const ids=visible.filter(e=>selected.has(e.id)).map(e=>e.id);
    if(!ids.length||ids.length!==selected.size)return toast('所选成片已变化，请重新选择');
    exporting=ids.length;
    updateMarks();
    try{
      const link=document.createElement('a');
      link.download='Studio-selected-'+ids.length+'.zip';
      if(db.selectedBundle&&(db.namedExports||!visible.some(e=>selected.has(e.id)&&filmLabels(e).alias))){
        const response=await fetch('/api/bundle',{
          method:'POST',headers:{'Content-Type':'application/json','X-Studio':db.token},
          body:JSON.stringify({ids})
        });
        if(!response.ok||response.headers.get('content-type')!=='application/zip'){
          const info=await response.json().catch(()=>null);
          throw Error(info?.error||'打包失败，请刷新工作台后重试');
        }
        link.download=response.headers.get('content-disposition')?.match(/filename="([\w-]+\.zip)"/)?.[1]||link.download;
        link.href=URL.createObjectURL(await response.blob());
      }else{
        link.href=URL.createObjectURL(await localBundle(visible.filter(e=>selected.has(e.id))));
      }
      link.hidden=true;
      document.body.append(link);
      link.click();
      link.remove();
      setTimeout(()=>URL.revokeObjectURL(link.href),30000);
      toast('已请求下载 '+ids.length+' 条成片，合并为一个 ZIP');
    }catch(error){
      toast(error.message||'导出失败，请重试');
    }finally{
      exporting=0;
      if($('bulkExport'))updateMarks();
    }
  }
  function updateMarks(){
    const rows=all('#takeList [data-review-id]');
    for(const b of rows){
      const on=selected.has(b.dataset.reviewId);
      b.parentElement.classList.toggle('marked',on);
      if(selecting)b.setAttribute('aria-pressed',String(on));else b.removeAttribute('aria-pressed');
    }
    if(!selecting)return;
    const full=rows.length>0&&selected.size===rows.length;
    $('bulkAll').textContent=full?'取消全选':'全选';
    $('bulkAll').title=(full?'取消选择':'全选')+'当前列表的 '+rows.length+' 条成片';
    $('bulkAll').disabled=!rows.length;
    $('bulkMove').disabled=!selected.size;
    $('bulkMove').title='移动已选的 '+selected.size+' 条成片';
    const button=$('bulkExport');
    button.disabled=!selected.size||!!exporting;
    button.textContent=exporting?'打包中 '+exporting:'导出已选 '+selected.size;
    button.title='当前列表已选 '+selected.size+' / '+rows.length+' 条，只打包所选视频，不含意见';
  }
  function fold(){
    $('folderRows').hidden=!expanded;
    $('folderToggle').setAttribute('aria-expanded',String(expanded));
  }
  function render(pool,visible,refresh){
    repaint=refresh;
    const index=catalog(db),rows=[...index.items,none],counts=new Map();
    for(const e of pool){
      const key=folderOf(index,e).id;
      counts.set(key,(counts.get(key)||0)+1);
    }
    const current=rows.find(f=>f.id===active);
    $('folderRows').innerHTML=rows.map((f,i)=>
      '<div class="folderRow"><button class="folderPick" data-folder-row="'+i+'" aria-pressed="'+(active===f.id)+'" title="'+esc(f.name)+'">'+
      icon(f.id?'folder':'inbox')+'<span>'+esc(f.name)+'</span><small>'+(counts.get(f.id)||0)+'</small></button>'+
      (f.id?'<div class="folderOps"><button type="button" class="folderRename" title="重命名 (F2)" aria-label="重命名文件夹 · '+esc(f.name)+'">'+icon('folderPen')+'</button>'+
      '<button type="button" class="folderDelete" title="删除文件夹" aria-label="删除文件夹 · '+esc(f.name)+'">'+icon('trash')+'</button></div>':'')+'</div>'
    ).join('');
    $('folderToggle').innerHTML=icon('chev')+'文件夹 <small>'+index.items.length+'</small>';
    $('folderToggle').onclick=()=>{expanded=!expanded;fold()};
    $('createFolder').onclick=()=>edit(null);
    fold();
    all('#folderRows .folderRow').forEach((row,i)=>{
      const f=rows[i];
      row.querySelector('.folderPick').onclick=()=>{
        active=active===f.id?null:f.id;
        refresh('filter');
        findRow(f.id)?.querySelector('.folderPick')?.focus({preventScroll:true});
      };
      if(f.id){
        row.querySelector('.folderRename').onclick=()=>edit(f);
        row.querySelector('.folderDelete').onclick=()=>remove(f);
        row.onkeydown=ev=>{
          if(ev.key==='F2'){ev.preventDefault();edit(f)}
        };
      }
      row.dataset.destination=f.id;
    });
    const ids=new Set(visible.map(e=>e.id));
    for(const key of selected)if(!ids.has(key))selected.delete(key);
    $('takeTools').innerHTML=selecting?
      '<button id="bulkAll">全选</button><button id="bulkMove">移动</button>'+
      '<button id="bulkExport" aria-live="polite" disabled>导出已选 0</button>'+
      '<button id="bulkExit" title="退出多选 (Esc)" aria-label="退出多选">'+icon('close')+'</button>':
      '<b>成片</b><small>'+visible.length+'</small>'+
      (current?'<button id="clearFolder" title="清除文件夹筛选 · '+esc(current.name)+'" aria-label="清除文件夹筛选"><span class="scopeName">'+esc(current.name)+'</span><span class="scopeClear">清除筛选</span>'+icon('close')+'</button>':'');
    if(current&&!selecting)$('clearFolder').onclick=()=>{active=null;refresh('filter')};
    if(selecting){
      $('bulkAll').onclick=()=>{if(selected.size===visible.length)selected.clear();else ids.forEach(id=>selected.add(id));updateMarks()};
      $('bulkExit').onclick=()=>{selecting=false;selected.clear();refresh('tools');$('packMenu').querySelector('summary').focus({preventScroll:true})};
      $('bulkMove').onclick=()=>moveMenu([...selected]);
      $('bulkExport').onclick=()=>exportSelected(visible);
    }else{
      $('multiStart').disabled=!visible.length;
      $('multiStart').onclick=()=>{
        $('packMenu').open=false;
        selecting=true;refresh('tools');$('bulkAll')?.focus({preventScroll:true});
      };
    }
    updateMarks();
  }
  return {payload,subset,render,choice,bindCard,closeMenu,reset,nameLookup,filmLabels,filmName,exportName,exportGroup,
    clearSelection(){selected.clear();selecting=false},
    get selecting(){return selecting}};
})();
