import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {freshState,normalizeState,validateData,aggregate,stepRequirements,unmetPrerequisites} from '../public_html/assets/v0.6.0-public.1/model.js';
const data=validateData(JSON.parse(readFileSync(new URL('../public_html/assets/v0.6.0-public.1/gw2-roadmap.json',import.meta.url))));
test('matches source route and totals',()=>{
 const s=aggregate(data,freshState());
 assert.equal(s.count,0); assert.equal(s.slots,50);assert.equal(s.next.step,1);
 assert.equal(s.directCopper,2000000);assert.equal(s.totalCopper,17398708);assert.equal(s.favor,19175);assert.equal(s.aetherium,129250);assert.equal(s.rows.length,100);
 assert.equal(data.steps.flatMap(x=>x.materials).length,426);
});
test('out-of-order completion removes only completed step materials and costs',()=>{
 const st=freshState(), base=aggregate(data,st);st.completed=[3]; const s=aggregate(data,st);
 assert.equal(s.next.step,1);assert.equal(s.count,1);assert.equal(s.outOfOrder,true);
 assert.equal(s.favor,base.favor-100);
 assert.equal(s.rows.find(x=>x.item.id===19709).quantity,base.rows.find(x=>x.item.id===19709).quantity-250);
 assert.equal(s.totalCopper,base.totalCopper-459765);
});
test('per-step shortage and ownership without double counting',()=>{
 const st=freshState();st.owned[19709]=200;
 assert.equal(stepRequirements(data.steps[2],data,st).find(r=>r.item.id===19709).missing,50);
 const s=aggregate(data,st),b=aggregate(data,freshState());
 assert.equal(s.rows.find(r=>r.item.id===19709).missing,b.rows.find(r=>r.item.id===19709).missing-200);
 st.completed=[3];assert.equal(stepRequirements(data.steps[2],data,st).find(r=>r.item.id===19709).missing,0);
});
test('bank milestones are based on checked unlocks',()=>{
 const st=freshState();st.completed=[71];assert.equal(aggregate(data,st).slots,50);
 st.completed=[54];assert.equal(aggregate(data,st).slots,150);
 st.completed=[54,71];assert.equal(aggregate(data,st).slots,250);
});
test('all complete has zero remaining costs',()=>{
 const st=freshState();st.completed=data.steps.map(s=>s.step);const s=aggregate(data,st);
 assert.equal(s.slots,250);assert.equal(s.next,null);assert.equal(s.totalCopper,0);assert.equal(s.favor,0);assert.equal(s.aetherium,0);assert.equal(s.missingTypes,0);
});
test('legacy price overrides are ignored and removed on normalization',()=>{
 const st=freshState();st.prices[19709]=0;
 assert.equal(aggregate(data,st).rows.find(r=>r.item.id===19709).estimatedCopper,aggregate(data,freshState()).rows.find(r=>r.item.id===19709).estimatedCopper);
 assert.equal(aggregate(data,st).rows.find(r=>r.item.id===19925).estimatedCopper,null);
 assert.deepEqual(normalizeState(st,data).prices,{});
});
test('prerequisite inspection and local state validation',()=>{
 const st=freshState();assert.deepEqual(unmetPrerequisites(data.steps[2],data,st),['Guild Hall Obtained']);
 st.completed=[2];assert.deepEqual(unmetPrerequisites(data.steps[2],data,st),[]);
 const invalid=normalizeState({version:1,completed:[1,1,71,72,'4'],owned:{19709:'20',bad:5,19925:-3},favor:9000,aetherium:-5,prices:{19709:0}},data);
 assert.deepEqual(invalid.completed,[1,71]);assert.equal(invalid.owned[19709],20);assert.equal(invalid.owned[19925],undefined);assert.equal(invalid.favor,6000);assert.equal(invalid.aetherium,0);
});
