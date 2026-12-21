// Only refresh a clean, idle page. Production workspaces are never queried.
(() => {
  let version = '', busy = false;
  const key = 'studio-playback';
  document.addEventListener('loadedmetadata', e => {
    if (!(e.target instanceof HTMLVideoElement)) return;
    try {
      const previous = JSON.parse(sessionStorage.getItem(key));
      if (!previous || previous.src !== e.target.currentSrc || previous.url !== location.href) return;
      sessionStorage.removeItem(key);
      if (Date.now() - previous.when < 15000) e.target.currentTime = previous.time;
    } catch {}
  }, true);
  async function poll(){
    if (document.hidden || busy || $('refs').classList.contains('refImportBusy')) return;
    busy = true;
    try {
      const response = await fetch('/api/preview-version', {cache:'no-store'});
      if (!response.ok) return;
      const info = await response.json();
      const next = info.version + '/' + (info.instance || '');
      if (!version) version = next;
      if (!info.version || (next === version && !(info.rev > db?.rev)) || saving || $('saved').dataset.state !== 'saved') return;
      if (document.querySelector('dialog[open],input:focus,textarea:focus,select:focus,[contenteditable]:focus,#refCastForm:not([hidden]),#refSearch:not([hidden])') ||
          all('textarea:not(#bbEn,#bbZh,#refNoteInput)').some(el=>el.value.trim() && el.value !== el.defaultValue && !el.readOnly) ||
          all('video,audio').some(el=>!el.paused && !el.ended)) return;
      const v = all('video:not(.refCover video)').find(el=>el.clientHeight && el.currentTime);
      if (v) try {sessionStorage.setItem(key,JSON.stringify({when:Date.now(),src:v.currentSrc,url:location.href,time:v.currentTime}));} catch {}
      location.reload();
    } catch {} finally {busy=false;}
  }
  poll(); setInterval(poll,2500);
  document.addEventListener('visibilitychange',poll);
})();
