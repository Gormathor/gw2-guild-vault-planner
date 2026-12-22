import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {syncStock,applyStock,stockFor,normalizeStock,parseTreasury,parseWallet,parseGuildResources} from '../public_html/assets/v0.6.0-public.1/inventory.js';
import {aggregate,freshState,stepRequirements} from '../public_html/assets/v0.6.0-public.1/model.js';
const data=JSON.parse(readFileSync(new URL('../public_html/assets/v0.6.0-public.1/gw2-roadmap.json',import.meta.url)));
const acc='aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',guild='bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';
const key='mock-inventory-key-never-persisted', account={id:acc,permissions:['account','guilds','inventories','characters','wallet'],guilds:[{id:guild,leader:true}]};
function fixture({fail=[],bank=40,treasury=60,permissions=account.permissions,other=false}={}){
 const calls=[],fetcher=async(url,options)=>{
   const u=new URL(url),p=decodeURIComponent(u.pathname.slice(4));calls.push(p);
   assert.equal(u.searchParams.get('access_token'),key);assert.equal(options.mode,'cors');assert.equal(options.credentials,'omit');
   const result=(data,status=200)=>({ok:status===200,status,json:async()=>data});
   if(fail.includes(p))return result({},503);
   if(p==='account/bank')return result([null,{id:19709,count:bank},{id:999999,count:500,upgrades:[19709]}]);
   if(p==='account/materials')return result([{id:19709,count:100,category:1},{id:19684,count:0,category:1}]);
   if(p==='account/inventory')return result([{id:19709,count:10,binding:'Account'}]);
   if(p==='characters')return result(['A One','A One','B Two']);
   if(p==='characters/A One/inventory')return result({bags:[null,{id:19709,inventory:[null,{id:19709,count:30,binding:'Character',bound_to:'A One'}]}],equipment:[{id:19709,count:1000}]});
   if(p==='characters/B Two/inventory')return result({bags:[{id:1,inventory:[{id:19709,count:5}]}]});
   if(p==='account/wallet')return result([{id:1,value:1234567},{id:5,value:1000}]);
   if(p.endsWith('/treasury'))return result([{item_id:19709,count:treasury,needed_by:[{upgrade_id:359,count:250},{upgrade_id:285,count:200}]}]);
   if(p==='guild/'+guild)return result({level:6,favor:1000,aetherium:'3000'});
   throw new Error('unexpected path');
 };
 return {fetcher,calls,account:{...account,id:other?'cccccccc-cccc-cccc-cccc-cccccccccccc':acc,permissions}};
}
const date1=()=>new Date('2026-12-22T00:00:00Z'),date2=()=>new Date('2026-12-22T00:05:00Z');
const sync=(m,previous,now=date1)=>syncStock({key,account:m.account,guildId:guild,items:data.items,previous,fetcher:m.fetcher,now});
test('all endpoints: exact stack IDs, account-bound and soulbound, null slots, unique characters, no equipped gear',async()=>{
 const m=fixture(),s=await sync(m);
 assert.equal(s.inventory.status,'fresh');assert.equal(s.inventory.value.owned[19709],185);
 assert.deepEqual(s.inventory.value.locations[19709].map(x=>x.count),[40,100,10,30,5]);
 assert.equal(m.calls.filter(p=>p==='characters/A One/inventory').length,1);
 assert.equal(s.wallet.value,1234567);assert.equal(s.resources.value.favor,1000);assert.equal(s.resources.value.aetherium,3000);assert.equal(s.treasury.value[19709].count,60);
 assert.ok(!JSON.stringify(s).includes(key));assert.deepEqual(normalizeStock(JSON.parse(JSON.stringify(s)),data.items),s);
});
test('treasury and personal allocation only once across route, with actual per-step cost reduction',async()=>{
 const s=await sync(fixture()),manual={...freshState(),completed:[1,2],owned:{19709:999}};
 const effective=applyStock(manual,s),stats=aggregate(data,effective);
 const row=stepRequirements(data.steps[2],data,effective,stats.allocation).find(r=>r.item.id===19709);
 assert.deepEqual([row.donated,row.owned,row.missing,row.stock],[60,185,5,185]);
 const next=stepRequirements(data.steps[3],data,effective,stats.allocation).find(r=>r.item.id===19709);
 assert.deepEqual([next.donated,next.owned,next.missing],[0,0,200]);
 const aggregateRow=stats.rows.find(r=>r.item.id===19709);
 assert.equal(aggregateRow.donated,60);assert.equal(aggregateRow.owned,185);
 assert.equal(aggregateRow.missing,aggregateRow.quantity-245);
 assert.equal(manual.owned[19709],999);assert.equal(effective.favor,1000);assert.equal(effective.walletCopper,1234567);
 const override=applyStock(manual,s,true);assert.equal(override.owned[19709],999);
 // No eligible route upgrade: treasury stock is not credited.
 const noEligibility={...effective,treasury:{19709:{count:10000,eligible:{999:10000}}}};
 assert.equal(aggregate(data,noEligibility).rows.find(r=>r.item.id===19709).donated,0);
 // Completed step does not consume stock; next unfinished receives it.
 const shifted=aggregate(data,{...effective,completed:[1,2,3]});assert.equal(shifted.allocation.steps.get(4).find(r=>r.item.id===19709).donated,60);
});
test('fresh successful inventory locations retained on partial failure without stale double counting',async()=>{
 const old=await sync(fixture());
 const next=await sync(fixture({bank:0,treasury:100,fail:['characters/B Two/inventory']}),old,date2);
 assert.equal(next.inventory.status,'partial');assert.equal(next.treasury.status,'fresh');
 assert.equal(next.inventory.value.owned[19709],140);assert.equal(next.treasury.value[19709].count,100);
 assert.equal(next.inventory.at,next.treasury.at);assert.ok(next.inventory.errors.length);
 const treasuryFails=await sync(fixture({bank:100,fail:['guild/'+guild+'/treasury']}),old,date2);
 assert.equal(treasuryFails.inventory.status,'fresh');assert.equal(treasuryFails.treasury.status,'unavailable');
 assert.equal(treasuryFails.inventory.value.owned[19709],245);assert.equal(treasuryFails.treasury.value,null);
});
test('initial partial inventory is fresh-only and marked partial; cannot borrow across accounts',async()=>{
 const old=await sync(fixture());
 const m=fixture({other:true,fail:['characters/B Two/inventory']});
 const partial=await sync(m,old,date2);
 assert.equal(partial.inventory.status,'partial');assert.equal(partial.inventory.value.owned[19709],180);
 assert.equal(stockFor(partial,{accountId:acc,guildId:guild}),null);
 assert.equal(stockFor(partial,{accountId:m.account.id,guildId:guild}),partial);
});
test('missing permission does not call restricted endpoint; independent wallet/resource/treasury survive',async()=>{
 const m=fixture({permissions:['account','guilds','wallet']});const s=await sync(m);
 assert.equal(s.inventory.status,'unavailable');assert.equal(s.wallet.status,'fresh');assert.equal(s.treasury.status,'fresh');
 assert.ok(!m.calls.includes('account/bank'));assert.ok(!m.calls.includes('characters'));
 const manual={...freshState(),owned:{19709:20}};
 const fallback=applyStock(manual,s);assert.equal(fallback.inventorySource,'manual');assert.equal(fallback.owned[19709],20);assert.deepEqual(fallback.treasury,{});
 const explicitlyManual=applyStock(manual,s,true);assert.equal(explicitlyManual.treasury[19709].count,60);
});
test('no character permission reads other inventory sources as partial, wallet failure keeps independent old value',async()=>{
 const prev=await sync(fixture());
 const m=fixture({permissions:['account','guilds','inventories'],fail:['account/wallet']});
 const fresh=await sync(m);assert.equal(fresh.inventory.status,'partial');assert.equal(fresh.inventory.value.owned[19709],150);assert.equal(fresh.wallet.value,null);
 const next=await sync(m,prev,date2);assert.equal(next.wallet.status,'stale');assert.equal(next.wallet.value,1234567);
 assert.equal(next.resources.status,'fresh');
});
test('malformed and duplicate treasury rows, malformed wallet and resources fail closed',()=>{
 assert.throws(()=>parseTreasury([{item_id:19709,count:1,needed_by:[]},{item_id:19709,count:1,needed_by:[]}],data.items));
 assert.throws(()=>parseWallet([{id:1,value:-2}]));assert.throws(()=>parseWallet([]));
 assert.throws(()=>parseGuildResources({favor:0,aetherium:null,level:0}));
 assert.equal(parseWallet([{id:1,value:0}]),0);
});

test('account-bound Airship Oil on other characters counts by exact ID and survives cached reload',async()=>{
 const m=fixture(),base=m.fetcher;
 m.fetcher=async(url,opts)=>{
  const p=decodeURIComponent(new URL(url).pathname.slice(4));
  const result=data=>({ok:true,status:200,json:async()=>data});
  if(p==='characters/A One/inventory')return result({bags:[null,{inventory:[{id:69434,count:250,binding:'Account'},{id:999999},{id:69434,count:17,binding:'Account'}]}]});
  if(p==='characters/B Two/inventory')return result({bags:[{inventory:[{id:69434,count:28,binding:'Account'}]}]});
  return base(url,opts);
 };
 const s=await sync(m);
 assert.equal(s.inventory.status,'fresh');
 assert.equal(s.inventory.value.owned[69434],295);
 assert.deepEqual(s.inventory.value.locations[69434],[{location:'Character: A One',count:267},{location:'Character: B Two',count:28}]);
 assert.equal(s.scan.charactersDiscovered,2);
 assert.equal(s.scan.sources.filter(r=>r.name.startsWith('Character: ')&&r.ok).length,2);
 const cached=normalizeStock(JSON.parse(JSON.stringify(s)),data.items);
 assert.equal(cached.inventory.value.owned[69434],295);
 const state=applyStock({...freshState(),completed:[1,2,3,4,5]},cached);
 const row=stepRequirements(data.steps[5],data,state).find(r=>r.item.id===69434);
 assert.equal(row.missing,0);assert.equal(row.owned,20);
});
test('scan diagnosis explicitly marks unavailable character sources',async()=>{
 const s=await sync(fixture({fail:['characters/B Two/inventory']}));
 assert.equal(s.scan.charactersDiscovered,2);
 assert.equal(s.scan.sources.find(r=>r.name==='Character: B Two').ok,false);
 assert.equal(s.scan.sources.find(r=>r.name==='Character: B Two').units,null);
 assert.equal(s.inventory.status,'partial');
});
