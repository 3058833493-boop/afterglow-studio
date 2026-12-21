// Exercise the shipped review store in isolation. No network or real workspace.
'use strict';
const vm=require('node:vm'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const code=name=>fs.readFileSync(path.join(__dirname,'../public',name+'.js'),'utf8');
const take={id:'A',kind:'video',name:'First',firstFrame:'a.jpg',lastFrame:'b.jpg',prompt:'Turn left.'};
const job={id:'job',refId:'r',title:'Clip V2',updatedAt:800,script:'A',slots:[take]};
const ref={id:'r',match:{character:'Actor',remakePrompt:'scene',remakeTaskId:'job',remakeTaskUpdatedAt:800},productionTasks:[job]};
const db={references:[{id:'source',scriptVariants:[ref]}],roles:[],exports:[]};
let fail=false,count=0;
const ctx={db,icons:{},crypto:require('node:crypto').webcrypto,window:{},TextEncoder,
  url:f=>'/media/'+f,uuid:()=>String(++count),toast(){},noteBadge(){},save(){},
  ReviewHandoff:{sync:async()=>true,pending:(o,n)=>!n.done&&!n.sent,renew:n=>n.receiptVersion=++count},
  fetch:async src=>({ok:true,arrayBuffer:async()=>Buffer.from(src)}),
  flush:async()=>{if(fail)throw Error('conflict')},
  ArchivedFramePairs:{r:[{id:'prior',title:'V1',slots:[{...take}]}]}};
vm.createContext(ctx);
for(const name of ['ref-match','production-model','ref-bb','refs','frame-review'])vm.runInContext(code(name),ctx);
const api=ctx.window.FrameReview,one=()=>api.pairs(ref)[0];
(async()=>{
 const k=one().key;
 assert.equal(one().version,'V2');
 assert.equal(await api.confirm(ref,api.pairs(ref)[1].key),false);
 assert.equal(await api.confirm(ref,k),true);
 assert.equal(one().approved,true);
 assert.equal(ref.frameReviews[k].firstHash.length,64);
 assert.notEqual(ref.frameReviews[k].firstHash,ref.frameReviews[k].lastHash);
 job.updatedAt=ref.match.remakeTaskUpdatedAt=950;
 ref.match.frameReviewBinding={taskId:job.id,updatedAt:950,sourceAt:800};
 assert.equal(one().approved,true);
 ref.match.frameReviewBinding.updatedAt=949;
 assert.equal(one().approved,false);
 ref.match.frameReviewBinding.updatedAt=950;
 take.prompt='Turn right.';assert.equal(one().approved,false);
 take.prompt='Turn left.';assert.equal(await api.revoke(ref,k),true);
 fail=true;assert.equal(await api.confirm(ref,k),false);assert.equal(one().approved,false);
 fail=false;await api.confirm(ref,k);
 await api.request(ref,k,'change');assert.equal(one().approved,false);
 assert.equal(await api.confirm(ref,k),false);
 await api.request(ref,k,'change again');assert.equal(ref.frameNotes.length,1);
 assert.equal(api.owners()[0].id,'frame:r');
 assert.equal(api.owners()[0].notes[0].text,'change again');
 ref.frameNotes[0].sent=true;
 await api.request(ref,k,'new');assert.equal(ref.frameNotes.length,2);
 assert.equal(ref.frameNotes[0].text,'change again');
 take.lastFrame='c.jpg';assert.equal(one().pending,false);assert.equal(one().approved,false);
 assert.equal(await api.confirm(ref,k),false);
 take.lastFrame='../invalid.jpg';assert.equal(one().partial,true);
 assert.equal(await api.confirm(ref,one().key),false);
 take.lastFrame='c.jpg';job.updatedAt++;assert.equal(one().historical,true);
 assert.equal(await api.confirm(ref,one().key),false);
 console.log('Frame review passed: variants, exact pair, stale edits, withdrawal, receipts and rollback.');
})().catch(e=>{console.error(e);process.exitCode=1});
