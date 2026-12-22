// Lightweight DOM stub for rendering/event smoke checks. Not a substitute for real-browser layout or interaction testing.
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import assert from 'node:assert/strict';
test('UI renders source data and handles manual state changes in a simulated DOM',async()=>{
 const data=JSON.parse(readFileSync(new URL('../public_html/assets/v0.6.0-public.1/gw2-roadmap.json',import.meta.url)));
 const listeners={}, windowListeners={}, els=new Map(), store=new Map();
 function el(id){if(!els.has(id))els.set(id,{id,innerHTML:'',textContent:'',dataset:{},classList:{toggle(){},add(){},remove(){}},addEventListener(){},setAttribute(){},removeAttribute(){},focus(){}});return els.get(id);}
 globalThis.document={querySelector:s=>el(s),querySelectorAll:()=>[],addEventListener:(t,fn)=>listeners[t]=fn,activeElement:null,title:'',getElementById:s=>el(s)};
 globalThis.window={addEventListener:(t,fn)=>windowListeners[t]=fn,scrollTo(){}};
 let hash='';globalThis.location={get hash(){return hash},set hash(v){hash=v.startsWith('#')?v:'#'+v}};
 globalThis.localStorage={getItem:k=>store.get(k)??null,setItem:(k,v)=>store.set(k,v)};
 globalThis.fetch=async()=>({ok:true,json:async()=>data});
 globalThis.requestAnimationFrame=fn=>fn();
 const originalTimeout=globalThis.setTimeout;globalThis.setTimeout=()=>0;
 await import('../public_html/assets/v0.6.0-public.1/app.js'); await Promise.resolve();await Promise.resolve();
 assert.match(el('#view').innerHTML,/Guild vault overview/);
 assert.match(el('#view').innerHTML,/1,739 gold, 87 silver, 8 copper/);
 const event=(action,step)=>({target:{closest:()=>({dataset:{action,step:String(step)}})}});
 listeners.click(event('toggle-step',1));assert.match(el('#view').innerHTML,/Guild Hall Obtained/);
 listeners.click(event('toggle-step',2));assert.match(el('#view').innerHTML,/Tavern Restoration 1/);assert.match(el('#view').innerHTML,/250 <span class="stack-note">\(1 stack\)<\/span> required/);
 listeners.click(event('shop-step',3));windowListeners.hashchange();
 assert.match(el('#view').innerHTML,/Step 3: Tavern Restoration 1/);
 listeners.change({target:{dataset:{owned:'19709'},value:'250'}});
 assert.equal(JSON.parse(store.get('gw2-vault-planner-v1')).owned['19709'],250);
 assert.match(el('#view').innerHTML,/value="250"/);
 listeners.click(event('toggle-step',3));
 globalThis.location.hash='#dashboard';windowListeners.hashchange();
 assert.match(el('#view').innerHTML,/Mine Excavation 1/);
 assert.deepEqual(JSON.parse(store.get('gw2-vault-planner-v1')).completed,[1,2,3]);
 globalThis.location.hash='#roadmap';windowListeners.hashchange();
 assert.match(el('#view').innerHTML,/Deep Cave/);assert.match(el('#view').innerHTML,/class="upgrade-card is-done"/);
 globalThis.setTimeout=originalTimeout;
});
