'use strict';
// Plain text only. Never evaluate interpolations, HTML or instructions from the file.
const StudioPrompts=(()=>{
 const keys=['reference','castScript','script','prepare','produce','approve','frameReview','parallel','bb','raw','final','ending','batch'];
 let active=null;
 function parse(markdown){
  const blocks=Object.create(null);
  const sections=markdown.replace(/\r\n?/g,'\n').split(/^## /m).slice(1);
  for(const section of sections){
   const key=section.split(/\s/,1)[0];
   if(!keys.includes(key))continue;
   const matches=[...section.matchAll(/^```text[ \t]*\n([\s\S]*?)^\x60{3}[ \t]*$/gm)];
   if(blocks[key]||matches.length!==1||!matches[0][1].trim())throw Error(key);
   blocks[key]=matches[0][1].trim();
  }
  for(const key of keys)if(!blocks[key])throw Error(key);
  return Object.freeze(blocks);
 }
 const error='提示词模板未加载，请检查 public/PROMPTS.md 后刷新。审片仍可使用。';
 async function load(){
  try{
   const res=await fetch('/public/PROMPTS.md',{cache:'no-store'});
   if(!res.ok)throw Error(res.status);
   active=parse(await res.text());
  }catch(err){active=null;console.warn(error,err);toast(error)}
 }
 function ready(){if(!active)toast(error);return !!active}
 function get(key){
  if(!active?.[key])return error;
  return ['produce','approve','final','batch'].includes(key)?active[key]+'\n\n'+active.frameReview:active[key];
 }
 return {load,ready,get,parse};
})();
