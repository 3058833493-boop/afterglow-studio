'use strict';
const ReviewPair=(()=>{
  let desk=null;

  // The export owns the timeline, all playback controls and the only audible track.
  function align(main,other){
    const s=desk?.stream;
    if(!s||s.video!==other||!s.ready)return;
    const at=main.currentTime;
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

  function install(e,stage,video,play,draw,syncPanels){
    desk?.dispose();
    const root=stage.parentElement,frame=video.closest('.deskVideo');
    const media=frame.parentElement,title=frame.querySelector('#compareTitle');
    const toolbar=stage.querySelector('#compareFilms');
    toolbar.setAttribute('aria-keyshortcuts','C');
    const ref=ReviewRefMatch.resolve(db,e);
    const chosen=ref.options.find(x=>x.file===ref.selected);
    const listeners=new AbortController(),signal=listeners.signal;
    const state={stream:null,dispose,close,showReference,refreshNames};
    let gesture=null;
    desk=state;
    function refreshNames(){
      if(!title.hidden)title.title=title.textContent='成片 · '+ReviewFolders.filmName(e);
    }
    function paint(){
      const active=!!state.stream;
      const caption=!chosen?'未绑定参考片':active?'退出对比':'对比参考片';
      const tip=chosen?'参考片 · '+chosen.label+'\n单击并排对比，按住暂看 (C) · 声音沿用成片':'未绑定参考片';
      toolbar.disabled=!chosen;
      toolbar.title=tip;
      toolbar.parentElement.title=tip;
      toolbar.setAttribute('aria-pressed',String(active));
      toolbar.setAttribute('aria-label',caption);
      toolbar.innerHTML=icon(active?'close':'compare')+'<span>'+caption+'</span>';
    }
    function release(replacing=false){
      const s=state.stream;
      if(!s)return;
      state.stream=null;
      clearTimeout(s.timeout);
      s.video.pause();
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
    function show(){
      if(!chosen||!stage.isConnected)return;
      window.dispatchEvent(new Event('studio:compare-start'));
      release(true);
      root.dataset.pane='';
      // Leave the primary player mounted to preserve its exact playback position.
      const peer=document.createElement('div');
      peer.className='deskVideo pairPeer';
      const head=document.createElement('div');
      head.className='pairHead';
      const label=document.createElement('div');
      label.className='pairLabel';
      label.title='参考片 · '+chosen.label;
      label.innerHTML='<b>参考片</b><span></span>';
      label.querySelector('span').textContent=chosen.label;
      const other=document.createElement('video');
      other.id='compareVideo';
      other.onclick=play;
      other.playsInline=other.muted=other.defaultMuted=true;
      other.preload='auto';
      other.setAttribute('aria-label',label.title);
      const tag=document.createElement('button');
      tag.type='button';tag.className='pairTag';tag.onclick=close;
      tag.title='退出对比 (Esc)';
      tag.setAttribute('aria-label','关闭右侧视频');
      tag.innerHTML=icon('close');
      head.append(label,tag);
      peer.append(head,other);
      title.textContent='成片 · '+ReviewFolders.filmName(e);
      title.title=title.textContent;
      title.hidden=false;
      media.classList.add('paired');
      media.append(peer);
      syncPanels();
      const s=state.stream={peer,video:other,ready:false,fail};
      const live=()=>state.stream===s&&stage.isConnected;
      function fail(){
        if(!live())return;
        close();
        toast('已绑定的参考片无法播放，请核对原始文件。');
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
      other.src='/media/'+encodeURIComponent(chosen.file);
      paint();
      draw();
    }
    function showReference(file){
      if(!chosen||file!==chosen.file||!stage.isConnected)return false;
      if(!state.stream)show();
      return true;
    }
    function toggle(){
      if(!chosen)return;
      if(state.stream){release();paint()}else show();
    }

    // A quick tap latches the view. A sustained press is momentary in either direction.
    function begin(id){
      if(!chosen||gesture||!stage.isConnected)return;
      gesture={id,started:performance.now(),before:!!state.stream};
      toggle();
    }
    function finish(id,cancel=false){
      if(gesture?.id!==id)return;
      const {before,started}=gesture;
      gesture=null;
      if(cancel||performance.now()-started>=240){
        if(before)show();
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
      if(!chosen||ev.key.toLowerCase()!=='c'||ev.ctrlKey||ev.metaKey||ev.altKey||ev.isComposing||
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
    paint();
    return dispose;
  }
  return {install,align,refreshNames:()=>desk?.refreshNames(),close:()=>desk?.close(),showReference:file=>desk?.showReference(file)||false};
})();
