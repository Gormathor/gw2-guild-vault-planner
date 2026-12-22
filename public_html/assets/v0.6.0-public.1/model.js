import {quoteMaterial} from './market.js';
import {UPGRADE_MAP} from './upgrade-map.js';
// The data model is deliberately independent of the UI for testing and later API integration.
export const STORAGE_KEY = 'gw2-vault-planner-v1';
export const integer = v => Math.max(0, Math.min(1_000_000_000, Math.floor(Number(v) || 0)));
export const copper = v => Math.round(Number(v) * 10000);
export const freshState = () => ({version:1, completed:[], owned:{}, favor:0, aetherium:0, prices:{}});
export function normalizeState(raw, data) {
  const clean=freshState();
  if (!raw || typeof raw!=='object' || raw.version!==1) return clean;
  const ids=new Set(data.steps.map(s=>s.step));
  clean.completed=[...new Set((Array.isArray(raw.completed)?raw.completed:[]).filter(n=>Number.isInteger(n)&&ids.has(n)))].sort((a,b)=>a-b);
  for(const id of Object.keys(data.items)){
    const qty=integer(raw.owned?.[id]);
    if(qty)clean.owned[id]=qty;
  }
  clean.favor=Math.min(6000,integer(raw.favor));
  clean.aetherium=Math.min(5000,integer(raw.aetherium));
  return clean;
}
export function validateData(data){
  if(data?.schemaVersion!==1||!Array.isArray(data.steps)||!data.items||data.steps.length!==71) throw new Error('Unsupported or incomplete roadmap data.');
  const known=new Set(data.assumptions.startingPrerequisiteNames);
  for(const [index,s] of data.steps.entries()){
    if(s.step!==index+1||!Array.isArray(s.materials)||!Array.isArray(s.prerequisiteNames)||s.prerequisiteNames.some(p=>!known.has(p)))throw new Error('Invalid step '+s.step);
    for(const n of ['favor','aetherium','directGold','guildExperienceAfter'])if(!Number.isFinite(s[n])||s[n]<0)throw new Error('Invalid step resource');
    const seen=new Set();
    for(const m of s.materials){
      if(!data.items[m.itemId]||!Number.isInteger(m.quantity)||m.quantity<=0||seen.has(m.itemId))throw new Error('Invalid material data at step '+s.step);
      seen.add(m.itemId);
    }
    known.add(s.name);
  }
  for(const [id,item] of Object.entries(data.items)){
    if(String(item.id)!==id||!item.name||!(item.estimatedUnitGold===null||Number.isFinite(item.estimatedUnitGold)&&item.estimatedUnitGold>=0))throw new Error('Invalid item '+id);
  }
  return data;
}
export function unitPrice(item,state){return quoteMaterial(item,state,0).price;}
// A single allocation pass over the route: each donated or personal unit is consumed at most once.
export function allocate(data,state){
  const done=new Set(state.completed), personal={...state.owned}, treasury=Object.fromEntries(Object.entries(state.treasury||{}).map(([id,t])=>[id,t.count]));
  const upgradeIds=new Map(UPGRADE_MAP.map(x=>[x.step,x.id])), steps=new Map(), totals={};
  for(const s of data.steps){
    const rows=[];
    for(const m of s.materials){
      const id=m.itemId, item=data.items[id], stock=state.owned[id]||0;
      const total=totals[id]??={full:0,quantity:0,owned:0,donated:0,missing:0};
      const offset=total.missing;
      total.full+=m.quantity;
      let donated=0,owned=0,missing=0;
      if(!done.has(s.step)){
        const eligible=state.treasury?.[id]?.eligible?.[upgradeIds.get(s.step)]||0;
        donated=Math.min(m.quantity,eligible,treasury[id]||0);
        treasury[id]=(treasury[id]||0)-donated;
        owned=Math.min(m.quantity-donated,personal[id]||0);
        personal[id]=(personal[id]||0)-owned;
        missing=m.quantity-donated-owned;
        total.quantity+=m.quantity;total.donated+=donated;total.owned+=owned;total.missing+=missing;
      }
      rows.push({item,quantity:m.quantity,owned,donated,stock,treasuryStock:state.treasury?.[id]?.count||0,locations:state.locations?.[id]||[],missing,...quoteMaterial(item,state,missing,offset),historical:done.has(s.step)});
    }
    steps.set(s.step,rows);
  }
  const rows=Object.values(data.items).map(item=>{
    const t=totals[item.id]||{full:0,quantity:0,owned:0,donated:0,missing:0};
    return {...t,item,stock:state.owned[item.id]||0,treasuryStock:state.treasury?.[item.id]?.count||0,locations:state.locations?.[item.id]||[],...quoteMaterial(item,state,t.missing)};
  });
  return {steps,rows};
}
export function stepRequirements(step,data,state,allocation){
  return (allocation||allocate(data,state)).steps.get(step.step)||[];
}
export function aggregate(data,state){
  const done=new Set(state.completed), pending=data.steps.filter(s=>!done.has(s.step)), next=pending[0]||null;
  const allocation=allocate(data,state),rows=allocation.rows;
  const sum=(arr,key)=>arr.reduce((v,r)=>v+r[key],0);
  const directCopper=pending.reduce((v,s)=>v+copper(s.directGold),0);
  const materialCopper=rows.reduce((v,r)=>v+(r.estimatedCopper??0),0);
  const slots=data.assumptions.startingBankSlots+(done.has(54)?100:0)+(done.has(54)&&done.has(71)?100:0);
  const routeXp=10+data.steps.reduce((v,s,i)=>v+(done.has(s.step)?s.guildExperienceAfter-(i===0?10:data.steps[i-1].guildExperienceAfter):0),0);
  return {done,pending,next,rows,allocation,slots,routeXp,count:done.size,total:data.steps.length,percentage:done.size/data.steps.length*100,
    directCopper,materialCopper,totalCopper:directCopper+materialCopper,favor:sum(pending,'favor'),aetherium:sum(pending,'aetherium'),
    unknownCount:rows.filter(r=>r.unpricedQty>0).length,missingTypes:rows.filter(r=>r.missing>0).length,
    outOfOrder:next!==null&&state.completed.some(n=>n>next.step)};
}
export function unmetPrerequisites(step,data,state){
  const known=new Set(data.assumptions.startingPrerequisiteNames);
  for(const s of data.steps)if(state.completed.includes(s.step))known.add(s.name);
  return step.prerequisiteNames.filter(p=>!known.has(p));
}
