'use strict';
const ReviewMoments=(()=>{
  // The player is replaced on film changes, but its notes can refresh independently.
  const bindings=new WeakMap();
  const read=key=>{try{return JSON.parse(sessionStorage.getItem(key))}catch{return null}};
  function remember(key,value){
    try{if(value)sessionStorage.setItem(key,JSON.stringify(value));else sessionStorage.removeItem(key)}catch{}
  }
  function attach(e,owner,items,qi,qs){
    const stage=$('deskPlayer'),v=$('finalVideo');
    if(!stage||!v||!qi||!qs)return;
    bindings.get(stage)?.abort();
    const controller=new AbortController();
    bindings.set(stage,controller);
    stage.querySelector('#momentOpen')?.remove();
    stage.querySelector('#momentEditor')?.remove();
    stage.querySelector('.transportRow').firstElementChild.insertAdjacentHTML('afterend',`
      <button id="momentOpen" class="accent" aria-expanded="false" aria-controls="momentEditor"
        title="在当前时间提意见 (M)" aria-keyshortcuts="M">${icon('addnote')}提意见</button>`);
    stage.querySelector('.transport').insertAdjacentHTML('afterbegin',`
      <section id="momentEditor" aria-label="时间点意见" hidden>
        <div class="momentAnchor">
          <button id="momentJump" title="回到意见时间点">${icon('clock')}<span id="momentTime"></span></button>
          <button id="momentMove" hidden>改到当前帧</button>
          <button id="momentNext" title="下一条同时间意见" hidden></button>
        </div>
        <textarea rows="2" id="momentText" aria-label="时间点修改意见" placeholder="写下这一刻要改的地方…" maxlength="2400"></textarea>
        <button class="accent" id="momentSave" title="保存 (⌘/Ctrl + Enter)">保存意见</button>
        <button id="momentClose" title="收起 (Esc)" aria-label="收起意见">${icon('close')}</button>
      </section>`);
    const open=$('momentOpen'),editor=$('momentEditor'),text=$('momentText');
    const jump=$('momentJump'),stamp=$('momentTime'),move=$('momentMove'),next=$('momentNext');
    const submit=$('momentSave'),close=$('momentClose'),clock=$('quickTime');
    const key='studio-feedback-final-'+e.id;
    const editKey=n=>key+'-edit-'+(n.id||n.created);
    const now=()=>+v.currentTime.toFixed(3);
    const stampAt=t=>Math.max(0,Math.min(e.meta.duration,+t||0));
    const saved=read(key);
    let editing=null,time=0;
    if(qi.value&&saved?.time!=null)qi.dataset.lockedTime=String(stampAt(saved.time));

    function update(){
      if(clock)clock.textContent=fmt(Number(qi.dataset.lockedTime??v.currentTime));
      if(!editor.hidden){
        stamp.textContent=fmt(time);
        move.hidden=Math.abs(time-now())<.5/e.meta.fps;
        submit.disabled=!text.value.trim()||text.readOnly;
      }
    }
    for(const event of ['timeupdate','seeking','seeked','pause']){
      v.addEventListener(event,update,{signal:controller.signal});
    }
    function seek(){
      v.pause();v.currentTime=time;update();
    }
    function storeNew(){
      if(qi.value)remember(key,{time:Number(qi.dataset.lockedTime),text:qi.value});
      else remember(key,null);
    }
    // A new comment has one draft shared by both composers. Edits have their own
    // draft per note, so selecting a pin cannot clobber a pending new comment.
    function changed(){
      if(editing){
        const dirty=text.value!==editing.text||time!==editing.time;
        remember(editKey(editing),dirty?{time,text:text.value,base:editing.text,at:editing.time}:null);
      }else{
        qi.value=text.value;qi.dataset.lockedTime=String(time);storeNew();
      }
      update();
    }
    qi.onfocus=()=>{
      v.pause();
      if(editor.hidden&&!qi.value)qi.dataset.lockedTime=String(now());
      update();
    };
    qi.oninput=()=>{
      v.pause();
      qi.dataset.lockedTime??=String(now());
      if(!editor.hidden&&!editing){text.value=qi.value;time=+qi.dataset.lockedTime}
      else if(!qi.value)delete qi.dataset.lockedTime;
      storeNew();update();
    };
    function show(n=null){
      if(text.readOnly||qs.disabled)return;
      if($('library').dataset.pane)$('deskShade').click();
      v.pause();editing=n;
      if(n){
        const draft=read(editKey(n));
        const resume=draft&&draft.base===n.text&&draft.at===n.time;
        time=stampAt(resume?draft.time:n.time);
        text.value=resume?draft.text:n.text;
        const group=items.filter(item=>item.time===n.time);
        const i=group.indexOf(n);
        next.hidden=group.length<2;
        next.textContent=(i+1)+' / '+group.length;
        next.onclick=()=>show(group[(i+1)%group.length]);
      }else{
        time=qi.value?stampAt(qi.dataset.lockedTime??now()):now();
        text.value=qi.value;qi.dataset.lockedTime=String(time);
        next.hidden=true;
      }
      submit.textContent=n?'保存修改':'保存意见';
      editor.hidden=false;open.setAttribute('aria-expanded','true');
      seek();text.focus({preventScroll:true});text.setSelectionRange(text.value.length,text.value.length);
    }
    close.onclick=()=>{
      if(text.readOnly)return;
      editor.hidden=true;editing=null;
      if(!qi.value)delete qi.dataset.lockedTime;
      open.setAttribute('aria-expanded','false');open.focus({preventScroll:true});update();
    };
    open.onclick=()=>editor.hidden||editing?show():close.click();
    text.oninput=changed;
    text.onfocus=()=>v.pause();
    jump.onclick=seek;
    move.onclick=()=>{v.pause();time=now();changed();text.focus({preventScroll:true})};
    for(const selector of ['#deskPins .notePin','#filmNotes [data-film-time]']){
      all(selector).forEach((button,i)=>{
        if(items[i])button.onclick=()=>show(items[i]);
      });
    }
    submit.onclick=async()=>{
      const value=text.value.trim();
      if(!value||text.readOnly||qs.disabled)return;
      v.pause();text.readOnly=qi.readOnly=true;submit.disabled=move.disabled=next.disabled=true;
      try{
        if(!editing){
          changed();await qs.onclick();return;
        }
        const n=editing,prev={...n};
        if(!owner.notes.includes(n)||n.done||n.output!==e.id)return toast('意见状态已更新，请重新打开');
        const dept=n.endingRequest?'tail':value===n.text?n.dept:grouping(value);
        if(n.text!==value||n.time!==time){
          if(!ReviewHandoff.canReopen(owner,n))return;
          ReviewHandoff.renew(n);
        }
        Object.assign(n,{text:value,time,dept});save();
        try{await flush()}catch{delete n.receiptVersion;Object.assign(n,prev);return}
        remember(editKey(n),null);noteBadge();
        if(editor.isConnected)refreshFilmNotes();
        toast('已修改 '+fmt(time)+' 的意见');
      }finally{
        text.readOnly=qi.readOnly=false;move.disabled=next.disabled=false;update();
      }
    };
    text.onkeydown=ev=>{
      if(!ev.isComposing&&(ev.metaKey||ev.ctrlKey)&&ev.key==='Enter'){ev.preventDefault();submit.click()}
    };
    update();
  }
  document.addEventListener('keydown',ev=>{
    if(tab!=='library'||ev.isComposing||ev.metaKey||ev.ctrlKey||ev.altKey||
       !$('momentOpen')||$('library').classList.contains('noMatches')||document.querySelector('dialog[open]'))return;
    const isField=ev.target.matches('textarea,input:not([type="range"]),select,[contenteditable="true"]');
    let control;
    if(ev.key.toLowerCase()==='m'&&!isField)control=$('momentOpen');
    if(ev.key==='Escape'&&!$('momentEditor').hidden&&!$('library').dataset.pane&&
        (!isField||ev.target.id==='momentText'))control=$('momentClose');
    if(control){ev.preventDefault();ev.stopImmediatePropagation();if(!ev.repeat)control.click()}
  },true);
  return {attach};
})();
