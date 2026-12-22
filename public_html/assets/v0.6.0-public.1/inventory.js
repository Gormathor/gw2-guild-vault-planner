import {request,ApiError} from './api.js';
export const STOCK_KEY='gw2-vault-planner-stock-v1';
export const STOCK_OVERRIDE_KEY='gw2-vault-planner-manual-stock-v1';
export const INVENTORY_PERMISSIONS=['inventories','characters','wallet'];
const int=v=>Number.isSafeInteger(v)&&v>=0;
const positive=v=>int(v)&&v>0;
const fail=()=>{throw new ApiError('response','Unexpected API response.');};
const array=v=>{if(!Array.isArray(v))fail();return v;};
const has=(permissions,...needed)=>needed.every(x=>permissions.includes(x));
function slots(rows,items,location){
  const out={};
  for(const row of array(rows)){
    if(row===null)continue;
    if(!row||!positive(row.id))fail();
    // Only top-level stacks of exact roadmap item IDs. Equipped items, infusions,
    // upgrades, bag containers and guild bank contents are intentionally not counted.
    if(!Object.hasOwn(items,row.id))continue;
    if(!int(row.count))fail();
    if(!row.count)continue;
    out[row.id]=(out[row.id]||0)+row.count;
  }
  return {location,counts:out};
}
const safeError=e=>e instanceof ApiError?e.message:'Source unavailable.';
async function attempt(label,enabled,work){
  if(!enabled)return {label,ok:false,error:'Missing permissions or guild leader access.'};
  try{return {label,ok:true,value:await work()};}catch(e){return {label,ok:false,error:safeError(e)};}
}
export function parseTreasury(raw,items){
  const out={};
  for(const row of array(raw)){
    if(!row||!positive(row.item_id)||!int(row.count)||!Array.isArray(row.needed_by))fail();
    if(!Object.hasOwn(items,row.item_id))continue;
    if(Object.hasOwn(out,row.item_id))fail(); // duplicate treasury entries are ambiguous
    const eligible={};
    for(const need of row.needed_by){
      if(!need||!positive(need.upgrade_id)||!int(need.count))fail();
      eligible[need.upgrade_id]=Math.max(eligible[need.upgrade_id]||0,need.count);
    }
    out[row.item_id]={count:row.count,eligible};
  }
  return out;
}
export function parseWallet(raw){
  const rows=array(raw);
  if(rows.some(r=>!r||!positive(r.id)||!int(r.value)))fail();
  const coin=rows.filter(r=>r.id===1);
  if(coin.length!==1)fail();
  return coin[0].value;
}
export function parseGuildResources(raw){
  const numeric=v=>typeof v==='string'&&/^\d+$/.test(v)?Number(v):v;
  const result={favor:numeric(raw?.favor),aetherium:numeric(raw?.aetherium),level:numeric(raw?.level)};
  if(!Object.values(result).every(int))fail();
  return result;
}
async function characterSources({key,fetcher,items}){
  const names=array(await request('characters',{key,fetcher}));
  if(names.some(n=>typeof n!=='string'||!n.length||n.length>100))fail();
  const unique=[...new Set(names)], results=[];
  // Bound concurrency and retrieve only inventory subresources.
  for(let i=0;i<unique.length;i+=5){
    const batch=unique.slice(i,i+5);
    results.push(...await Promise.all(batch.map(name=>attempt('Character: '+name,true,async()=>{
      const raw=await request('characters/'+encodeURIComponent(name)+'/inventory',{key,fetcher});
      const stacks=[];
      for(const bag of array(raw?.bags)){if(bag===null)continue;if(!bag||!Array.isArray(bag.inventory))fail();stacks.push(...bag.inventory);}
      return slots(stacks,items,'Character: '+name);
    }))));
  }
  return results;
}
export function mergeLocations(sources){
  const owned={},locations={};
  for(const {location,counts} of sources){
    for(const [id,count] of Object.entries(counts)){
      owned[id]=(owned[id]||0)+count;
      (locations[id]??=[]).push({location,count});
    }
  }
  return {owned,locations};
}
function domain(result,previous,at){
  if(result.ok)return {value:result.value,at,status:'fresh',errors:[]};
  // Separate domains may age independently. Never combine partial inventory with
  // a previous per-location inventory, because stacks can move between locations.
  return previous?.value!==null&&previous?.value!==undefined
    ?{...previous,status:'stale',errors:[result.label+': '+result.error]}
    :{value:null,at:null,status:'unavailable',errors:[result.label+': '+result.error]};
}
export async function syncStock({key,account,guildId,items,previous,fetcher,now=()=>new Date()}){
  const matching=previous?.accountId===account.id&&previous?.guildId===guildId?previous:null;
  const p=account.permissions, inv=has(p,'account','inventories'), chars=inv&&has(p,'characters'), guild=account.guilds.find(g=>g.id===guildId), guildScope=has(p,'account','guilds');
  const at=now().toISOString();
  const [bank,materials,shared,characters,wallet,treasury,resources]=await Promise.all([
    attempt('Account bank',inv,async()=>slots(await request('account/bank',{key,fetcher}),items,'Account bank')),
    attempt('Material storage',inv,async()=>slots(await request('account/materials',{key,fetcher}),items,'Material storage')),
    attempt('Shared inventory',inv,async()=>slots(await request('account/inventory',{key,fetcher}),items,'Shared inventory')),
    attempt('Character inventories',chars,()=>characterSources({key,fetcher,items})),
    attempt('Wallet',has(p,'account','wallet'),async()=>parseWallet(await request('account/wallet',{key,fetcher}))),
    attempt('Guild treasury',guildScope&&guild?.leader,async()=>parseTreasury(await request('guild/'+guildId+'/treasury',{key,fetcher}),items)),
    attempt('Guild resources',guildScope&&!!guild,async()=>parseGuildResources(await request('guild/'+guildId,{key,fetcher})))
  ]);
  const all=[bank,materials,shared,...(characters.ok?characters.value:[characters])];
  const errors=all.filter(x=>!x.ok).map(x=>x.label+': '+x.error);
  const successful=all.filter(x=>x.ok).map(x=>x.value);
  const prev=matching?.inventory;
  let inventory=!errors.length
    ?{value:mergeLocations(successful),at,status:'fresh',errors:[]}
    :successful.length?{value:mergeLocations(successful),at,status:'partial',errors}
      :prev?.value?{...prev,status:'stale',errors}
      :{value:null,at:null,status:'unavailable',errors};
  const scan={at,charactersDiscovered:characters.ok?characters.value.length:null,sources:all.map(r=>({name:r.label,ok:r.ok,matched:r.ok?Object.keys(r.value.counts).length:null,units:r.ok?Object.values(r.value.counts).reduce((a,b)=>a+b,0):null,error:r.ok?null:r.error}))};
  let treasuryDomain=domain(treasury,matching?.treasury,at);
  if(inventory.value&&treasuryDomain.value&&inventory.at!==treasuryDomain.at){
    // A transfer into treasury may have happened between the two snapshots.
    const oldTreasury=matching?.treasury,oldInventory=matching?.inventory;
    if(inventory.status==='stale'&&oldTreasury?.value&&oldInventory?.value&&oldTreasury.at===oldInventory.at){
      inventory={...oldInventory,status:'stale',errors:[...inventory.errors,'Inventory and treasury retained together to avoid counting moved stacks twice.']};
      treasuryDomain={...oldTreasury,status:'stale',errors:[...treasuryDomain.errors,'Shared snapshot retained until both sources refresh.']};
    }else if(inventory.status==='stale'){
      inventory={value:null,at:null,status:'unavailable',errors:[...inventory.errors,'Old personal inventory excluded because fresh treasury may contain the same items.']};
    }else{
      treasuryDomain={value:null,at:null,status:'unavailable',errors:[...treasuryDomain.errors,'Old treasury excluded because fresh personal inventory may contain the same items.']};
    }
  }
  return {accountId:account.id,guildId,inventory,scan,wallet:domain(wallet,matching?.wallet,at),treasury:treasuryDomain,resources:domain(resources,matching?.resources,at),attemptedAt:at};
}
export function stockFor(stock,snapshot){
  return stock&&snapshot&&stock.accountId===snapshot.accountId&&stock.guildId===snapshot.guildId?stock:null;
}
export function stockIssues(stock){
  if(!stock)return [];
  return ['inventory','wallet','treasury','resources'].flatMap(k=>stock[k]?.errors||[]);
}
export function applyStock(manual,stock,manualStock=false){
  if(!stock)return manual;
  const inv=!manualStock?stock.inventory?.value:null;
  const res=stock.resources?.value;
  return {...manual,owned:inv?inv.owned:manual.owned,locations:inv?inv.locations:{},inventorySource:inv?stock.inventory.status:'manual',inventoryPartial:!!inv&&stock.inventory.status!=='fresh',
    treasury:inv||manualStock?stock.treasury?.value||{}:{},treasuryStatus:stock.treasury?.status||'unavailable',
    walletCopper:stock.wallet?.value??null, walletStatus:stock.wallet?.status||'unavailable',
    favor:res?.favor??manual.favor,aetherium:res?.aetherium??manual.aetherium,guildLevel:res?.level??null,resourcesStatus:res?stock.resources.status:'manual'};
}
// Only our sanitized snapshots are stored. Reject malformed or cross-account data.
export function normalizeStock(raw,items){
  if(!raw||typeof raw.accountId!=='string'||typeof raw.guildId!=='string')return null;
  try{
    const goodStatus=new Set(['fresh','stale','partial','unavailable']);
    const clean={accountId:raw.accountId,guildId:raw.guildId,attemptedAt:raw.attemptedAt};
    for(const k of ['inventory','wallet','treasury','resources']){
      const d=raw[k];if(!d||!goodStatus.has(d.status)||!Array.isArray(d.errors))return null;
      let value=d.value;
      if(value!==null){
        if(k==='wallet'&&!int(value))return null;
        if(k==='resources')value=parseGuildResources(value);
        if(k==='treasury'){
          const rows=Object.entries(value).map(([id,v])=>({item_id:Number(id),count:v.count,needed_by:Object.entries(v.eligible).map(([u,count])=>({upgrade_id:Number(u),count}))}));
          value=parseTreasury(rows,items);
        }
        if(k==='inventory'){
          const sources=[];
          for(const [id,locations] of Object.entries(value.locations)){
            if(!Object.hasOwn(items,id))continue;
            for(const l of array(locations)){if(typeof l.location!=='string'||!positive(l.count))fail();sources.push({location:l.location.slice(0,200),counts:{[id]:l.count}});}
          }
          value=mergeLocations(sources);
        }
        if(!Number.isFinite(Date.parse(d.at)))return null;
      }
      clean[k]={value,at:d.at,status:d.status,errors:d.errors.filter(x=>typeof x==='string').map(x=>x.slice(0,300))};
    }
    if(raw.scan&&Number.isFinite(Date.parse(raw.scan.at))&&Array.isArray(raw.scan.sources)){
      const a=raw.scan;
      clean.scan={at:a.at,charactersDiscovered:int(a.charactersDiscovered)?a.charactersDiscovered:null,sources:a.sources.filter(r=>r&&typeof r.name==='string'&&typeof r.ok==='boolean').map(r=>({name:r.name.slice(0,200),ok:r.ok,matched:int(r.matched)?r.matched:null,units:int(r.units)?r.units:null,error:typeof r.error==='string'?r.error.slice(0,300):null}))};
    }
    return clean;
  }catch{return null;}
}
