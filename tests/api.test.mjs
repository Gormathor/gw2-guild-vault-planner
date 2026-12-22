import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {request,connectAccount,syncGuild,verifyMapping,interpretSnapshot,effectiveState,normalizeSnapshot} from '../public_html/assets/v0.6.0-public.1/api.js';
import {aggregate,freshState} from '../public_html/assets/v0.6.0-public.1/model.js';
import {UPGRADE_MAP} from '../public_html/assets/v0.6.0-public.1/upgrade-map.js';
const data=JSON.parse(readFileSync(new URL('../public_html/assets/v0.6.0-public.1/gw2-roadmap.json',import.meta.url)));
const ACCOUNT='aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', LEADER='bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', MEMBER='cccccccc-cccc-cccc-cccc-cccccccccccc';
const key='mock-key-not-real';
const response=(body,status=200)=>({ok:status===200,status,json:async()=>body});
function mock({permissions=['account','guilds'],ids=[58,407,359,55],error,failNames=false,leaders=[LEADER]}={}){
 const calls=[];
 const fetcher=async(url,opts)=>{
  const u=new URL(url); calls.push({url:u,opts});
  if(u.pathname==='/v2/tokeninfo')return response({permissions});
  if(u.pathname==='/v2/account')return response({id:ACCOUNT,name:'Tester.1234',guilds:[LEADER,MEMBER],guild_leader:leaders});
  if(u.pathname.endsWith('/upgrades'))return error?response({},error):response(ids);
  return failNames?response({},503):response({name:u.pathname.endsWith(LEADER)?'My guild':'Member guild',tag:'TEST'});
 };return {fetcher,calls};
}
test('all 71 exact unique mapped upgrades and the two vault IDs',()=>{
 assert.equal(verifyMapping(data).length,71);assert.equal(UPGRADE_MAP[53].id,55);assert.equal(UPGRADE_MAP[70].id,78);
 assert.throws(()=>verifyMapping({...data,steps:data.steps.map((s,i)=>i===0?{...s,name:'wrong'}:s)}));
});
test('connect validates permissions and discovers roles; no key on public requests',async()=>{
 const {fetcher,calls}=mock();const a=await connectAccount(key,fetcher);
 assert.equal(a.name,'Tester.1234');assert.deepEqual(a.missing,[]);assert.equal(a.guilds[0].leader,true);assert.equal(a.guilds[1].leader,false);
 assert.equal(calls[0].url.searchParams.get('access_token'),key);assert.equal(calls[1].url.searchParams.get('access_token'),key);
 for(const c of calls){assert.equal(c.url.origin,'https://api.guildwars2.com');assert.equal(c.opts.mode,'cors');assert.equal(c.opts.credentials,'omit');assert.equal(c.opts.referrerPolicy,'no-referrer');assert.equal(c.opts.headers,undefined);}
 assert.equal(calls[2].url.searchParams.has('access_token'),false);assert.equal(calls[3].url.searchParams.has('access_token'),false);
});
test('missing permissions and nonleader prevent private requests',async()=>{
 let m=mock({permissions:['account']});let a=await connectAccount(key,m.fetcher);
 assert.deepEqual(a.missing,['guilds']);await assert.rejects(syncGuild({key,account:a,guildId:LEADER,fetcher:m.fetcher}),e=>e.code==='permissions');
 m=mock();a=await connectAccount(key,m.fetcher);await assert.rejects(syncGuild({key,account:a,guildId:MEMBER,fetcher:m.fetcher}),e=>e.code==='leader');
 assert.equal(m.calls.some(c=>c.url.pathname.endsWith('/upgrades')),false);
});
test('API snapshot derives exact confirmations, optional expedition, and preserves manual state',async()=>{
 const {fetcher}=mock();const a=await connectAccount(key,fetcher);
 const s=await syncGuild({key,account:a,guildId:LEADER,fetcher});
 assert.equal(s.guildName,'My guild [TEST]');assert.equal(JSON.stringify(s).includes(key),false);
 const p=interpretSnapshot(s);assert.deepEqual(p.confirmed,[2,3,54]);assert.deepEqual(p.skipped,[1]);assert.equal(p.slots,150);
 const manual={...freshState(),completed:[5],owned:{19709:12}};
 const active=effectiveState(manual,s);assert.deepEqual(active.completed,[1,2,3,54]);assert.deepEqual(manual.completed,[5]);assert.equal(active.owned['19709'],12);
 assert.equal(aggregate(data,active).next.step,4);
 assert.equal(effectiveState(manual,null),manual);
 assert.equal(interpretSnapshot({...s,ids:[58,55,78]}).slots,250);
 assert.equal(interpretSnapshot({...s,ids:[]}).slots,0);
 assert.equal(interpretSnapshot({...s,ids:[1202,407]}).skipped.length,0);
});
test('API rejects unauthorized, forbidden, unavailable, rate limited and malformed payloads',async()=>{
 for(const error of [401,403,404,429,503]){
  const m=mock({error});const a=await connectAccount(key,m.fetcher);
  await assert.rejects(syncGuild({key,account:a,guildId:LEADER,fetcher:m.fetcher}),e=>e.code===error&&!e.message.includes(key));
 }
 const m=mock({ids:{text:'invalid'}});const a=await connectAccount(key,m.fetcher);
 await assert.rejects(syncGuild({key,account:a,guildId:LEADER,fetcher:m.fetcher}),e=>e.code==='response');
 await assert.rejects(request('account',{key,fetcher:async()=>{throw new Error(key);}}),e=>e.code==='network'&&!e.message.includes(key));
});
test('guild lookup outage falls back to ID, stored snapshot validation excludes secrets',async()=>{
 const m=mock({failNames:true});const a=await connectAccount(key,m.fetcher);assert.equal(a.guilds[0].name,LEADER);
 const snap=await syncGuild({key,account:a,guildId:LEADER,fetcher:m.fetcher});
 assert.equal(normalizeSnapshot({...snap,key}).key,undefined);assert.equal(normalizeSnapshot({...snap,ids:['bad']}),null);
 assert.equal(normalizeSnapshot({...snap,accountId:[ACCOUNT]}),null);
});
