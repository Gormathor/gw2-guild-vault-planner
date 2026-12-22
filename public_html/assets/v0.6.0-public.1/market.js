import {request} from './api.js';
export const MARKET_KEY='gw2-vault-planner-market-v1';
export const MARKET_MODE_KEY='gw2-vault-planner-market-mode-v1';
const positive=n=>Number.isSafeInteger(n)&&n>0;
const boundFlags=new Set(['AccountBound','SoulbindOnAcquire']);
const fallback=()=>({entries:{},updatedAt:null,errors:[]});
function tiers(raw,reverse=false){
 if(!Array.isArray(raw)||raw.some(x=>!x||!positive(x.unit_price)||!positive(x.quantity)))throw new Error('Invalid listings response');
 // The API is price-sorted, but sort defensively and merge equal price levels.
 const map=new Map();
 for(const x of raw)map.set(x.unit_price,(map.get(x.unit_price)||0)+x.quantity);
 return [...map].map(([price,quantity])=>({price,quantity})).sort((a,b)=>reverse?b.price-a.price:a.price-b.price);
}
function capTiers(levels,max){
 const out=[];let left=max;
 for(const t of levels){if(left<=0)break;const quantity=Math.min(t.quantity,left);out.push({price:t.price,quantity});left-=quantity;}
 return out;
}
export function normalizeMarket(raw,items){
 if(!raw?.entries||typeof raw.entries!=='object')return fallback();
 const result=fallback();result.updatedAt=Number.isFinite(Date.parse(raw.updatedAt))?raw.updatedAt:null;
 result.errors=Array.isArray(raw.errors)?raw.errors.filter(x=>typeof x==='string').slice(0,20):[];
 for(const [id,e] of Object.entries(raw.entries)){
  if(!Object.hasOwn(items,id)||!e||!['listed','bound','unlisted','unknown'].includes(e.kind)||!Number.isFinite(Date.parse(e.at)))continue;
  const valid=t=>Array.isArray(t)&&t.every(x=>x&&positive(x.price)&&positive(x.quantity));
  if(e.kind==='listed'&&(!valid(e.buys)||!valid(e.sells)))continue;
  result.entries[id]={kind:e.kind,at:e.at,stale:!!e.stale,buys:e.kind==='listed'?e.buys.slice().sort((a,b)=>b.price-a.price):[],sells:e.kind==='listed'?e.sells.slice().sort((a,b)=>a.price-b.price):[]};
 }
 return result;
}
export async function refreshMarket(data,previous,{fetcher,now=()=>new Date()}={}){
 const ids=Object.keys(data.items).map(Number), prev=normalizeMarket(previous,data.items), at=now().toISOString();
 const entries={},errors=[],bound=new Set(), max={};let metaOK=true;
 for(const s of data.steps)for(const m of s.materials)max[m.itemId]=(max[m.itemId]||0)+m.quantity;
 try{
  const meta=await request('items?ids='+ids.join(','),{fetcher});
  if(!Array.isArray(meta)||meta.some(x=>!x||!positive(x.id)||!Array.isArray(x.flags)))throw new Error('Invalid item metadata');
  for(const x of meta)if(x.flags.some(f=>boundFlags.has(f)))bound.add(x.id);
 }catch{
  metaOK=false;errors.push('Item binding metadata unavailable; retained known bindings.');
  for(const id of ids)if(prev.entries[id]?.kind==='bound')bound.add(id);
 }
 const blank=(kind,stale=false)=>({kind,at,stale,buys:[],sells:[]});
 for(const id of bound)if(Object.hasOwn(data.items,id))entries[id]=metaOK?blank('bound'):{...prev.entries[id],stale:true};
 const query=ids.filter(id=>!bound.has(id)), batches=[];
 for(let i=0;i<query.length;i+=25)batches.push(query.slice(i,i+25));
 await Promise.all(batches.map(async batch=>{
  try{
   const raw=await request('commerce/listings?ids='+batch.join(','),{fetcher});
   if(!Array.isArray(raw)||raw.some(x=>!x||!positive(x.id)))throw new Error('Invalid listings');
   const map=new Map(raw.map(x=>[x.id,x]));
   for(const id of batch){
    const row=map.get(id);
    if(!row){entries[id]=blank('unlisted');continue;}
    try{
     entries[id]={kind:'listed',at,stale:false,buys:capTiers(tiers(row.buys,true),1),sells:capTiers(tiers(row.sells),Math.max(1,max[id]||1))};
    }catch{entries[id]=prev.entries[id]?{...prev.entries[id],stale:true}:blank('unknown',true);errors.push('Invalid listings for item '+id);}
   }
  }catch{
   errors.push('Trading Post batch unavailable ('+batch.length+' items).');
   for(const id of batch)entries[id]=prev.entries[id]?{...prev.entries[id],stale:true}:blank('unknown',true);
  }
 }));
 return {entries,updatedAt:at,errors};
}
export function quoteMaterial(item,state,qty,offset=0){
 const e=state.market?.entries?.[item.id],mode=state.marketMode==='order'?'order':'instant';
 const buy=e?.kind==='listed'?e.buys[0]?.price??null:null, sell=e?.kind==='listed'?e.sells[0]?.price??null:null;
 const detail={buy,sell,kind:e?.kind||'unknown',stale:!!e?.stale,at:e?.at||null};
 const fixed=(priceCopper,source)=>({...detail,priceCopper,price:priceCopper===null?null:priceCopper/10000,source,estimatedCopper:priceCopper===null?null:qty*priceCopper,unpricedQty:priceCopper===null?qty:0});
 const estimate=item.estimatedUnitGold===null?null:Math.round(item.estimatedUnitGold*10000);
 // Retain original vendor-route assumption (not an API quote); display TP prices alongside it.
 if(item.acquisition==='Vendor'&&item.estimatedUnitGold!==null)return fixed(estimate,'Vendor estimate');
 if(!e||e.kind==='unknown')return fixed(estimate,item.estimatedUnitGold===null?'Unpriced':'Original estimate');
 if(e.kind==='bound')return fixed(null,'Bound · acquire elsewhere');
 if(e.kind==='unlisted')return fixed(null,'Not listed · acquire elsewhere');
 if(mode==='order'){
  if(buy===null)return fixed(null,'No buy orders');
  return fixed(buy,e.stale?'Cached buy order':'Buy order estimate');
 }
 if(sell===null)return fixed(null,'No sell offers');
 // Repeated item use across the route consumes the sell ladder exactly once.
 let skip=offset,left=qty,known=0;
 for(const t of e.sells){
  const skipped=Math.min(skip,t.quantity);skip-=skipped;
  const take=Math.min(left,t.quantity-skipped);known+=take*t.price;left-=take;
  if(left===0)break;
 }
 return {...detail,priceCopper:sell,price:sell/10000,source:e.stale?'Cached instant buy':'Instant buy',estimatedCopper:qty===0||left<qty?known:null,unpricedQty:left};
}
