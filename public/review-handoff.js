'use strict';
// The agent acknowledges exact message revisions, without touching the shared studio DB.
const ReviewHandoff=(()=>{
  const labels={pending:'待发',sent:'已交接',resolved:'已完成'};
  let ledger={},request,current=null,known=false;
  function token(o,n){
    const fields=[o.id,n.id,n.stage,n.shot,n.output,n.file,Math.round((n.time||0)*1000),n.text,n.receiptVersion];
    let hash=2166136261;
    for(const byte of new TextEncoder().encode(fields.join('\x1f')))hash=Math.imul(hash^byte,16777619);
    return n.id+'-'+(hash>>>0).toString(16).padStart(8,'0');
  }
  function state(o,n){
    if(n.done)return 'resolved';
    const id=token(o,n);
    return ledger[id]||n.manualReceipt===id?'sent':'pending';
  }
  const pending=(o,n)=>state(o,n)==='pending';
  function instruction(list){
    const keys=list.map(({o,n})=>token(o,n));
    if(!keys.length)return '';
    if(keys.some(k=>!/^([a-zA-Z0-9_-]{1,120})-[0-9a-f]{8}$/.test(k)))throw Error('意见编号异常，无法生成回执');
    return '\n【Agent 接收】请在当前工作台项目根目录读取 AGENTS.md，核对下列交接编号对应的版本与反馈。确认接手后执行\npython3 -B review_receipt.py '+keys.join(' ')+'\n仅签收实际收到的意见。回执只表明已接手，交付新版后再标为完成。';
  }
  async function sync(){
    if(request)return request;
    request=(async()=>{
      try{
        const res=await fetch('/public/review-receipts.json',{cache:'no-store'});
        if(!res.ok)throw Error();
        const next=await res.json();
        if(!next||Array.isArray(next)||typeof next!=='object')throw Error();
        const changed=!known||JSON.stringify(next)!==JSON.stringify(ledger);
        ledger=next;known=true;
        if(changed&&db){
          noteBadge();Endings.update?.();
          if(dlg.open&&$('tickets')&&current){
            const pos=$('tickets').scrollTop;
            render(current.who,current.scope);
            $('tickets').scrollTop=pos;
          }
        }
        return true;
      }catch{
        known=false;
        return false;
      }finally{request=null}
    })();
    return request;
  }
  function list(who,scope){
    return allTickets().filter(({o,n})=>(who==='all'||o.id===who)&&state(o,n)===scope);
  }
  async function copy(who){
    if(!StudioPrompts.ready())return;
    if(!await sync())return toast('无法核对交接记录，请稍后重试');
    if(Endings.busy)return toast('正在保存片尾意见，请稍后再复制');
    const entries=list(who,'pending');
    if(!entries.length)return toast('没有待发意见');
    const content=formatBatch(who)+instruction(entries);
    try{await navigator.clipboard.writeText(content);toast('已复制 '+entries.length+' 条，等待 Agent 签收')}
    catch{openReview('复制给 Agent','<textarea id="fbCopy" rows="12" readonly>'+esc(content)+'</textarea><p class="tip">按 ⌘C 或 Ctrl+C 复制。</p>','writeModal');$('fbCopy').select()}
  }
  async function copyFilm(owner,e,items,raw,take,input){
    if(!StudioPrompts.ready())return;
    if(!await sync())return toast('无法核对交接记录，请稍后重试');
    if(raw){
      if(input&&!input.isConnected)return;
      const text=buildFilmRevisionPrompt(owner,null,items,true,take,input);
      if(!text)return toast(items.length?'本版意见已交接，没有新的待发意见':'请先写下本版修改意见');
      const review=items.filter(n=>owner.notes.includes(n)&&pending(owner,n)).map(n=>({o:owner,n}));
      return copyText(text+instruction(review),input?.value.trim()?'已复制本版改稿，含未保存的草稿':'已复制本版改稿');
    }
    if(Endings.busy)return toast('正在保存片尾意见，请稍后再复制');
    const queue=items.filter(n=>owner.notes.includes(n)&&n.output===e.id&&(!n.file||n.file===e.file)&&pending(owner,n));
    if(items.length&&!queue.length)return toast('本版意见已交接，没有新的待发意见');
    const content=buildFilmRevisionPrompt(owner,e,queue,false,take);
    await copyText(content+instruction(queue.map(n=>({o:owner,n}))));
  }
  function canReopen(o,n){
    if(!n.endingRequest||!o.notes.some(other=>other!==n&&other.output===n.output&&other.endingRequest&&pending(o,other)))return true;
    toast('本版已有待发片尾，请先修改或撤销现有选款');
    return false;
  }
  function renew(n){
    n.receiptVersion=uuid();
    delete n.manualReceipt;
  }
  async function apply(o,n,change){
    const before={...n};
    const key=n.frameRequest?.key,approval=key&&o.ref?.frameReviews?.[key];
    change();
    if(approval&&!n.done)delete o.ref.frameReviews[key];
    save();
    try{await flush()}catch{
      for(const k of ['manualReceipt','receiptVersion'])if(!(k in before))delete n[k];
      if(approval)o.ref.frameReviews[key]=approval;
      Object.assign(n,before);return;
    }
    noteBadge();refreshFilmNotes();
    if(key&&tab==='refs'&&focusRef===n.frameRequest.refId) switchTab('refs',false);
    if(dlg.open&&current)render(current.who,current.scope);
  }
  // Keep the original ticket, file and receipt intact. Only shorten the visible caption.
  function ticketVersion(o,n){
    const name=(o.name||'').trim().toLowerCase();
    const exportItem=n.output&&db.exports.find(e=>e.id===n.output&&e.role===o.id&&e.file===n.file);
    const label=String(exportItem?ReviewFolders.filmName(exportItem):n.version||clipTag(o,n.shot)).trim();
    if(!name)return label;
    return label.split(/\s*[·｜|]\s*/).map(part=>{
      if(part.toLowerCase()===name)return '';
      if(part.slice(0,name.length).toLowerCase()!==name)return part;
      const rest=part.slice(name.length);
      return /^[\s—–-]/.test(rest)?rest.replace(/^[\s—–-]+/,''):part;
    }).filter(Boolean).join(' · ');
  }
  function render(who='all',scope='pending'){
    current={who,scope};
    const filtered=list(who,scope);
    const entries=filtered.map(({o,n},ix)=>
      '<div class="reviewTicket"><div class="row"><span class="stageTag '+feedbackStage(n)+'">'+stageName[feedbackStage(n)]+'</span><b>'+esc(o.name)+'</b><span class="small">'+esc(ticketVersion(o,n))+'</span><button class="plain toMoment" data-seek-ticket="'+ix+'">'+(n.frameRequest?'查看帧':fmt(n.time))+' ↗</button></div>'+
      '<p class="ticketText">'+esc(n.text)+'</p><div class="ticketTools"><span class="small">'+(n.file?esc(n.file):'#'+esc(n.id))+'</span><button class="plain" data-edit-note="'+ix+'">编辑</button>'+
      (n.endingRequest&&scope==='pending'?'<button class="plain" data-remove-tail="'+ix+'">删除片尾意见</button>':'')+
      (n.done?'':'<button class="ghost sm" data-deliver="'+ix+'">'+(scope==='sent'?'退回待发':'标为已交接')+'</button>')+
      '<button class="ghost sm" data-resolve="'+ix+'">'+(n.done?'重新打开':'标为完成')+'</button></div></div>'
    ).join('');
    const counts=Object.keys(labels).map(s=>'<button aria-pressed="'+(scope===s)+'" class="'+(scope===s?'ghost':'')+'" data-status="'+s+'" id="'+s+'">'+labels[s]+' '+list(who,s).length+'</button>').join('');
    openReview('意见汇总',
      '<div class="row between reviewHead"><div class="row">'+counts+'</div><select id="roleFilter" aria-label="按项目筛选"><option value="all">全部项目</option>'+feedbackOwners().map(x=>'<option value="'+esc(x.id)+'" '+(who===x.id?'selected':'')+'>'+esc(x.name)+'</option>').join('')+'</select></div>'+
      '<div id="tickets">'+(entries||'<div class="empty">暂无'+labels[scope]+'意见。</div>')+'</div>'+
      (scope==='pending'?'<div class="reviewFoot"><p class="tip">'+(known?'Agent 签收后自动移至「已交接」':'正在核对交接记录')+'</p><button id="dispatch" class="accent" '+(!filtered.length?'disabled':'')+'>'+icon('copy')+'复制给 Agent（'+filtered.length+'）</button></div>':''),'reviewModal');
    const repaint=()=>render(who,scope);
    all('#content [data-status]').forEach(b=>b.onclick=()=>render(who,b.dataset.status));
    $('roleFilter').onchange=e=>render(e.target.value,scope);
    if($('dispatch'))$('dispatch').onclick=()=>copy(who);
    all('[data-deliver]').forEach(b=>b.onclick=()=>{
      const {o,n}=filtered[b.dataset.deliver];
      if(scope==='sent'&&!canReopen(o,n))return;
      b.disabled=true;
      apply(o,n,()=>{if(scope==='sent')renew(n);else n.manualReceipt=token(o,n)}).finally(()=>b.disabled=false);
    });
    all('[data-resolve]').forEach(b=>b.onclick=()=>{
      const {o,n}=filtered[b.dataset.resolve];
      if(n.done&&!canReopen(o,n))return;
      b.disabled=true;
      apply(o,n,()=>{n.done=!n.done;if(!n.done)renew(n)}).finally(()=>b.disabled=false);
    });
    all('[data-remove-tail]').forEach(b=>b.onclick=async()=>{
      const {n}=filtered[b.dataset.removeTail];
      b.disabled=true;
      try{if(await Endings.remove(n)&&dlg.open&&$('tickets'))repaint()}
      finally{b.disabled=false}
    });
    all('[data-edit-note]').forEach(b=>b.onclick=()=>{
      const {o,n}=filtered[b.dataset.editNote];
      openReview('编辑意见','<textarea id="editText" rows="4" maxlength="2400">'+esc(n.text)+'</textarea><div class="buttons"><button class="ghost" id="noChange">取消</button><button class="accent" id="doChange">保存</button></div>','writeModal');
      $('noChange').onclick=repaint;
      $('doChange').onclick=()=>{
        const txt=$('editText').value.trim();
        if(!txt)return toast('意见不能为空');
        if(n.text===txt)return repaint();
        if(!canReopen(o,n))return;
        const btn=$('doChange');btn.disabled=true;
        apply(o,n,()=>{n.text=txt;n.dept=n.frameRequest?'visual':n.endingRequest?'tail':feedbackStage(n)==='raw'?'visual':grouping(txt);n.done=false;renew(n)}).finally(()=>btn.disabled=false);
      };
    });
    all('[data-seek-ticket]').forEach(b=>b.onclick=()=>{
      const {o,n}=filtered[b.dataset.seekTicket];dlg.close();
      if(n.frameRequest){
        const {refId,key}=n.frameRequest;
        if(!focusReference(refId))return toast('找不到该意见对应的参考');
        const link=new URL(location.href);
        link.searchParams.delete('bb');link.searchParams.set('ref',refId);
        const pair=FrameReview.pairs(o.ref).find(p=>p.key===key);
        if(pair)link.searchParams.set('frame',key);else link.searchParams.delete('frame');
        history.replaceState(history.state,'',link);switchTab('refs',false);
        if(!pair)toast('该轮图片已更新，请按意见中的版本核对');
        return;
      }
      if(feedbackStage(n)==='raw'&&o.clips.some(c=>c.id===n.shot)){focusRawRole=o.id;focusRawId=n.shot;switchTab('raw',false)}
      else if(n.output){ReviewDesk.resetFilter();focusFinal=n.output;switchTab('library')}
      else return;
      const v=$('finalVideo');if(v){if(v.readyState>=1)v.currentTime=n.time;else v.addEventListener('loadedmetadata',()=>v.currentTime=n.time,{once:true})}
    });
  }
  function open(who,scope){$('finalVideo')?.pause();render(who,scope);sync()}
  window.addEventListener('focus',()=>{if(db)sync()});
  setInterval(()=>{if(!document.hidden&&dlg.open&&$('tickets'))sync()},3500);
  return {pending,open,sync,token,copyFilm,renew,state,canReopen};
})();
