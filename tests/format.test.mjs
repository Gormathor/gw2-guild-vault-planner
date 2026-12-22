import {test} from 'node:test';
import assert from 'node:assert/strict';
import {coinParts,coinText,coinHtml,stackText,quantityHtml,shoppingCSVRows} from '../public_html/assets/v0.6.0-public.1/format.js';
test('integer copper conversion preserves exact units and boundaries',()=>{
 for (const [v,parts] of [[0,[0,0,0]],[1,[0,0,1]],[99,[0,0,99]],[100,[0,1,0]],[9999,[0,99,99]],[10000,[1,0,0]],[107600,[10,76,0]],[17398708,[1739,87,8]]]){
  assert.deepEqual(coinParts(v),parts);
  assert.equal(parts[0]*10000+parts[1]*100+parts[2],v);
 }
 assert.equal(coinText(17398708),'1,739 g 87 s 8 c');
 assert.equal(coinText(null),'');assert.equal(coinHtml(null),'Unpriced');
 assert.match(coinHtml(10001),/1 gold, 0 silver, 1 copper/);assert.doesNotMatch(coinHtml(10001),/class="coin coin-silver"/);assert.match(coinHtml(0),/class="coin coin-copper"/);
 assert.throws(()=>coinParts(1.5));
});
test('250-item stack boundaries and exact totals',()=>{
 for (const [v,label] of [[0,'0'],[249,'249'],[250,'1 stack'],[251,'1 stack + 1'],[500,'2 stacks'],[1280,'5 stacks + 30']])assert.equal(stackText(v),label);
 assert.match(quantityHtml(1280),/1,280.*5 stacks \+ 30/);
 assert.doesNotMatch(quantityHtml(249),/stack/);
});
test('CSV preserves numeric quantities and exact copper, adds stack and native currency labels',()=>{
 const row={item:{id:123,name:'Test'},quantity:1280,stock:300,owned:250,donated:0,missing:1030,priceCopper:101,buy:99,sell:101,estimatedCopper:104030,unpricedQty:0,source:'Instant buy',locations:[{location:'Bank',count:300}]};
 const [header,data]=shoppingCSVRows([row]);
 const fields=Object.fromEntries(header.map((k,i)=>[k,data[i]]));
 assert.equal(fields.Required,1280);assert.equal(fields['Required stacks'],'5 stacks + 30');
 assert.equal(fields.Missing,1030);assert.equal(fields['Missing stacks'],'4 stacks + 30');
 assert.equal(fields['Known cost (copper)'],104030);assert.equal(fields['Known cost (g/s/c)'],'10 g 40 s 30 c');
 assert.equal(fields['Unit estimate (g/s/c)'],'0 g 1 s 1 c');
 assert.equal(fields.Locations,'Bank: 300 (1 stack + 50)');
});
