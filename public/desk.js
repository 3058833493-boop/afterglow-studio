'use strict';
const ReviewDesk=(()=>{
  Object.assign(icons,{
    left:'M15 5l-7 7 7 7',panelLeft:'M4 4h16a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1zM9 4v16M15 9l-3 3 3 3',
    panelRight:'M4 4h16a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1zM15 4v16M9 9l3 3-3 3',
    listInfo:'M4 4h16v16H4zM8 9h8M8 13h5',
    openLeft:'M4 4h16a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1zM9 4v16M13 9l3 3-3 3',
    openRight:'M4 4h16a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1zM15 4v16M11 9l-3 3 3 3',
    focus:'M3 9V4h6m6 0h6v5M3 15v5h6m6 0h6v-5',fold:'M3 9h6V3m6 0v6h6M3 15h6v6m6 0v-6h6',
    stepBack:'M5 5v14M19 5 9 12l10 7z', stepNext:'M19 5v14M5 5l10 7-10 7z',
    full:'M3 9V4h5m8 0h5v5M3 15v5h5m8 0h5v-5',chev:'M6 9l6 6 6-6',
    moreFiles:'M5 12h.1M12 12h.1M19 12h.1',
    box:'M3 4h18v4H3zM5 8v12h14V8M10 12h4',clock:'M12 3a9 9 0 1 1 0 18 9 9 0 1 1 0-18m0 4v5l3 2',
    loop:'M4 12V9q0-4 4-4h11l-3-3m3 3-3 3M20 12v3q0 4-4 4H5l3 3m-3-3 3-3'
  });
  const root=$('library'), statuses={all:'有效',wait:'待审',keep:'保留',drop:'弃用'};
  const img=(e,prefix='thumb')=>'/public/'+prefix+'-'+encodeURIComponent(e.id)+'.jpg';
  const source=e=>'/out/'+encodeURIComponent(e.file);
  const who=e=>db.roles.find(x=>x.id===e.role);
  const label=e=>statuses[e.decision||'wait'];
  const badge=e=>`<span class="deskBadge ${e.decision||'wait'}">${label(e)}</span>`;
  const btn=(id,glyph,text,caption='')=>`<button type="button" id="${id}" class="deskIcon" aria-label="${text}" title="${text}">${icon(glyph)}${caption?`<span>${caption}</span>`:''}</button>`;
  const stamp=n=>String(n).padStart(2,'0');
  const date=t=>{const d=new Date(t);return `${stamp(d.getMonth()+1)}/${stamp(d.getDate())}  ${stamp(d.getHours())}:${stamp(d.getMinutes())}`};
  let query='', sequence=[], theatre=false,hoverTimer,cleanup=()=>{};
  const preferences={volume:1,muted:false,playbackRate:1,loop:false};
  const screens={list:matchMedia('(max-width: 759px)'),notes:matchMedia('(max-width: 615px)')};
  const folded={list:false,notes:false};
  const compactPair=matchMedia('(min-width: 760px) and (max-width: 1179px)');
  let pairListFolded=null;
  compactPair.addEventListener('change',()=>{if(tab==='library'&&$('deskPlayer'))syncPanels()});
  let detailsOpen=false;
  for(const name of Object.keys(screens)){
    screens[name].addEventListener('change',()=>{if(tab==='library'&&$('deskPlayer'))setPane('')});
  }
  function resetFilter(){query='';filmFilter='all';ReviewFolders.reset()}
  function syncPanels(){
    const zen=theatre||root.classList.contains('pairedMode');
    const comparing=!!root.querySelector('.deskMedia.paired');
    if(!comparing)pairListFolded=null;
    for(const [name,title,panel] of [['list','选片栏','takeRail'],['notes','审阅栏','reviewInspector']]){
      const small=screens[name].matches;
      // A temporary fold gives the two pictures room without changing normal review.
      const hide=comparing&&name==='list'
        ? pairListFolded??(folded.list||compactPair.matches&&!folded.notes)
        : folded[name];
      const closed=small?root.dataset.pane!==name:hide;
      root.classList.toggle(name+'Folded',!small&&closed);
      const b=$(name+'Drawer');if(!b)continue;
      b.setAttribute('aria-controls',panel);
      b.querySelector('path').setAttribute('d',icons[(closed?'open':'panel')+(name==='list'?'Left':'Right')]);
      b.setAttribute('aria-expanded',String(!closed&&!zen));
      b.title=(closed?'展开':'收起')+title;
      b.setAttribute('aria-label',b.title);
    }
  }
  function panel(name,hide){
    if(screens[name].matches){setPane(hide?'':name);return}
    if(name==='list'&&root.querySelector('.deskMedia.paired'))pairListFolded=hide;
    else folded[name]=hide;
    setPane('');
    if(name==='list'&&!hide)revealActive();
  }
  function leave(){
    ReviewFolders.closeMenu();
    cleanup();cleanup=()=>{};
    clearTimeout(hoverTimer);
    all('#library .deskHover').forEach(v=>{v.pause();v.remove()});
    theatre=false;
    setPane('');
    root.classList.remove('theatre');
    closeExports();
    $('focusMode')?.setAttribute('aria-pressed','false');
    if($('focusMode'))$('focusMode').innerHTML=icon('focus');
  }
  function setPane(name){
    root.dataset.pane=name;
    if(name)$('finalVideo')?.pause();
    syncPanels();
  }
  function openNotes(){
    if(root.classList.contains('noMatches'))return false;
    ReviewPair.close();
    if(theatre)focusMode(false);
    panel('notes',false);
    return true;
  }
  function focusMode(on){
    theatre=on;setPane('');
    root.classList.toggle('theatre',on);syncPanels();
    const b=$('focusMode');
    b.setAttribute('aria-pressed',String(on));b.innerHTML=icon(on?'fold':'focus');
    b.title=on?'退出专注模式 (Esc)':'专注模式 (F)';
    b.setAttribute('aria-label',b.title);
  }
  function card(e){
    const title=ReviewFolders.filmLabels(e),sel=focusFinal===e.id;
    const length=fmt(Math.round(e.meta.duration)).split('.')[0].replace(/^0/,'');
    return `<div class="takeWrap"><button class="takeRow ${sel?'on':''}" data-review-id="${esc(e.id)}" aria-current="${sel}" title="${esc(ReviewFolders.filmName(e))} · ${esc(e.file)}">
      <span class="deskCover"><img alt="" draggable="false" loading="lazy" src="${img(e)}" data-fallback="${url(who(e)?.ref||who(e)?.portrait)}"><small>${length}</small></span>
      <span class="takeLines"><span class="takeName"><b>${esc(title.name)}</b>${title.version?`<small>${esc(title.version)}</small>`:''}</span>
        <span class="takeBase">${badge(e)}${e.perfBadge?`<small class="gold">${esc(e.perfBadge)}</small>`:''}
        ${e.settings?.remakeNumber?`<small>模仿 ${esc(e.settings.remakeNumber)}</small>`:''}
        ${title.sub?`<span class="takeTitle">${esc(title.sub)}</span>`:''}</span>
      </span></button>${ReviewFolders.choice(e)}</div>`;
  }
  function updateTitle(e){
    if(!e)return;
    const title=ReviewFolders.filmLabels(e),label=ReviewFolders.filmName(e);
    const headline=root.querySelector('.deskTitle'),intro=root.querySelector('.takeIntro');
    headline.textContent=label;
    headline.title=intro.title=label+' · '+e.file;
    $('finalVideo').setAttribute('aria-label',label);
    intro.querySelector('h2').textContent=title.name;
    const version=intro.querySelector('.topic small');
    version.textContent=title.version;
    version.hidden=!title.version;
    intro.querySelector('.filmSubtitle>span').textContent=title.sub||finalTag(e);
    const file=ReviewFolders.exportName(e);
    $('exportFinal').download=file;
    $('exportFinal').title='导出为 '+file;
    const originalOnly=!db.namedExports&&file!==e.file;
    $('copyFinalFile').title=originalOnly?'复制原始文件 '+e.file+'，新片名请用「导出成片」':'复制 '+file;
    $('copyFinalFile').innerHTML=icon('copy')+(originalOnly?'复制原文件':'复制文件');
    ReviewPair.refreshNames();
  }
  // Optional local order links use the same search field as the main desk.
  const hasOrders=e=>e.perfMeta?.inHouse===true&&e.perfMeta.purchases>0;
  const orderQuery='内制出单';
  let openOrders=new URLSearchParams(location.search).get('filter')==='orders';
  function filtered(){
    if(!query.trim())return db.exports;
    const folderNames=ReviewFolders.nameLookup();
    const words=query.trim().toLowerCase().split(/\s+/);
    if(query.trim()===orderQuery)return db.exports.filter(e=>hasOrders(e)&&e.decision!=='drop').sort((a,b)=>b.perfMeta.purchases-a.perfMeta.purchases);
    return db.exports.filter(e=>{
      const tags=hasOrders(e)?[orderQuery,'自制',e.perfBadge,...(e.perfMeta.ads||[]).map(a=>a.name)]:[];
      const haystack=[...tags,ReviewFolders.filmName(e),ReviewFolders.exportName(e),e.name,who(e)?.name,e.batch,folderNames(e),e.file,e.id,finalTag(e)].join(' ').toLowerCase();
      return words.every(w=>haystack.includes(w));
    });
  }
  function changeList(action){
    if(action==='title'){
      const current=currentExport();
      if(query&&current&&sequence.includes(current)&&!filtered().includes(current))$('takeSearch').value=query='';
      updateTitle(current);
    }
    if(action==='filter'){ReviewFolders.clearSelection();$('takeList').scrollTop=0}
    const ix=sequence.findIndex(e=>e.id===focusFinal);
    fillList(action==='filter');
    if(action!=='tools'&&sequence.length&&!sequence.some(e=>e.id===focusFinal)){
      const next=action==='changed'?Math.min(Math.max(ix,0),sequence.length-1):0;
      const listOpen=root.dataset.pane==='list';
      select(sequence[next]);
      if(listOpen)setPane('list');
    }
  }
  function clearList(){
    resetFilter();$('takeSearch').value='';
    changeList('filter');
  }
  function matchesStatus(e){
    return filmFilter==='all'?e.decision!=='drop':(e.decision||'wait')===filmFilter;
  }
  function fillList(scrollToActive=false){
    ReviewFolders.closeMenu();
    const page=new URL(location.href);
    if(query===orderQuery)page.searchParams.set('filter','orders');
    else if(page.searchParams.get('filter')==='orders')page.searchParams.delete('filter');
    if(page.href!==location.href)history.replaceState(history.state,'',page);
    const list=$('takeList'),pool=filtered(),offset=list.scrollTop;
    // Each filter's counts reflect the other filter, plus the current search.
    const visible=pool.filter(matchesStatus);
    const scope=ReviewFolders.subset(pool);
    const counts={all:0,wait:0,keep:0,drop:0};
    for(const e of scope){
      counts[e.decision||'wait']++;
      if(e.decision!=='drop')counts.all++;
    }
    sequence=scope===pool?visible:scope.filter(matchesStatus);
    $('deskFilters').innerHTML=Object.entries(statuses).map(([id,name])=>
      `<button data-film-filter="${id}"${id==='all'?' title="待审和保留的成片，不含弃用"':''} aria-pressed="${filmFilter===id}">${name}<small>${counts[id]}</small></button>`).join('');
    all('#deskFilters button').forEach(b=>b.onclick=()=>{
      filmFilter=b.dataset.filmFilter;changeList('filter');
    });
    const empty=!sequence.length;
    root.classList.toggle('noMatches',empty);
    if(empty){
      if(root.dataset.pane==='notes')setPane('');
      $('finalVideo')?.pause();
      ReviewPair.close();
      if(theatre)focusMode(false);
    }
    list.innerHTML=sequence.map(card).join('')||'<div class="noTakes">暂无匹配的成片<button class="plain" id="clearSearch">返回有效成片</button></div>';
    if($('clearSearch'))$('clearSearch').onclick=clearList;
    ReviewFolders.render(visible,sequence,changeList);
    all('#takeList img').forEach(i=>{i.onerror=()=>{i.onerror=null;i.src=i.dataset.fallback}});
    all('#takeList [data-review-id]').forEach((b,i)=>{
      ReviewFolders.bindCard(b,sequence[i],()=>{setPane('');select(sequence[i])},decide);
      b.onpointerenter=ev=>{
        if(ReviewFolders.selecting||ev.pointerType!=='mouse'||matchMedia('(prefers-reduced-motion: reduce)').matches)return;
        clearTimeout(hoverTimer);
        hoverTimer=setTimeout(()=>{
          if(!b.isConnected||b.parentElement.matches('.dragging,.menuOpen')||!b.matches(':hover')||!$('finalVideo')?.paused)return;
          const v=document.createElement('video');
          v.muted=true;v.playsInline=true;v.loop=true;v.className='deskHover';v.src=source(sequence[i]);
          b.querySelector('.deskCover').append(v);
          v.play().catch(()=>v.remove());
        },440);
      };
      b.onpointerleave=()=>{clearTimeout(hoverTimer);const v=b.querySelector('video');if(v){v.pause();v.remove()}};
    });
    list.scrollTop=offset;
    if(scrollToActive)revealActive();
    const ix=sequence.findIndex(x=>x.id===focusFinal);
    $('position').textContent=(ix===-1?'—':stamp(ix+1))+' / '+stamp(sequence.length);
    $('prevFilm').disabled=ix<=0;
    $('nextFilm').disabled=ix>=sequence.length-1;
  }
  function revealActive(){
    const list=$('takeList'),selected=list?.querySelector('.on');
    if(!selected||!list.clientHeight)return;
    const rect=list.getBoundingClientRect(),item=selected.getBoundingClientRect();
    if(item.top<rect.top||item.bottom>rect.bottom)list.scrollTop+=item.top-rect.top-(rect.height-item.height)/2;
  }
  function select(e){
    if(!e||focusFinal===e.id)return;
    focusFinal=e.id;render();
  }
  function move(step){
    const idx=sequence.findIndex(x=>x.id===focusFinal);
    select(sequence[idx+step]);
  }
  function closeExports(except){
    for(const id of ['packMenu','fileMenu']){
      const menu=$(id);
      if(!menu||menu.contains(except))continue;
      menu.open=false;
      if(id==='packMenu'&&$('morePacks'))$('morePacks').open=false;
    }
  }
  function sidebar(){
    return `<aside class="takeRail" id="takeRail" aria-label="成片列表">
      <div class="railHead"><h2>成片审阅</h2>
      <details id="packMenu"><summary>${icon('download')}批量导出${icon('chev')}</summary><div id="packs"></div></details>
      ${btn('closeRail','close','关闭列表')}</div>
      <label class="deskSearch">${icon('search')}<input type="search" aria-label="搜索角色或片名" id="takeSearch" value="${esc(query)}" placeholder="搜角色、片名、文件夹"><kbd>/</kbd></label>
      <div id="deskFilters"></div>
      <section class="sortShelf" aria-label="成片文件夹">
        <div class="folderHead"><button id="folderToggle" aria-controls="folderRows"></button>${btn('createFolder','newFolder','新建文件夹')}</div>
        <div id="folderRows"></div>
      </section>
      <div id="takeTools"></div><div id="takeList"></div></aside>`;
  }
  function packs(){
    const keepCount=db.exports.filter(x=>x.decision==='keep').length;
    const activeCount=db.exports.filter(x=>x.decision!=='drop').length;
    const kept=keepCount?`<a download href="/api/bundle?scope=keep" title="导出全库保留的成片，不受当前筛选影响">${icon('box')}打包保留成片<small>${keepCount}</small></a>`:
      `<button type="button" disabled>${icon('box')}打包保留成片<small>0</small></button>`;
    $('packs').innerHTML=kept+
      `<button type="button" id="multiStart" title="勾选当前列表中的视频，可导出或移动">${icon('multi')}多选导出</button>
       <details id="morePacks"><summary>更多打包方式${icon('chev')}</summary>
       ${db.activeBundle&&activeCount?`<a download href="/api/bundle?scope=all">有效成片<small>${activeCount}</small></a>`:''}
       <a download href="/api/bundle?scope=archive">全库归档（含弃用）<small>${db.exports.length}</small></a>
       </details>`;
    $('packs').onclick=ev=>{
      const link=ev.target.closest('a');
      if(!link)return;
      closeExports();
      if(link&&!db.namedExports&&db.exports.some(e=>ReviewFolders.filmLabels(e).alias)){
        ev.preventDefault();
        ReviewFolders.exportGroup(new URL(link.href).searchParams.get('scope'));
      }
    };
  }
  function noteView(items,v){
    return `<div class="row between reviewHeading"><h3>本版意见 ${items.length?`<small>${items.length}</small>`:''}</h3>
      <div class="row noteActions"><button class="plain" id="copyFilmPrompt" aria-label="复制改稿提示词" title="复制改稿提示词">${icon('copy')}复制改稿</button>
      <button class="plain" id="allFinal" aria-label="查看此角色的全部意见" title="查看此角色的全部意见">全部${icon('right')}</button></div></div>
      <div class="noteComposer">
        <textarea id="quickInput" rows="2" maxlength="2400" aria-label="本版修改意见" placeholder="写下修改意见…"></textarea>
        <kbd>M</kbd>
        <div class="row between"><span class="noteTime">${icon('clock')}<span id="quickTime">${fmt(v?.currentTime||0)}</span></span>
        <button class="accent sm" id="quickSave" title="保存意见 (⌘/Ctrl + Enter)">保存意见</button></div>
      </div>
      <div class="noteStack">${items.map(n=>`<div class="deskNote"><button data-film-time="${n.time}" class="plain">${fmt(n.time)}</button><p>${esc(n.text)}</p></div>`).join('')}</div>`;
  }
  function bindDraft(input,video,key){
    const storageKey='studio-feedback-'+key;
    const clock=$('quickTime');
    const sync=()=>{
      if(clock)clock.textContent=fmt(Number(input.dataset.lockedTime??video?.currentTime??0));
    };
    const clear=()=>{
      delete input.dataset.lockedTime;
      try{sessionStorage.removeItem(storageKey)}catch{}
      sync();
    };
    let draft;
    try{draft=JSON.parse(sessionStorage.getItem(storageKey))}catch{}
    if(typeof draft?.text==='string'&&draft.text.trim()){
      input.value=draft.text;
      if(Number.isFinite(draft.time)&&draft.time>=0){
        input.dataset.lockedTime=String(draft.time);
        if(video?.paused&&video.currentTime===0&&draft.time>0)video.currentTime=draft.time;
      }
      sync();
    }
    input.onfocus=()=>video?.pause();
    input.oninput=()=>{
      video?.pause();
      if(!input.value.trim())return clear();
      // Anchor on the first character, even at 0s. Scrubbing never moves the draft.
      input.dataset.lockedTime??=String(+(video?.currentTime||0).toFixed(3));
      sync();
      try{sessionStorage.setItem(storageKey,JSON.stringify({text:input.value,time:Number(input.dataset.lockedTime)}))}catch{}
    };
    return {clear};
  }
  function markers(e,items){
    const lane=$('deskPins');
    if(!lane)return;
    const position=t=>`left:${Math.min(100,Math.max(0,t*100/e.meta.duration))}%`;
    const tail=Endings.startFor(e);
    lane.innerHTML=(tail>0?`<button data-pin="${tail}" class="tailPin" style="${position(tail)}" title="片尾 ${fmt(tail)}" aria-label="跳到片尾"></button>`:'')+
      items.map(n=>`<button data-pin="${n.time}" class="notePin" style="${position(n.time)}" title="${esc(n.text)}" aria-label="意见 ${fmt(n.time)}"></button>`).join('');
    all('[data-pin]').forEach(b=>b.onclick=()=>{const v=$('finalVideo');v.pause();v.currentTime=+b.dataset.pin});
  }


  function stageHtml(e){
    return `<article class="deskStage" id="deskPlayer">
      <div class="deskToolbar">
        <div class="row">${btn('listDrawer','panelLeft','展开选片栏','选片')}${btn('prevFilm','left','上一条 (↑)')}<span id="position"></span>${btn('nextFilm','right','下一条 (↓)')}</div>
        <span class="deskTitle"></span>
        <div class="row">
          <div class="pairRow">
            ${btn('compareFilms','compare','对比参考片','对比参考片')}
          </div>
          ${btn('focusMode','focus','专注模式 (F)')}${btn('notesDrawer','panelRight','展开审阅栏','审阅')}
        </div>
      </div>
      <div class="emptyPreview"><p>暂无匹配的成片</p><button id="resetTakeList" class="plain">返回有效成片</button></div>
      <div class="deskMedia">
        <div class="deskVideo"><div id="compareTitle" hidden></div>
          <video id="finalVideo" playsinline preload="auto" src="${source(e)}" aria-label="${esc(ReviewFolders.filmName(e))}"></video>
        </div>
      </div>
      <div class="transport">
        <div class="deskTrack">
          <img id="deskStrip" src="${img(e,'strip')}" alt="">
          <input type="range" id="deskSeek" min="0" max="${e.meta.duration}" step="any" value="0" aria-label="视频进度">
          <div id="deskPins"></div><div class="playhead"></div><output id="hoverClock" hidden></output>
        </div>
        <div class="transportRow"><div class="row">
          ${btn('playFilm','play','播放 (空格)')}${btn('beforeFrame','stepBack','上一帧 (←)')}${btn('afterFrame','stepNext','下一帧 (→)')}
          <span class="deskTime"><b id="elapsed">00:00.00</b> <span>/ ${fmt(e.meta.duration)}</span></span></div>
          <div class="row"><button class="deskIcon" id="speed" title="播放速度"></button>
          ${btn('playLoop','loop','循环播放')}${btn('playSound','audio','静音')}${btn('fullscreen','full','全屏播放')}</div>
        </div>
      </div>
    </article>`;
  }
  // A finished film always points to its own source, never to the role's default clip.
  function rawShortcut(e,o){
    const c=o.clips.find(t=>t.id===e.clip&&t.file);
    if(!c)return '';
    const href=location.pathname+'?'+new URLSearchParams({raw:o.id,clip:c.id});
    const duration=c.meta?.duration;
    const label=(c.label||c.file)+(duration?' · '+duration.toFixed(2)+' s':'');
    const strip=c.meta?.strip||c.file.replace(/\.[^.]+$/,'-strip.jpg');
    const thumb='<img loading="lazy" alt="" src="'+url(strip)+'">';
    return '<a class="boundRaw" href="'+esc(href)+'" title="'+esc(label)+'" aria-label="查看本版原片 · '+esc(o.name+' · '+label)+'">'+
     '<span class="boundRawThumb">'+thumb+'</span><b>本版原片</b>'+icon('right')+'</a>';
  }
  function inspector(e,o){

    return `<aside class="inspector filmInfo" id="reviewInspector" aria-label="审阅意见">
      <div class="insScroll">
      <div class="takeIntro">
        <div class="row topic"><h2></h2><small hidden></small>
        <span id="takeBadge">${badge(e)}</span>${btn('closeInspector','close','关闭审阅面板')}</div>
        <div class="filmSubtitle withSource"><span></span>${rawShortcut(e,o)}</div>
        ${e.perfBadge?`<div class="winCallout"><b>${esc(e.perfBadge)}</b><small>${esc(e.perfNote)}</small></div>`:''}
        <div class="decisionRow">
          <button id="decideKeep" class="btnKeep">${icon('check')}保留</button>
          <button id="decideDrop" class="btnDrop">${icon('close')}弃用</button>
        </div>
        ${povChooser(e,povSiblings(e))}
      </div>
      <section id="filmNotes"></section>
      <section class="deskExtras"><section id="endingLink" aria-label="片尾库"></section>
      <details class="productionDetails" ${detailsOpen?'open':''}><summary>${icon('listInfo')}制作详情${icon('chev')}</summary>
      <div class="takeSpecs" title="${esc(e.file)}">${e.meta.w} × ${e.meta.h}<i></i>${e.meta.fps} fps<i></i>${e.meta.frames} 帧</div>
      <div class="auditExport" title="${esc(e.file)}"><time>${date(e.at)} · ${e.meta.duration.toFixed(2)} s</time>
      <span class="${e.meta.gaps===0?'timingOK':''}">${e.meta.gaps===0?'帧时序正常':'时序待查'}</span></div>
      ${processAuditHtml(o,e)}</details></section>
      </div>
      <div class="exportTray"><a id="exportFinal" download href="${source(e)}${db.namedExports?'?download&amp;exportId='+encodeURIComponent(e.id):''}">${icon('download')}导出成片</a>
        <details id="fileMenu"><summary title="更多文件操作" aria-label="更多文件操作">${icon('moreFiles')}</summary>
          <div><button type="button" id="copyFinalFile">${icon('copy')}复制文件</button></div>
        </details>
      </div>
    </aside>`;
  }
  function bindPlayer(e){
    const video=$('finalVideo'),bar=$('deskSeek'),stage=$('deskPlayer'),film=$('deskStrip');
    const own=name=>stage.querySelector('#'+name);
    let request=0,playingBeforeSeek=false;
    Object.assign(video,preferences);
    const appearance=()=>{
      const b=own('playFilm');
      b.innerHTML=icon(video.paused?'play':'pause');
      b.title=(video.paused?'播放':'暂停')+' (空格)';b.setAttribute('aria-label',b.title);
      own('speed').textContent=video.playbackRate+'×';
      own('playLoop').setAttribute('aria-pressed',String(video.loop));
      const sound=own('playSound');
      sound.innerHTML=icon(video.muted?'muted':'audio');
      sound.title=video.muted?'打开声音':'静音';
      sound.setAttribute('aria-label',sound.title);
      own('fullscreen').title=document.fullscreenElement?'退出全屏':'全屏播放';
    };
    function draw(){
      if(!stage.isConnected)return;
      const t=video.currentTime;
      const f=Math.min(1,t/e.meta.duration);
      bar.value=t;
      bar.parentNode.style.setProperty('--played',(100*f)+'%');
      own('elapsed').textContent=fmt(t);
      bar.setAttribute('aria-valuetext',fmt(t));
      if($('quickTime'))$('quickTime').textContent=fmt(Number($('quickInput')?.dataset.lockedTime??t));
      const other=own('compareVideo');
      if(other)ReviewPair.align(video,other);
    }
    function animate(){
      draw();
      if(!video.paused&&stage.isConnected)request=requestAnimationFrame(animate);
    }
    function play(){
      if(video.paused)video.play().catch(()=>toast('视频暂时无法播放'));
      else video.pause();
    }
    video.onclick=play;
    own('playFilm').onclick=play;
    video.onplay=()=>{appearance();cancelAnimationFrame(request);animate()};
    video.onpause=()=>{cancelAnimationFrame(request);appearance();draw()};
    video.onwaiting=()=>own('compareVideo')?.pause();
    video.onseeked=video.onseeking=video.onloadedmetadata=draw;
    video.onerror=()=>{if(stage.isConnected)toast('当前成片加载失败')};
    film.onerror=()=>film.hidden=true;
    if(film.complete&&!film.naturalWidth)film.hidden=true;
    function step(n){
      video.pause();
      video.currentTime=Math.max(0,Math.min(e.meta.duration-.5/e.meta.fps,(Math.round(video.currentTime*e.meta.fps)+n)/e.meta.fps));
      draw();
    }
    own('beforeFrame').onclick=()=>step(-1);own('afterFrame').onclick=()=>step(1);
    own('playLoop').onclick=()=>{preferences.loop=video.loop=!video.loop;appearance()};
    own('playSound').onclick=()=>{preferences.muted=video.muted=!video.muted;appearance()};
    own('speed').onclick=()=>{
      const speeds=[.5,.75,1,1.25,1.5,2];
      video.playbackRate=preferences.playbackRate=speeds[(speeds.indexOf(video.playbackRate)+1)%speeds.length];
      if(own('compareVideo'))own('compareVideo').playbackRate=video.playbackRate;
      appearance();
    };
    own('fullscreen').onclick=async()=>{
      try{
        if(document.fullscreenElement)await document.exitFullscreen();
        else if(stage.requestFullscreen)await stage.requestFullscreen();
        else if(video.webkitEnterFullscreen)video.webkitEnterFullscreen();
        else focusMode(!theatre);
      }catch{focusMode(!theatre)}
    };
    stage.onfullscreenchange=appearance;
    bar.oninput=()=>{video.currentTime=Number(bar.value);draw()};
    bar.onkeydown=ev=>{
      if(['ArrowRight','ArrowLeft',' '].includes(ev.key)){
        ev.preventDefault();ev.stopPropagation();
        if(ev.key===' ')play();else step(ev.key==='ArrowLeft'?-1:1);
      }
    };
    bar.onpointerdown=()=>{playingBeforeSeek=!video.paused;video.pause()};
    bar.onchange=bar.onpointerup=()=>{if(playingBeforeSeek)video.play().catch(()=>{});playingBeforeSeek=false};
    bar.onpointercancel=()=>{playingBeforeSeek=false};
    bar.onpointermove=ev=>{
      const r=bar.getBoundingClientRect(),x=Math.max(0,Math.min(r.width,ev.clientX-r.left)),hint=own('hoverClock');
      hint.hidden=false;hint.value=fmt(e.meta.duration*x/r.width);
      hint.style.left=Math.max(30,Math.min(r.width-30,x))+'px';
    };
    bar.onpointerleave=()=>own('hoverClock').hidden=true;
    const endCompare=ReviewPair.install(e,stage,video,play,draw,syncPanels);
    appearance();draw();
    return ()=>{cancelAnimationFrame(request);video.pause();endCompare();Endings.leave()};
  }


  function preview(file,title){
    $('finalVideo').pause();
    openReview(title,`<video class="auditVideo" playsinline autoplay controls src="${url(file)}"></video><div class="buttons"><button class="ghost sm" id="copyPreviewFile">${icon('copy')}复制文件</button><a class="ghost sm" download href="${url(file)}?download">${icon('download')}下载视频</a></div>`,'writeModal');
    $('copyPreviewFile').onclick=()=>copyLocalFile('media',file);
  }
  function showDecision(e){
    for(const [kind,id] of [['keep','decideKeep'],['drop','decideDrop']]){
      $(id).classList.toggle('on',e.decision===kind);
      $(id).title=e.decision===kind?'恢复待审':kind==='keep'?'保留这条成片':'移至弃用';
      if(kind==='drop')$(id).innerHTML=e.decision==='drop'?icon('back')+'恢复待审':icon('close')+'弃用';
      $(id).setAttribute('aria-pressed',String(e.decision===kind));
    }
    $('takeBadge').innerHTML=badge(e);
  }

  const savingDecisions=new Set();
  async function decide(e,kind){
    if(savingDecisions.has(e.id))return;
    // Another row can finish saving and filter this one out while flush is pending.
    const index=sequence.indexOf(e);
    const prior=e.decision,next=prior===kind?'':kind;
    const trigger=document.activeElement;
    const fromRail=trigger?.closest('#takeList')&&trigger.matches(':focus-visible');
    savingDecisions.add(e.id);
    e.decision=next;
    try{save();await flush()}
    catch{
      e.decision=prior;
      if(tab==='library'&&$('takeList')){
        if(currentExport()===e)showDecision(e);
        packs();fillList();
      }
      toast('审阅状态未保存，请刷新核对');return;
    }finally{savingDecisions.delete(e.id)}
    Endings.build();
    if(tab!=='library'||!$('takeList'))return;
    const current=currentExport()===e;
    if(current)showDecision(e);
    packs();fillList();
    if(current&&index>=0&&!sequence.includes(e)&&sequence.length){
      const listOpen=root.dataset.pane==='list';
      select(sequence[Math.min(index,sequence.length-1)]);
      if(listOpen)setPane('list');
    }
    if(!sequence.length)$('resetTakeList').focus();
    else if(fromRail&&document.activeElement===document.body){
      const pos=sequence.includes(e)?sequence.indexOf(e):Math.min(index,sequence.length-1);
      all('#takeList [data-review-id]')[pos]?.focus({preventScroll:true});
    }
    toast(next==='keep'?'已保留':next==='drop'?'已弃用':'已恢复待审');
  }
  function render(){
    cleanup();
    if(openOrders){
      openOrders=false;
      query=orderQuery;
      const hits=filtered().filter(e=>e.decision!=='drop');
      if(!hits.length)query='';
      else if(!hits.some(e=>e.id===focusFinal))focusFinal=hits[0].id;
    }
    const e=currentExport()||db.exports.find(x=>x.decision!=='drop')||db.exports[0],o=who(e);focusFinal=e.id;
    if(!ReviewFolders.subset([e]).length||(query&&!filtered().includes(e))||!matchesStatus(e)){
      resetFilter();if(e.decision==='drop')filmFilter='drop';
    }
    const loc=new URL(location.href);
    loc.searchParams.set('final',e.id);
    if(loc.href!==location.href)history.replaceState(history.state,'',loc);
    const pos=$('takeList')?.scrollTop||0,folderPos=$('folderRows')?.scrollTop||0;
    root.innerHTML=sidebar()+stageHtml(e)+inspector(e,o)+'<button id="deskShade" aria-label="收起侧栏"></button>';
    setPane('');
    for(const name of ['list','notes']){
      const button=$(name+'Drawer');
      button.onclick=()=>panel(name,button.getAttribute('aria-expanded')==='true');
    }
    $('resetTakeList').onclick=clearList;
    $('closeRail').onclick=()=>panel('list',true);
    $('closeInspector').onclick=()=>panel('notes',true);
    $('deskShade').onclick=()=>setPane('');
    $('focusMode').onclick=()=>focusMode(!theatre);
    focusMode(theatre);
    $('prevFilm').onclick=()=>move(-1);$('nextFilm').onclick=()=>move(1);
    const details=root.querySelector('.productionDetails');
    details.ontoggle=()=>{if(details.isConnected)detailsOpen=details.open};
    $('takeSearch').oninput=ev=>{
      if(ev.isComposing)return;
      const input=ev.target,start=input.selectionStart,end=input.selectionEnd;
      query=input.value;
      changeList('filter');
      // Switching films rebuilds the rail. Keep typing in the same search.
      if(!input.isConnected){
        const next=$('takeSearch');
        next.focus({preventScroll:true});next.setSelectionRange(start,end);
      }
    };
    $('takeSearch').oncompositionend=ev=>{
      if(ev.target.isConnected&&ev.target.value!==query)ev.target.oninput(ev);
    };
    $('takeSearch').onkeydown=ev=>{
      if(ev.isComposing)return;
      if(ev.key==='Enter'&&sequence.length){setPane('');select(sequence[0]);$('takeSearch').blur()}
      if(ev.key==='Escape'){ev.preventDefault();$('takeSearch').value=query='';$('takeSearch').blur();fillList(true)}
    };
    const shortcut=root.querySelector('.boundRaw');
    if(shortcut)shortcut.querySelector('img').onerror=ev=>{
      const frame=o.clips.find(c=>c.id===e.clip)?.ref||o.ref||o.portrait;
      const image=ev.target;image.onerror=null;
      if(frame){image.className='sourceStill';image.src=url(frame)}
      else image.replaceWith(document.createTextNode('▶'));
    };
    if(shortcut)shortcut.onclick=ev=>{
      if(ev.metaKey||ev.ctrlKey||ev.shiftKey||ev.altKey||ev.button!==0)return;
      ev.preventDefault();
      if(!o.clips.some(c=>c.id===e.clip&&c.file))return toast('找不到本版原片');
      focusRawRole=e.role;focusRawId=e.clip;switchTab('raw',false);
    };
    $('copyFinalFile').onclick=()=>{
      closeExports();
      copyLocalFile('out',e.file,e.id);
    };
    $('decideKeep').onclick=()=>decide(e,'keep');$('decideDrop').onclick=()=>decide(e,'drop');
    showDecision(e);packs();fillList();$('takeList').scrollTop=pos;$('folderRows').scrollTop=folderPos;
    revealActive();
    cleanup=bindPlayer(e);
    updateTitle(e);
    Endings.filmLink(e);
    bindPovChooser(e,povSiblings(e));
    bindAuditPreviews();refreshFilmNotes();
  }
  document.addEventListener('keydown',ev=>{
    if(tab!=='library'||!$('deskPlayer')||document.querySelector('dialog[open]')||ev.metaKey||ev.ctrlKey||ev.altKey||ev.isComposing)return;
    const menu=root.querySelector('#fileMenu[open],#packMenu[open]');
    if(menu&&ev.key==='Escape'){
      ev.preventDefault();closeExports();menu.querySelector('summary').focus();return;
    }
    if(menu&&menu.contains(ev.target)&&['ArrowDown','ArrowUp',' '].includes(ev.key))return;
    if(ev.key==='Escape'&&ev.target.id!=='takeSearch'){
      if($('compareVideo')){ReviewPair.close();return}
      if(Endings.exitTrial?.(true))return
      if(root.dataset.pane)setPane('');
      else if(ReviewFolders.selecting)$('bulkExit')?.click();
      else if(theatre)focusMode(false);
      else ev.target.blur();
      return;
    }
    if(ev.target.matches('textarea,input,select,[contenteditable="true"]'))return;
    if(ev.key===' '&&ev.target.matches('button,summary,a')&&ev.target.matches(':focus-visible'))return;
    if(root.classList.contains('noMatches')&&ev.key!=='/')return;
    const action={
      ' ':()=> $('playFilm').click(),
      'arrowup':()=>move(-1),'arrowdown':()=>move(1),
      'arrowleft':()=>$('beforeFrame').click(),'arrowright':()=>$('afterFrame').click(),
      'f':()=>{if(!$('compareVideo'))focusMode(!theatre)},
      '/':()=>{if($('compareVideo'))$('compareFilms').click();focusMode(false);panel('list',false);$('takeSearch').focus()}
    }[ev.key.toLowerCase()];
    if(action){ev.preventDefault();action()}
  });
  for(const event of ['click','focusin'])document.addEventListener(event,ev=>{
    if(tab==='library')closeExports(ev.target);
  });
  root.addEventListener('toggle',ev=>{
    if(ev.target.id==='packMenu'&&!ev.target.open&&$('morePacks'))$('morePacks').open=false;
  },true);
  return {render,leave,resetFilter,noteView,markers,bindDraft,openNotes,preview};

})();
