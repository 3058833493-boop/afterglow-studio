'use strict';
const ReviewPair=(()=>{
  let desk=null;

  // The export owns the timeline, all playback controls and the only audible track.
  function align(main,other){
    const s=desk?.stream;
    if(!s||s.video!==other||!s.ready)return;
    const at=main.currentTime+s.item.start;
    const limit=Math.max(0,other.duration-.001);
    const target=Math.min(limit,Math.max(0,at));
    const still=main.paused||main.seeking||main.readyState<3||at>=limit;
    if(still&&!other.paused)other.pause();
    if(other.playbackRate!==main.playbackRate)other.playbackRate=main.playbackRate;
    if(other.seeking)return;
    if(Math.abs(other.currentTime-target)>(still?.006:.085)){
      other.currentTime=target;
      return;
    }
    if(!still&&other.paused&&!s.starting){
      s.starting=true;
      other.play().catch(err=>{
        if(desk?.stream===s&&err.name!=='AbortError')s.fail();
      }).finally(()=>{s.starting=false});
    }
  }

  function sources(e,owner){
    const ref=ReviewRefMatch.resolve(db,e);
    const refs=ref.options.map(x=>({...x,kind:'ref',name:'参考片',start:0}));
    const raw=owner.clips.filter(c=>c.file).map(c=>{
      const linked=c.id===e.clip;
      return {file:c.file,label:clipTag(owner,c.id),kind:'raw',name:linked?'本版底片':'其他底片',
        linked,start:linked?(e.settings?.sourceRangeFrames?.[0]||0)/(c.meta?.fps||e.meta.fps):0};
    });
    const related=(a,b)=>[a.settings?.parentExport,a.settings?.versionOf,a.parentExport,a.versionOf].includes(b.id);
    const rank=x=>related(e,x)||related(x,e)?0:x.clip&&x.clip===e.clip?1:2;
    const previous=db.exports.filter(x=>x.role===e.role&&x.id!==e.id&&x.decision!=='drop')
      .sort((a,b)=>rank(a)-rank(b)||b.at-a.at)
      .map(x=>({film:x,file:x.file,label:ReviewFolders.filmName(x)+' · '+finalTag(x),kind:'history',name:'历史版本',start:0}));
    const preferred=refs.find(x=>x.file===ref.selected)||raw.find(x=>x.linked);
    return {preferred,options:[...refs,...raw,...previous]};
  }

  function install(e,stage,video,play,draw,syncPanels){
    desk?.dispose();
    const root=stage.parentElement,frame=video.closest('.deskVideo');
    const media=frame.parentElement,title=frame.querySelector('#compareTitle');
    const toolbar=stage.querySelector('#compareFilms');
    toolbar.setAttribute('aria-keyshortcuts','C');
    const owner=db.roles.find(o=>o.id===e.role);
    const {options,preferred}=sources(e,owner);
    let chosen=preferred,bound=ReviewRefMatch.resolve(db,e).selected,busy=false,gesture=null;
    const listeners=new AbortController(),signal=listeners.signal;
    const state={stream:null,dispose,close,showReference};
    desk=state;
    const more=stage.querySelector('.pairMore'),select=more.querySelector('select');
    const actions=stage.querySelector('.pairActions');
    const bind=actions.querySelector('#pairBind'),restore=actions.querySelector('#pairRestore');
    select.add(new Option('选择对比来源',''));
    select.options[0].disabled=true;
    for(const [kind,title] of [['ref','参考片'],['raw','人物原片'],['history','历史版本']]){
      const group=document.createElement('optgroup');
      group.label=title;
      options.forEach((item,index)=>{
        if(item.kind!==kind)return;
        const prefix=item.kind==='raw'?item.name+' · ':item.kind==='ref'&&item.file===bound?'本版参考 · ':'';
        group.append(new Option(prefix+(item.label||item.file),String(index)));
      });
      if(group.children.length)select.append(group);
    }

    state.refreshNames=()=>{
      if(!title.hidden)title.title=title.textContent='成片 · '+ReviewFolders.filmName(e);
      options.forEach((item,i)=>{
        if(!item.film)return;
        item.label=ReviewFolders.filmName(item.film)+' · '+finalTag(item.film);
        const entry=select.querySelector('option[value="'+i+'"]');
        if(entry)entry.textContent=item.label;
        if(state.stream?.item===item){
          const picker=select.parentElement;
          picker.querySelector('span').textContent=item.label;
          picker.title=item.name+' · '+item.label+' · 切换来源';
          state.stream.video.setAttribute('aria-label',item.name+' · '+item.label);
        }
      });
      paint();
    };
    function paint(){
      const active=!!state.stream;
      const caption=active?'退出对比':!chosen?'选择对比来源':
        chosen.kind==='ref'?'对比参考片':chosen.kind==='raw'?'对比底片':'对比版本';
      const tip=(chosen?chosen.name+' · '+chosen.label+'\n':'')+'单击切换并排对比，按住暂看 (C) · 声音沿用成片';
      toolbar.disabled=!options.length;
      toolbar.title=options.length?tip:'本版暂无可用的参考片或底片';
      toolbar.setAttribute('aria-pressed',String(active));
      toolbar.setAttribute('aria-label',caption);
      toolbar.innerHTML=icon(active?'close':'compare')+'<span>'+caption+'</span>';
      select.value=chosen?String(options.indexOf(chosen)):'';
      select.setAttribute('aria-label',active?'切换右侧视频':'选择对比来源');
      select.title=select.getAttribute('aria-label')+(chosen?' · '+chosen.label:'');
      more.hidden=active||options.length<2&&!!chosen||!options.length;
      bind.hidden=!active||chosen?.kind!=='ref'||chosen.file===bound;
      restore.hidden=!active||!owner.referenceByExport?.[e.id];
      bind.disabled=busy||!state.stream?.ready;
      restore.disabled=busy;
      actions.hidden=bind.hidden&&restore.hidden;
    }
    function release(replacing=false){
      const s=state.stream;
      if(!s)return;
      state.stream=null;
      clearTimeout(s.timeout);
      s.video.pause();
      more.append(select);
      s.peer.remove();
      media.classList.remove('paired');
      title.hidden=true;
      title.textContent='';
      if(!replacing)syncPanels();
      s.video.removeAttribute('src');
      s.video.load();
    }
    function close(){
      gesture=null;
      release();
      paint();
    }
    function dispose(){
      listeners.abort();
      gesture=null;
      release();
      if(desk===state)desk=null;
    }
    function show(item){
      if(!item){
        if(!options.length)return;
        try{select.showPicker()}catch{select.focus()}
        return;
      }
      window.dispatchEvent(new Event('studio:compare-start'));
      release(true);
      chosen=item;
      root.dataset.pane='';
      // Leave the primary player mounted so a source change never resets its timeline.
      const peer=document.createElement('div');
      peer.className='deskVideo pairPeer';
      const head=document.createElement('div');
      head.className='pairHead';
      const picker=document.createElement('label');
      picker.title=item.name+' · '+item.label+' · 切换来源';
      picker.innerHTML='<b></b><span></span>'+icon('chev');
      picker.querySelector('b').textContent=item.name;
      picker.querySelector('span').textContent=item.label||item.file;
      // Keep just one picker. It travels with the reference while comparing.
      picker.append(select);
      const other=document.createElement('video');
      other.id='compareVideo';
      other.onclick=play;
      other.playsInline=other.muted=other.defaultMuted=true;
      other.preload='auto';
      other.setAttribute('aria-label',item.name+' · '+item.label);
      const tag=document.createElement('button');
      tag.type='button';tag.className='pairTag';tag.onclick=close;
      tag.title='退出对比 (Esc)';
      tag.setAttribute('aria-label','关闭右侧视频');
      tag.innerHTML=icon('close');
      head.append(picker,tag);
      peer.append(head,other);
      title.textContent='成片 · '+ReviewFolders.filmName(e);
      title.title=title.textContent;
      title.hidden=false;
      media.classList.add('paired');
      media.append(peer);
      syncPanels();
      const s=state.stream={item,peer,video:other,ready:false,fail};
      const live=()=>state.stream===s&&stage.isConnected;
      function fail(){
        if(!live())return;
        close();
        toast(item.name+'无法播放，已返回成片。可从对比按钮旁切换来源。');
      }
      function frameReady(){
        if(!live()||!s.ready)return;
        align(video,other);
        if(other.seeking||other.readyState<2)return;
        clearTimeout(s.timeout);
        peer.classList.add('ready');
      }
      s.timeout=setTimeout(fail,10000);
      other.onerror=fail;
      other.onloadedmetadata=()=>{
        if(!live())return;
        if(!Number.isFinite(other.duration)||other.duration<=0||!other.videoWidth)return fail();
        s.ready=true;
        paint();
        frameReady();
      };
      other.onloadeddata=other.onseeked=other.oncanplay=frameReady;
      other.src=(item.kind==='history'?'/out/':'/media/')+encodeURIComponent(item.file);
      paint();
      draw();
    }
    function showReference(file){
      const item=options.find(x=>x.kind==='ref'&&x.file===file);
      if(!item||!stage.isConnected)return false;
      show(item);
      return true;
    }
    function toggle(){
      if(state.stream){release();paint()}else show(chosen);
    }

    // A quick tap latches the view. A sustained press is momentary in either direction.
    function begin(id){
      if(gesture||!stage.isConnected)return;
      gesture={id,started:performance.now(),before:state.stream?.item};
      toggle();
    }
    function finish(id,cancel=false){
      if(gesture?.id!==id)return;
      const {before,started}=gesture;
      gesture=null;
      if(cancel||performance.now()-started>=240){
        if(before)show(before);
        else close();
      }
    }
    toolbar.addEventListener('pointerdown',ev=>{
      if(ev.button!==0||!ev.isPrimary)return;
      toolbar.setPointerCapture(ev.pointerId);
      begin(ev.pointerId);
    },{signal});
    toolbar.addEventListener('pointerup',ev=>finish(ev.pointerId),{signal});
    for(const event of ['lostpointercapture','pointercancel']){
      toolbar.addEventListener(event,ev=>finish(ev.pointerId,true),{signal});
    }
    toolbar.addEventListener('contextmenu',ev=>ev.preventDefault(),{signal});
    toolbar.addEventListener('click',ev=>{if(ev.detail===0){gesture=null;toggle()}},{signal});
    document.addEventListener('keydown',ev=>{
      if(ev.key.toLowerCase()!=='c'||ev.ctrlKey||ev.metaKey||ev.altKey||ev.isComposing||
         ev.target.matches('textarea,input:not([type=range]),select,[contenteditable=true]')||
         tab!=='library'||!stage.isConnected||root.classList.contains('noMatches')||
         document.querySelector('dialog[open]'))return;
      ev.preventDefault();ev.stopPropagation();
      if(!ev.repeat)begin('key');
    },{capture:true,signal});
    document.addEventListener('keyup',ev=>{if(ev.key.toLowerCase()==='c')finish('key')},{signal});
    const cancel=()=>{if(gesture)finish(gesture.id,true)};
    window.addEventListener('blur',cancel,{signal});
    document.addEventListener('visibilitychange',()=>{if(document.hidden)cancel()},{signal});
    select.onchange=()=>{
      gesture=null;
      if(select.value!==''){
        show(options[Number(select.value)]);
        toolbar.focus({preventScroll:true});
      }
    };

    async function setReference(reset){
      if(busy||(!reset&&(!state.stream?.ready||chosen?.kind!=='ref')))return;
      const previous=owner.referenceByExport,updated={...previous};
      if(reset)delete updated[e.id];else updated[e.id]=chosen.file;
      busy=true;paint();owner.referenceByExport=updated;
      save();
      try{await flush()}
      catch{
        if(previous)owner.referenceByExport=previous;else delete owner.referenceByExport;
        return;
      }finally{busy=false;paint()}
      if(!stage.isConnected)return;
      bound=ReviewRefMatch.resolve(db,e).selected;
      options.forEach((x,i)=>{
        if(x.kind!=='ref')return;
        const label=(x.file===bound?'本版参考 · ':'')+(x.label||x.file);
        select.options[i+1].text=label;
      });
      const audit=root.querySelector('[data-film-reference]');
      if(audit)renderAuditReference(audit,e);
      if(reset){
        chosen=options.find(x=>x.kind==='ref'&&x.file===bound)||options.find(x=>x.linked);
        if(chosen&&state.stream)show(chosen);else close();
      }
      paint();
      toast(reset?'已恢复原参考':'已设为本版参考');
    }
    bind.onclick=()=>setReference(false);
    restore.onclick=()=>setReference(true);
    paint();
    return dispose;
  }
  return {install,align,refreshNames:()=>desk?.refreshNames(),close:()=>desk?.close(),showReference:file=>desk?.showReference(file)||false};
})();
