import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {refreshMarket,normalizeMarket,quoteMaterial} from '../public_html/assets/v0.6.0-public.1/market.js';
import {aggregate,freshState} from '../public_html/assets/v0.6.0-public.1/model.js';
const data=JSON.parse(readFileSync(new URL('../public_html/assets/v0.6.0-public.1/gw2-roadmap.json',import.meta.url)));
const at='2026-12-22T00:00:00.000Z';
const item=data.items[19709];
const listing={kind:'listed',at,stale:false,buys:[{price:80,quantity:1}],sells:[{price:100,quantity:250},{price:120,quantity:200}]};
test('instant buy consumes cheapest sell tiers, tracks unpriced quantities and honors offsets',()=>{
 const state={...freshState(),market:{entries:{19709:listing}},marketMode:'instant'};
 let q=quoteMaterial(item,state,300);
 assert.equal(q.estimatedCopper,31000);assert.equal(q.unpricedQty,0);assert.equal(q.price,.01);assert.equal(q.priceCopper,100);assert.equal(q.buy,80);assert.equal(q.sell,100);
 q=quoteMaterial(item,state,250,250);assert.equal(q.estimatedCopper,24000);assert.equal(q.unpricedQty,50);
 q=quoteMaterial(item,state,100,450);assert.equal(q.estimatedCopper,null);assert.equal(q.unpricedQty,100);
});
test('route-wide totals equal sum of step quotes when supply tiers are used only once',()=>{
 const s=aggregate(data,{...freshState(),market:{entries:{19709:listing}},marketMode:'instant'});
 const row=s.rows.find(r=>r.item.id===19709);
 assert.equal(row.estimatedCopper,49000);
 assert.equal(row.unpricedQty,row.missing-450);
 const allocated=[...s.allocation.steps.values()].flat().filter(r=>r.item.id===19709);
 assert.equal(allocated.reduce((v,r)=>v+(r.estimatedCopper??0),0),row.estimatedCopper);
 assert.equal(allocated.reduce((v,r)=>v+r.unpricedQty,0),row.unpricedQty);
 assert.ok(s.unknownCount>0);
});
test('buy order estimates, no bid, vendor fallback, ignored legacy override and bound items',()=>{
 const st={...freshState(),market:{entries:{19709:listing,19925:{kind:'bound',at},19663:listing}},marketMode:'order'};
 assert.equal(quoteMaterial(item,st,1000).estimatedCopper,80000);
 assert.equal(quoteMaterial(data.items[19925],st,2).source,'Bound · acquire elsewhere');
 assert.equal(quoteMaterial(data.items[19925],st,2).unpricedQty,2);
 assert.equal(quoteMaterial(data.items[19663],st,2).source,'Vendor estimate');
 assert.equal(quoteMaterial(data.items[19663],st,2).estimatedCopper,5120);
 assert.equal(quoteMaterial(item,{...st,prices:{19709:0}},20).estimatedCopper,1600);
 assert.equal(quoteMaterial(item,{...st,market:{entries:{19709:{...listing,buys:[]}}}},20).unpricedQty,20);
});
test('metadata, partial listing replies, sorted/merged tiers, no API key',async()=>{
 const calls=[];const m=await refreshMarket(data,null,{now:()=>new Date(at),fetcher:async(url,opts)=>{
  const u=new URL(url),ids=u.searchParams.get('ids').split(',').map(Number);calls.push({u,ids});
  assert.equal(u.searchParams.has('access_token'),false);assert.equal(opts.credentials,'omit');
  if(u.pathname.endsWith('/items'))return {ok:true,json:async()=>ids.map(id=>({id,flags:id===19925?['AccountBound']:[]}))};
  return {ok:true,status:206,json:async()=>ids.includes(19709)?[{id:19709,buys:[{unit_price:70,quantity:2},{unit_price:80,quantity:3}],sells:[{unit_price:120,quantity:10},{unit_price:100,quantity:100},{unit_price:100,quantity:50}]}]:[]};
 }});
 assert.equal(m.entries[19925].kind,'bound');assert.equal(m.entries[19709].kind,'listed');assert.equal(m.entries[19684].kind,'unlisted');
 assert.deepEqual(m.entries[19709].sells,[{price:100,quantity:150},{price:120,quantity:10}]);
 assert.equal(m.entries[19709].buys[0].price,80);assert.equal(calls.filter(c=>c.u.pathname.endsWith('/listings')).some(c=>c.ids.includes(19925)),false);
 assert.equal(m.errors.length,0);assert.deepEqual(normalizeMarket(m,data.items),m);
});
test('failed batches retain only previous quotes flagged cached; unknown items use labeled original estimates',async()=>{
 const prev={entries:{19709:listing,19925:{kind:'bound',at,stale:false,buys:[],sells:[]}},updatedAt:at,errors:[]};
 const m=await refreshMarket(data,prev,{fetcher:async()=>({ok:false,status:503}),now:()=>new Date('2026-12-22T00:05:00Z')});
 assert.equal(m.entries[19709].stale,true);assert.equal(m.entries[19709].at,at);assert.equal(m.entries[19684].kind,'unknown');
 assert.equal(quoteMaterial(item,{...freshState(),market:m},5).source,'Cached instant buy');
 assert.equal(quoteMaterial(data.items[19684],{...freshState(),market:m},5).source,'Original estimate');
 assert.ok(m.errors.length);
});
