import {UPGRADE_MAP, STASH_ID} from './upgrade-map.js';
export const API_BASE='https://api.guildwars2.com/v2/';
export const SYNC_KEY='gw2-vault-planner-api-snapshot-v1';
export const REQUIRED=['account','guilds'];
const guid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
// Shared per-fetcher cooldown; protects both public and authenticated requests.
const cooldowns=new WeakMap();
export function retryDelay(raw,now=Date.now()){
  const seconds=typeof raw==='string'&&/^\d+$/.test(raw.trim())?Number(raw):NaN;
  const ms=Number.isFinite(seconds)?seconds*1000:typeof raw==='string'?Date.parse(raw)-now:NaN;
  return Math.max(60_000,Number.isFinite(ms)?Math.min(ms,86_400_000):60_000);
}
export function cooldownRemaining(fetcher=globalThis.fetch,now=Date.now()){
  return Math.max(0,(cooldowns.get(fetcher)||0)-now);
}
export class ApiError extends Error { constructor(code,message){super(message);this.code=code;} }
export function verifyMapping(data){
  if(UPGRADE_MAP.length!==data.steps.length||new Set(UPGRADE_MAP.map(x=>x.id)).size!==data.steps.length||UPGRADE_MAP.some((x,i)=>x.step!==data.steps[i].step||x.name!==data.steps[i].name||!Number.isSafeInteger(x.id)))throw new Error('Upgrade mapping does not match the roadmap.');
  return UPGRADE_MAP;
}
export async function request(path,{key,fetcher=globalThis.fetch,timeout=15000}={}){
  // The documented browser-compatible query method does not trigger an Authorization-header preflight.
  const url=new URL(path,API_BASE);
  if(url.origin!==new URL(API_BASE).origin||!url.pathname.startsWith('/v2/')||url.username||url.password||url.hash||url.searchParams.has('access_token'))throw new ApiError('invalid','Invalid API endpoint.');
  if(cooldownRemaining(fetcher)>0)throw new ApiError(429,'ArenaNet rate limit reached. Wait before retrying.');
  if(key)url.searchParams.set('access_token',key);
  const controller=new AbortController(), timer=setTimeout(()=>controller.abort(),timeout);
  try{
    const res=await fetcher(url.href,{method:'GET',mode:'cors',credentials:'omit',cache:'no-store',redirect:'error',referrerPolicy:'no-referrer',signal:controller.signal});
    if(!res.ok){
      if(res.status===429)cooldowns.set(fetcher,Date.now()+retryDelay(res.headers?.get?.('Retry-After')));
      const messages={401:'API key rejected or missing. Check the key and permissions.',403:'Access forbidden. Check endpoint permissions and guild leader access.',404:'Guild or API endpoint unavailable.',429:'ArenaNet rate limit reached. Wait before retrying.'};
      throw new ApiError(res.status,messages[res.status]||'ArenaNet API returned HTTP '+res.status+'. Try again later.');
    }
    try{return await res.json();}catch{throw new ApiError('response','ArenaNet returned an invalid response.');}
  }catch(e){if(e instanceof ApiError)throw e;throw new ApiError('network','Could not reach ArenaNet (network, CORS or timeout). Check connectivity and retry.');}
  finally{clearTimeout(timer);}
}
export async function connectAccount(key,fetcher){
  if(typeof key!=='string'||!key.trim()||key.length>300)throw new ApiError('key','Enter a valid ArenaNet API key.');
  const token=await request('tokeninfo',{key,fetcher});
  if(!Array.isArray(token?.permissions)||!token.permissions.every(p=>typeof p==='string'))throw new ApiError('response','Invalid token permissions response.');
  const missing=REQUIRED.filter(p=>!token.permissions.includes(p));
  if(!token.permissions.includes('account'))throw new ApiError('permissions','The key lacks account permission.');
  const account=await request('account',{key,fetcher});
  if(typeof account?.id!=='string'||!guid.test(account.id)||typeof account?.name!=='string'||!Array.isArray(account.guilds)||!account.guilds.every(id=>typeof id==='string'&&guid.test(id)))throw new ApiError('response','Invalid account response.');
  const leaders=new Set((Array.isArray(account.guild_leader)?account.guild_leader:[]).map(x=>String(x).toLowerCase()));
  const guilds=await Promise.all([...new Set(account.guilds.map(id=>id.toLowerCase()))].map(async id=>{
    let name=id,tag='';
    try{const g=await request('guild/'+id,{fetcher});if(typeof g?.name==='string'){name=g.name;tag=typeof g.tag==='string'?g.tag:'';}}catch{/* still allow selection by ID */}
    return {id,name,tag,leader:leaders.has(id)};
  }));
  return {id:account.id.toLowerCase(),name:account.name,permissions:token.permissions,missing,guilds};
}
export function normalizeSnapshot(raw){
  if(!raw||typeof raw.accountId!=='string'||typeof raw.guildId!=='string'||!guid.test(raw.accountId)||!guid.test(raw.guildId)||typeof raw.guildName!=='string'||typeof raw.accountName!=='string'||!Array.isArray(raw.ids)||!raw.ids.every(x=>Number.isSafeInteger(x)&&x>0)||!Number.isFinite(Date.parse(raw.syncedAt)))return null;
  return {accountId:raw.accountId.toLowerCase(),accountName:raw.accountName.slice(0,150),guildId:raw.guildId.toLowerCase(),guildName:raw.guildName.slice(0,200),ids:[...new Set(raw.ids)],syncedAt:raw.syncedAt};
}
export async function syncGuild({key,account,guildId,fetcher,now=()=>new Date()}){
  if(!account||account.missing.length)throw new ApiError('permissions','Create a key with account and guilds permissions.');
  const guild=account.guilds.find(g=>g.id===guildId);
  if(!guild)throw new ApiError('guild','Select a guild on this account.');
  if(!guild.leader)throw new ApiError('leader','The account is not listed as leader of this guild. Manual tracking is still available.');
  const ids=await request('guild/'+guild.id+'/upgrades',{key,fetcher});
  if(!Array.isArray(ids)||!ids.every(x=>Number.isSafeInteger(x)&&x>0))throw new ApiError('response','Invalid guild upgrades response; existing progress was kept.');
  return normalizeSnapshot({accountId:account.id,accountName:account.name,guildId:guild.id,guildName:guild.name+(guild.tag?' ['+guild.tag+']':''),ids,syncedAt:now().toISOString()});
}
export function interpretSnapshot(snapshot){
  const ids=new Set(snapshot.ids);
  const confirmed=UPGRADE_MAP.filter(x=>ids.has(x.id)).map(x=>x.step);
  // A hall already owned makes the specific expedition unnecessary, not API-confirmed.
  const skipped=ids.has(407)&&!ids.has(1202)?[1]:[];
  const completed=[...new Set([...confirmed,...skipped])].sort((a,b)=>a-b);
  return {confirmed,skipped,completed,hasStash:ids.has(STASH_ID),slots:(ids.has(STASH_ID)?50:0)+(ids.has(55)?100:0)+(ids.has(78)?100:0)};
}
export function effectiveState(manual,snapshot){
  if(!snapshot)return manual;
  return {...manual,completed:interpretSnapshot(snapshot).completed};
}
