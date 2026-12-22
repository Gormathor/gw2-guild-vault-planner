import {coinHtml as gold, quantityHtml as q, stackText, shoppingCSVRows} from './format.js';
import {MARKET_KEY, MARKET_MODE_KEY, normalizeMarket, refreshMarket} from './market.js';
import {STOCK_KEY, STOCK_OVERRIDE_KEY, syncStock, stockFor, stockIssues, applyStock, normalizeStock} from './inventory.js';
import {SYNC_KEY, cooldownRemaining, verifyMapping, connectAccount, syncGuild, normalizeSnapshot, interpretSnapshot, effectiveState} from './api.js';
import {STORAGE_KEY, freshState, normalizeState, validateData, integer, copper, aggregate, stepRequirements, unmetPrerequisites} from './model.js';
const $=s=>document.querySelector(s);
const h=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const n=v=>Number(v).toLocaleString('en-US');
const wiki=url=>typeof url==='string'&&url.startsWith('https://wiki.guildwars2.com/wiki/')?h(url):'https://wiki.guildwars2.com/wiki/Guild_Vault';
let data,state,stats,view='dashboard',routeFilter='all',routeSearch='',materialSearch='',materialScope='all',missingOnly=false,sort='cost',acquisitionFilter='all',expanded=new Set(),toastTimer;
let storageAvailable=true;
const REFRESH_MS=300000, MAX_BACKOFF=1800000;
const backoff=failures=>Math.min(MAX_BACKOFF,REFRESH_MS*2**Math.min(3,failures));
const inactive=()=>document.hidden===true||globalThis.navigator?.onLine===false;
let marketFailures=0,marketNext=0,accountFailures=0,accountNext=0;
let market=null,marketMode='instant',marketBusy=false,marketError=false,marketSaved=true;
function readMarket(){
  try{
    market=normalizeMarket(JSON.parse(localStorage.getItem(MARKET_KEY)),data.items);
    const age=Date.now()-Date.parse(market.updatedAt);
    const fresh=age>=0&&age<REFRESH_MS&&!market.errors.length;
    if(!fresh)for(const e of Object.values(market.entries))e.stale=true;
    else marketNext=Date.parse(market.updatedAt)+REFRESH_MS;
    marketMode=localStorage.getItem(MARKET_MODE_KEY)==='order'?'order':'instant';
  }catch{market=normalizeMarket(null,data.items);marketMode='instant';}
}
function setMarketMode(mode){
  marketMode=mode==='order'?'order':'instant';
  try{localStorage.setItem(MARKET_MODE_KEY,marketMode);}catch{}
  render();
}
function marketBanner(){
  const count=Object.values(market?.entries||{}).filter(x=>x.kind==='listed'&&!x.stale).length;
  const cached=Object.values(market?.entries||{}).some(e=>e.stale);
  const stamp=market?.updatedAt?new Date(market.updatedAt).toLocaleString():'Not refreshed yet';
  const warning=marketError||!!market?.errors?.length;
  return `<div class="market-banner"><div><strong>Trading Post</strong><span class="badge ${count&&!warning?'done':''}">${marketBusy?'Refreshing…':warning?'Partial / unavailable':count?'Live prices':cached?'Cached prices':'Original estimates'}</span><small>Last check: ${h(stamp)}${marketSaved?'':' · not saved'}</small></div><label for="market-mode">Estimate using</label><select id="market-mode" aria-label="Trading Post pricing mode"><option value="instant" ${marketMode==='instant'?'selected':''}>Instant buy</option><option value="order" ${marketMode==='order'?'selected':''}>Buy orders</option></select><button class="button secondary" data-action="market-refresh" ${marketBusy?'disabled':''}>${marketBusy?'Refreshing…':'Refresh prices'}</button></div>
  ${warning?'<p class="notice warning">Some market quotes are unavailable. Cached or original estimates are labeled; unpriced quantities are excluded.</p>':''}`;
}
async function refreshQuotes(background=false){
  if(!data||marketBusy||background&&(inactive()||Date.now()<marketNext))return;
  if(cooldownRemaining()>0){if(!background)notify('ArenaNet rate limit reached. Please wait before refreshing.');return;}
  if(globalThis.navigator?.onLine===false){if(!background)notify('Offline. Cached prices are still available.');return;}
  marketBusy=true;$('#market-banner').innerHTML=marketBanner();
  try{
    market=await refreshMarket(data,market);marketError=false;
    try{localStorage.setItem(MARKET_KEY,JSON.stringify(market));marketSaved=true;}catch{marketSaved=false;}
  }catch{marketError=true;}
  finally{marketFailures=marketError||market?.errors?.length?marketFailures+1:0;marketNext=Date.now()+backoff(marketFailures);marketBusy=false;refreshKeepingFocus();}
}
function priceDetails(r,compact=false){
  const buy=r.buy==null?'—':gold(r.buy),sell=r.sell==null?'—':gold(r.sell);
  const alternatives=r.kind==='listed'?(r.source.includes('Instant')||r.source.includes('instant')?'<span class="quote-line"><span>Buy order</span>'+buy+'</span>':r.source.includes('order')?'<span class="quote-line"><span>Instant buy</span>'+sell+'</span>':'<span class="quote-line"><span>Buy order</span>'+buy+'</span><span class="quote-line"><span>Instant buy</span>'+sell+'</span>'):'';
  return `<div class="price-details"><span class="price-source" title="${r.at?h(new Date(r.at).toLocaleString()):'Original or vendor estimate'}">${h(r.source)}${r.stale&&!r.source.startsWith('Cached')?' · cached':''}</span>${compact?'':alternatives}</div>`;
}
function costText(r){
  if(!r.missing)return gold(0);
  return r.estimatedCopper===null?'Unpriced':gold(r.estimatedCopper)+(r.unpricedQty?' + unpriced':'');
}
function walletComparison(cost,unknown){
  if(effective.walletCopper==null)return 'Connect wallet to compare';
  const delta=cost-effective.walletCopper;
  return delta>0?gold(delta)+' short of known cost':unknown?'Known cost covered; other costs unknown':gold(-delta)+' left after estimated cost';
}

let stock=null, activeStock=null, manualStock=false;
let liveSynced=false;
let snapshot=null, effective, syncInfo=null, apiKey='', account=null, selectedGuild='', apiBusy=false, apiMessage='', apiError=false, syncStored=true, generation=0, refreshTimer;
function loadSnapshot(){
  try{return normalizeSnapshot(JSON.parse(localStorage.getItem(SYNC_KEY)));}catch{return null;}
}
function saveSnapshot(next){
  snapshot=next;
  try{localStorage.setItem(SYNC_KEY,JSON.stringify(next));syncStored=true;}catch{syncStored=false;}
}
function readStock(){
  try{stock=normalizeStock(JSON.parse(localStorage.getItem(STOCK_KEY)),data);manualStock=localStorage.getItem(STOCK_OVERRIDE_KEY)==='true';}catch{stock=null;manualStock=false;}
}
function saveStock(next){
  stock=next;
  try{localStorage.setItem(STOCK_KEY,JSON.stringify(next));}catch{syncStored=false;}
}
function overrideStock(next){
  manualStock=next;
  try{localStorage.setItem(STOCK_OVERRIDE_KEY,String(next));}catch{}
  render();
}
function disconnectApi(clearSnapshot=false){
  liveSynced=false;accountNext=0;accountFailures=0;generation++;clearInterval(refreshTimer);refreshTimer=null;apiKey='';account=null;selectedGuild='';apiBusy=false;apiMessage='';apiError=false;
  if(clearSnapshot){saveSnapshot(null);saveStock(null);manualStock=false;try{localStorage.setItem(STOCK_OVERRIDE_KEY,"false");}catch{}}
}
function sourceLabel(key){
  const domain=activeStock?.[key];
  if(key==='inventory'&&manualStock)return 'Manual override';
  if(!domain?.value&&domain?.value!==0)return 'Unavailable';
  const cached=!liveSynced||apiError||!apiKey||account?.id!==snapshot?.accountId||selectedGuild!==snapshot?.guildId;
  return domain.status==='fresh'?(cached?'Cached':'Synced'):domain.status==='partial'?'Partial':domain.status==='stale'?'Stale':'Unavailable';
}
function stockNotice(){
  if(!snapshot)return '';
  if(!activeStock)return '<div class="notice">Inventory not yet synchronized. Reconnect and sync your guild to read your materials. Manual stock is shown.</div>';
  const issues=stockIssues(activeStock);
  const disconnected=!liveSynced||!apiKey||account?.id!==snapshot.accountId||selectedGuild!==snapshot.guildId;
  return `<div class="inventory-strip"><span>Inventory: <strong>${effective.inventorySource==='manual'?'Manual':sourceLabel('inventory')}</strong></span><span>Treasury: <strong>${!activeStock.inventory?.value&&!manualStock&&activeStock.treasury?.value?'Not allocated (manual fallback)':sourceLabel('treasury')}</strong></span><span>Wallet: <strong>${sourceLabel('wallet')}</strong></span><span>Guild: <strong>${sourceLabel('resources')}</strong></span>${disconnected?'<a href="#account" class="text-link">Reconnect & sync to update stock →</a>':issues.length?'<a href="#account" class="text-link">View sync issues →</a>':''}</div>${issues.length?'<div class="notice warning">Some API sources are incomplete or stale. Partial stock includes only successfully read locations, so apparent shortages may be too high. Check GW2 account before buying or donating.</div>':''}`;
}
function apiStatus(){
  if(!snapshot)return '';
  return `<div class="sync-banner"><span class="badge ${apiKey&&apiError?'':'done'}">${liveSynced&&apiKey&&account?.id===snapshot.accountId&&selectedGuild===snapshot.guildId?'API snapshot':'Cached snapshot'}</span><div><strong>${h(snapshot.guildName)}</strong><span> · ${h(snapshot.accountName)} · updated ${h(new Date(snapshot.syncedAt).toLocaleString())}${!syncStored?' · not saved locally':''}</span></div>${apiKey&&account?.id===snapshot.accountId&&selectedGuild===snapshot.guildId?`<button class="button secondary" data-action="api-sync" ${apiBusy?'disabled':''}>${apiBusy?'Syncing…':'Refresh'}</button>`:''}<a class="text-link" href="#account">Manage sync →</a></div>${!syncInfo?.hasStash?'<div class="notice warning">Guild Vault: Stash (50 slots) is not in the API response. This route assumes that upgrade already exists; acquire it separately or check guild permissions/data before following estimates.</div>':''}`;
}
function inventoryScan(){
  const scan=activeStock?.scan;
  if(!scan)return '<p class="notice">No per-character scan report yet. Reconnect and synchronize to check every character.</p>';
  const chars=scan.sources.filter(r=>r.name.startsWith('Character: '));
  const readable=chars.filter(r=>r.ok).length;
  return `<details class="scan-details" open><summary>Inventory scan · ${scan.charactersDiscovered==null?'Character list unavailable':readable+' / '+scan.charactersDiscovered+' characters read'}</summary><p class="small muted">Last attempt: ${h(new Date(scan.at).toLocaleString())}. Matched counts are roadmap items only; an unsuccessful source is not proof of zero stock.</p><div class="scan-list">${scan.sources.map(r=>`<div><span>${h(r.name)}</span><span class="${r.ok?'good':'bad'}">${r.ok?'✓ '+n(r.matched)+' types · '+n(r.units)+' items':h(r.error||'Unavailable')}</span></div>`).join('')}</div></details>`;
}
function accountView(){
  const g=account?.guilds.find(x=>x.id===selectedGuild);
  const permissions=account?.permissions||[];
  const eligible=g?.leader&&!account?.missing.length;
  const count=syncInfo?.confirmed.length??0, skipped=syncInfo?.skipped.length??0;
  return `<div class="page-head"><div><div class="eyebrow">Optional · Single account</div><h1>GW2 account</h1><p>Connect directly to ArenaNet and let the game report your guild upgrades.</p></div><a href="#dashboard" class="button secondary">Back to overview →</a></div>
  ${apiMessage?`<div class="notice ${apiError?'warning':''}" role="status">${h(apiMessage)}</div>`:''}
  <div class="account-grid">
  <section class="panel"><div class="panel-head"><h2>${account?'Account connected':'Connect your account'}</h2><span class="badge ${account?'done':''}">${account?'✓ Verified':'Disconnected'}</span></div><div class="panel-body">
  ${account?`<h3>${h(account.name)}</h3><div class="permission-row">${['account','guilds','inventories','characters','wallet'].map(p=>`<span class="badge ${permissions.includes(p)?'done':''}">${permissions.includes(p)?'✓':'Missing'} ${p}</span>`).join('')}</div>
  <p class="small muted">Account + guilds enable progress; inventories + characters + wallet enable full stock and gold synchronization.</p>
  ${!permissions.includes('characters')||!permissions.includes('inventories')?'<div class="notice warning">To read character bags, create a key with account, characters and inventories. Account-bound items need no extra permission.</div>':''}
  ${account.missing.length?'<div class="notice warning">Your key is missing the guilds permission. Create a new key with that permission to synchronize upgrades.</div>':''}
  <div class="field api-field"><label for="guild-select">Choose one guild</label><select id="guild-select" ${apiBusy?'disabled':''}><option value="">Select a guild…</option>${account.guilds.map(x=>`<option value="${h(x.id)}" ${x.id===selectedGuild?'selected':''}>${h(x.name)}${x.tag?' ['+h(x.tag)+']':''} · ${x.leader?'Leader':'Member'}</option>`).join('')}</select></div>
  ${!account.guilds.length?'<p class="notice warning">No guilds were returned for this account.</p>':''}
  ${g&&!g.leader?'<div class="notice warning">Only the guild leader can read completed upgrades via the API. Continue manually or connect a leader account.</div>':''}
  <div class="actions"><button class="button primary" data-action="api-sync" ${!eligible||apiBusy?'disabled':''}>${apiBusy?'Synchronizing…':'Sync selected guild'}</button><button class="button secondary" data-action="api-disconnect" ${apiBusy?'disabled':''}>Forget API key</button></div>`:
  `<div class="field api-field"><label for="api-key">ArenaNet API key</label><input id="api-key" type="password" maxlength="300" autocomplete="off" spellcheck="false" autocapitalize="off" placeholder="Paste your key here" ${apiBusy?'disabled':''}></div>
  <div class="actions"><button class="button primary" data-action="api-connect" ${apiBusy?'disabled':''}>${apiBusy?'Connecting…':'Connect account'}</button><a class="button secondary" href="https://account.arena.net/applications" target="_blank" rel="noopener noreferrer">Create API key ↗</a></div><p class="small muted">Create a key with account, guilds, inventories, characters and wallet permissions. The key stays in this tab’s memory and is cleared by closing/reloading the tab. Requests go directly to ArenaNet over HTTPS.</p>`}
  </div></section>
  <section class="panel"><div class="panel-head"><h2>Progress source</h2><span class="badge ${snapshot?'done':''}">${snapshot?'GW2 snapshot':'Manual'}</span></div><div class="panel-body">
  ${snapshot?`<div class="sync-metrics"><div><strong>${count}/71</strong><span>API-confirmed upgrades</span></div><div><strong>${syncInfo.slots}/250</strong><span>Bank slots</span></div></div><p><strong>${h(snapshot.guildName)}</strong></p><p class="small muted">Last successful sync: ${h(new Date(snapshot.syncedAt).toLocaleString())}. ${apiKey&&account?.id===snapshot.accountId&&selectedGuild===snapshot.guildId&&refreshTimer?'Refreshes every five minutes while this guild is connected and the tab is visible; failures back off.':'Select and sync this guild again to refresh the snapshot.'}</p>${skipped?'<p class="notice">The hall is already owned. Step 1 is skipped as unnecessary, not reported as an API-confirmed expedition.</p>':''}<p class="small muted">Your manual checklist and manually entered stock are untouched. Live API stock is separate; prices use live market quotes or labeled estimates.</p><div class="actions"><button class="button secondary" data-action="api-manual">Return to manual mode</button></div>`:
  '<p>Manual completion tracking is active. Connecting and syncing a guild creates a separate, read-only view of its completed upgrades. Your existing manual checklist stays intact.</p>'}
  </div></section></div>
  ${snapshot?`<section class="panel source-panel"><div class="panel-head"><h2>Inventory synchronization</h2><span class="badge">${activeStock?'API snapshot':'Not synced'}</span></div><div class="panel-body">
  <div class="source-grid">${[['inventory','Personal stock'],['treasury','Guild treasury'],['wallet','Wallet'],['resources','Guild resources']].map(([key,label])=>`<div><strong>${label}</strong><span class="badge ${sourceLabel(key)==='Synced'?'done':''}">${sourceLabel(key)}</span><small>${activeStock?.[key]?.at?h(new Date(activeStock[key].at).toLocaleString()):'No data'}</small></div>`).join('')}</div>
  ${stockIssues(activeStock).length?`<details class="sync-issues"><summary>Source issues (${stockIssues(activeStock).length})</summary><ul>${stockIssues(activeStock).map(e=>`<li>${h(e)}</li>`).join('')}</ul></details>`:''}
  ${inventoryScan()}
  <p class="small muted">Personal stock and treasury are never combined across different refresh times. API data is cached locally without the key. Account-bound and character-bound roadmap materials are included; equipped gear is excluded.</p>
  <div class="actions"><button class="button secondary" data-action="stock-override">${manualStock?'Use API inventory':'Use manual inventory counts'}</button></div><p class="small muted">Manual override applies only to personal inventory, not guild progress. If inventory has no API data, treasury is not allocated until you explicitly opt into manual counts. Enter currently unspent materials (not already donated).</p>
  </div></section>`:''}
  <p class="small muted">API mapping: 71/71 unique English names matched to ArenaNet’s upgrade catalog. No account data is uploaded to this website’s host. Key uses ArenaNet’s documented browser query authentication; never share it or export browser network logs.</p>`;
}
async function apiConnect(){
  if(apiBusy)return;
  const input=$('#api-key'),key=input.value.trim();input.value='';
  if(typeof location.protocol==='string'&&location.protocol!=='https:'&&!['localhost','127.0.0.1','[::1]'].includes(location.hostname)){apiMessage='Use HTTPS to connect your account. Localhost is allowed for testing.';apiError=true;render();return;}
  if(!key){apiMessage='Enter an API key first.';apiError=true;render();return;}
  disconnectApi();const run=generation;apiBusy=true;apiMessage='Validating permissions and discovering guilds…';render();
  try{
    const a=await connectAccount(key);
    if(run!==generation)return;
    apiKey=key;account=a;selectedGuild=a.guilds.find(g=>snapshot?.guildId===g.id)?.id||(a.guilds.filter(g=>g.leader).length===1?a.guilds.find(g=>g.leader).id:'');
    apiMessage=a.missing.length?'Account verified, but guilds permission is missing.':'Account verified. Select your guild and synchronize.';apiError=!!a.missing.length;
  }catch(e){if(run===generation){apiMessage=e.message;apiError=true;}}
  finally{if(run===generation){apiBusy=false;render();}}
}
async function apiSync(background=false){
  if(apiBusy||!apiKey||!account||!selectedGuild)return;
  if(background&&(inactive()||Date.now()<accountNext))return;
  if(cooldownRemaining()>0||globalThis.navigator?.onLine===false){if(!background)notify('API unavailable or rate limited. Cached stock has been retained.');return;}
  const run=generation, target=selectedGuild, current=account;
  if(background&&(!snapshot||snapshot.guildId!==target||snapshot.accountId!==current.id))return;
  apiBusy=true;
  if(!background){apiMessage='Reading upgrades, inventory, treasury and currencies…';apiError=false;render();}
  let changed=false;
  try{
    const next=await syncGuild({key:apiKey,account:current,guildId:target});
    if(run!==generation)return;
    changed=!snapshot||snapshot.guildId!==next.guildId||snapshot.accountId!==next.accountId||JSON.stringify([...snapshot.ids].sort((a,b)=>a-b))!==JSON.stringify([...next.ids].sort((a,b)=>a-b));
    // A newly completed upgrade may have consumed the old stock: do not credit an old inventory/treasury pair against a changed route.
    const priorStock=changed&&stock?{...stock,inventory:null,treasury:null}:stock;
    const nextStock=await syncStock({key:apiKey,account:current,guildId:target,items:data.items,previous:priorStock});
    if(run!==generation)return;
    const comparable=x=>x?JSON.stringify(['inventory','treasury','wallet','resources'].map(k=>[x[k]?.value,x[k]?.status,x[k]?.errors])):'';
    const stockChanged=comparable(stock)!==comparable(nextStock);
    changed=changed||stockChanged;
    saveSnapshot(next);saveStock(nextStock);liveSynced=true;apiMessage='Synchronization complete. Dashboard and materials now reflect this guild.'+(stockIssues(nextStock).length?' Some sources need attention; see Inventory synchronization below.':'');apiError=false;
    accountFailures=stockIssues(nextStock).length?accountFailures+1:0;accountNext=Date.now()+backoff(accountFailures);
    clearInterval(refreshTimer);refreshTimer=setInterval(()=>apiSync(true),60000);
  }catch(e){if(run===generation){apiMessage=e.message+' Existing progress was not changed.';apiError=true;accountFailures++;accountNext=Date.now()+backoff(accountFailures);}}
  finally{if(run===generation){apiBusy=false;if(view==='account'||!background)render();else if(changed||apiError)refreshKeepingFocus();else $('#sync-banner').innerHTML=apiStatus()+stockNotice();if(background&&apiError)notify('GW2 refresh failed. Last successful snapshot retained.');}}
}

function readState(){
  let raw;
  try{raw=JSON.parse(localStorage.getItem(STORAGE_KEY));}
  catch{storageAvailable=false;return freshState();}
  const clean=normalizeState(raw,data);
  // Retire old overrides without changing the storage key or other progress.
  if(raw?.version===1&&raw.prices&&Object.keys(raw.prices).length){
    try{localStorage.setItem(STORAGE_KEY,JSON.stringify(clean));}catch{storageAvailable=false;}
  }
  return clean;
}
function persist(){
  try{localStorage.setItem(STORAGE_KEY,JSON.stringify(state));storageAvailable=true;}
  catch{storageAvailable=false;}
  storageStatus();
}
function storageStatus(){
  $('#save-label').textContent=storageAvailable?'Local progress':'Not saved';
  $('#storage-warning').classList.toggle('hidden',storageAvailable);
  $('#storage-warning').textContent=storageAvailable?'':'Browser storage is unavailable. Use the progress backup button to preserve your work.';
}
function notify(text){
  clearTimeout(toastTimer);$('#toast').textContent=text;$('#toast').classList.remove('hidden');
  toastTimer=setTimeout(()=>$('#toast').classList.add('hidden'),4200);
}
function icon(item){return `<span class="item-icon" aria-hidden="true"><img src="assets/v0.6.0-public.1/icons/${item.id}.png" alt="" width="34" height="34" loading="lazy" decoding="async"></span>`;}
function itemLink(item){return `<a class="item-name" href="${wiki(item.wikiUrl)}" target="_blank" rel="noopener noreferrer">${h(item.name)} ↗</a>`;}
function stepTag(step){return stats.done.has(step.step)?'<span class="badge done">✓ Done</span>':stats.next?.step===step.step?'<span class="badge next">Next objective</span>':`<span class="badge">Step ${step.step}</span>`;}
function kpi(label,value,meta='',cls=''){return `<div class="kpi"><div class="kpi-label">${h(label)}</div><div class="kpi-value ${cls}">${value}</div><div class="kpi-meta">${meta}</div></div>`;}
function resource(label,amount,available,format=n){
  let note='';
  if(available!==null){const missing=Math.max(0,amount-available);note=missing?`<small class="bad">${format(missing)} short</small>`:'<small class="good">Ready</small>';}
  return `<div class="resource"><div class="resource-label">${h(label)}</div><div class="resource-value">${format(amount)}</div>${note}</div>`;
}
function locationDetails(r){
  if(!r.locations?.length)return '';
  return `<details class="location-details"><summary>${q(r.stock)} in ${r.locations.length} location${r.locations.length===1?'':'s'}</summary><div>${r.locations.map(l=>`<span>${h(l.location)}: <strong>${q(l.count)}</strong></span>`).join('')}</div></details>`;
}
function materialRow(r){
  const pct=v=>r.quantity?Math.min(100,v/r.quantity*100):0;
  return `<div class="material-row"><div class="material-main">${icon(r.item)}<div class="item-details">${itemLink(r.item)}</div><div class="material-numbers"><strong>${q(r.quantity)} required</strong><span class="${r.missing?'bad':'good'}">${r.historical?'Done':r.missing?q(r.missing)+' missing':'✓ Covered'}</span></div></div>
  ${!r.historical?`<div class="material-info"><div class="material-stock"><span><strong>${q(r.owned)}</strong> owned allocated</span><span><strong>${q(r.donated)}</strong> donated</span></div><div class="material-price"><strong>${gold(r.priceCopper)}</strong><span class="per-unit">${r.priceCopper==null?'':' / item'}</span>${priceDetails(r,true)}</div></div>${locationDetails(r)}<div class="material-progress" aria-label="${n(r.donated)} donated, ${n(r.owned)} allocated, ${n(r.missing)} missing"><span class="donated-fill" data-progress-width="${pct(r.donated)}"></span><span class="owned-fill" data-progress-width="${pct(r.owned)}"></span></div>`:'<div class="item-meta">Original requirement</div>'}</div>`;
}
function nextReadiness(s,materials,prereqs){
  const fee=copper(s.directGold), missing=materials.some(m=>m.missing>0);
  const blockers=[];
  if(prereqs.length)blockers.push('prerequisites');
  if(missing)blockers.push('materials');
  if(effective.favor<s.favor)blockers.push('Favor');
  if(effective.aetherium<s.aetherium)blockers.push('Aetherium');
  if(effective.guildLevel!=null&&effective.guildLevel<s.requiredGuildLevel)blockers.push('guild level');
  if(fee&&effective.walletCopper!=null&&effective.walletCopper<fee)blockers.push('direct gold fee');
  const uncertain=(!!snapshot&&(!liveSynced||!apiKey||account?.id!==snapshot.accountId||selectedGuild!==snapshot.guildId||apiError))||!!stockIssues(activeStock).length||effective.guildLevel==null&&s.requiredGuildLevel>0||fee>0&&effective.walletCopper==null||effective.inventorySource==='partial';
  const need=materials.reduce((v,r)=>v+(r.estimatedCopper??0),fee);
  const unknown=materials.filter(r=>r.unpricedQty>0).length;
  return `<div class="readiness ${blockers.length?'blocked':'covered'}"><div><strong>${blockers.length?'Not ready · '+h(blockers.join(', ')):uncertain?'Requirements appear covered · verify in game':'Requirements covered · donate / unlock in game'}</strong><small>${unknown?unknown+' unpriced missing material types; ':''}${gold(need)} estimated additional cost including direct fee · ${walletComparison(need,unknown)}</small></div></div>`;
}
function completeButton(s,large=false){
  const done=stats.done.has(s.step);
  if(snapshot)return `<span class="badge ${done?'done':''}">${syncInfo.skipped.includes(s.step)?'Not needed':done?'✓ API confirmed':'Not unlocked'}</span>`;
  return `<button type="button" class="button ${large?'':'step-check'} ${done?'secondary':large?'primary':'secondary'}" data-action="toggle-step" data-step="${s.step}" aria-pressed="${done}" data-focus="complete-${s.step}" aria-label="${done?'Mark unfinished':'Mark complete'}: ${h(s.name)}">${done?'✓ Done':large?'Mark upgrade complete':'Mark done'}</button>`;
}
function dashboard(){
  const s=stats.next, pct=Math.round(stats.percentage);
  const milestone=(slots,step,day)=>`<div class="milestone ${(syncInfo?(step===0?syncInfo.hasStash:stats.done.has(step)):stats.slots>=slots)?'unlocked':((slots===150&&stats.slots===50)||(slots===250&&stats.slots===150))?'next':''}"><div class="marker">${(syncInfo?(step===0?syncInfo.hasStash:stats.done.has(step)):stats.slots>=slots)?'✓':'•'}</div><div><div class="milestone-num">${slots} slots</div><div class="milestone-meta">${(syncInfo?(step===0?syncInfo.hasStash:stats.done.has(step)):stats.slots>=slots)?'Unlocked':`${step===0?"Prerequisite":`Step ${step} · ~day ${day}`}`}</div></div></div>`;
  const bottlenecks=['Silverwastes Shovel','Mystic Crystal','Pile of Auric Dust','Trading Post Express'].map(name=>stats.rows.find(r=>r.item.name===name&&r.missing>0)).filter(Boolean);
  let nextContent=`<div class="panel-body"><div class="empty good">All route objectives are satisfied. ${snapshot&&!syncInfo.hasStash?"Acquire the starting stash separately.":"Your 250-slot route is complete!"}</div><div class="actions"><a href="#roadmap" class="button secondary">Review the completed route</a></div></div>`;
  if(s){
    const materials=stepRequirements(s,data,effective,stats.allocation).slice().sort((a,b)=>Number(b.missing>0)-Number(a.missing>0)), missing=materials.filter(m=>m.missing>0).length, prereqs=unmetPrerequisites(s,data,effective);
    nextContent=`<div class="panel-body">
      <div class="next-top"><div><div class="eyebrow">Step ${s.step} · Week ${s.modeledWeek}</div><h2>${h(s.name)}</h2></div>${stepTag(s)}</div>
      <div class="resource-grid">${resource('Favor',s.favor,effective.favor)}${resource('Aetherium',s.aetherium,effective.aetherium)}${resource('Direct fee',copper(s.directGold),effective.walletCopper??null,gold)}${resource('Required level',s.requiredGuildLevel,effective.guildLevel??null)}</div>
      ${nextReadiness(s,materials,prereqs)}
      ${prereqs.length?`<div class="notice warning">Unchecked prerequisite: ${h(prereqs.join(', '))}</div>`:''}
      <div class="section-line"><h3>Required materials</h3><span class="small ${missing?'bad':'good'}">${materials.length?missing?`${missing} of ${materials.length} types missing`:'✓ All materials covered':'No material donations'}</span></div>
      ${materials.length?`<div class="material-legend"><span><i class="donated-fill"></i>Treasury allocated</span><span><i class="owned-fill"></i>Owned allocated</span><span><i class="missing-fill"></i>Missing</span></div><div class="material-list">${materials.map(materialRow).join('')}</div>`:'<div class="empty">No material donations required for this step.</div>'}
      <div class="actions">${completeButton(s,true)}<button class="button secondary" data-action="view-step" data-step="${s.step}">View step details →</button><button class="button secondary" data-action="shop-step" data-step="${s.step}">Step shopping list</button></div>
      <p class="small muted" data-spacing="top10">${snapshot?'API mode: synchronize again after purchasing in-game.':'Mark done only after purchasing in-game.'} ${snapshot?'Refresh after donations; API data may lag behind the game.':'Update your current unspent inventory after each donation.'}</p>
    </div>`;
  }
  return `<div class="page-head"><div><div class="eyebrow">50 → 250 slots</div><h1>Guild vault overview</h1><p>Your recommended 71-step route to a fully expanded guild bank.</p></div><a class="button secondary" href="#roadmap">Full upgrade path →</a></div>
    ${stats.outOfOrder?'<div class="notice warning">Some later upgrades are complete while earlier steps remain unfinished. The next objective follows the first unchecked step.</div>':''}
    <div class="kpi-grid">
      ${kpi('Guild bank capacity',`${stats.slots} <small>/ 250</small>`,'Unlocked slots','good')}
      ${kpi(snapshot?'Route objectives':'Upgrade progress',`${stats.count} <small>/ ${stats.total}</small>`,`<div class="progress-track" aria-label="${pct}% of upgrades complete"><div class="progress-fill" data-progress-width="${stats.percentage}"></div></div>`)}
      ${kpi('Estimated gold remaining',gold(stats.totalCopper),`${n(stats.unknownCount)} unpriced types / shortages excluded`,'gold')}
      ${kpi('Favor remaining',n(stats.favor),`${n(stats.aetherium)} Aetherium remaining`)}
    </div>
    <section class="panel milestone-panel" aria-label="Bank milestones"><div class="milestone-top"><h2>Vault milestones</h2><span class="small muted">50 → 150 → 250 slots</span></div><div class="milestones">${milestone(50,0,0)}${milestone(150,54,49)}${milestone(250,71,73)}</div></section>
    <div class="dashboard-grid">
      <section class="panel next-card"><div class="panel-head"><h2>Next upgrade</h2><a class="text-link" href="#roadmap">Roadmap ↗</a></div>${nextContent}</section>
      <div class="side-stack">
        <section class="panel"><div class="panel-head"><h2>Guild resources</h2><span class="badge">${effective.resourcesStatus==='manual'||!effective.resourcesStatus?'Manual':sourceLabel('resources')}</span></div><div class="panel-body"><div class="field-row"><div class="field"><label for="favor">Favor available</label><input id="favor" data-currency="favor" type="number" min="0" max="6000" step="1" value="${effective.favor}" ${activeStock?.resources?.value?'readonly':''}></div><div class="field"><label for="aetherium">Aetherium available</label><input id="aetherium" data-currency="aetherium" type="number" min="0" max="5000" step="1" value="${effective.aetherium}" ${activeStock?.resources?.value?'readonly':''}></div></div><div class="wallet-line"><span>Account wallet</span><strong>${effective.walletCopper==null?'Not synced':gold(effective.walletCopper)}</strong></div><div class="wallet-line"><span>Guild level</span><strong>${effective.guildLevel??'Not synced'}</strong></div><div class="currency-note">${walletComparison(stats.totalCopper,stats.unknownCount)} · Wallet balance is separate from cost.</div></div></section>
        <section class="panel"><div class="panel-head"><h2>Gather early</h2><a class="text-link" href="#materials">All materials ↗</a></div><div class="panel-body"><div class="bottlenecks">${bottlenecks.length?bottlenecks.map(r=>`<div class="bottleneck">${icon(r.item)}<div class="item-details">${itemLink(r.item)}<div class="item-meta">${q(r.owned)} allocated · ${q(r.donated)} donated</div></div><span class="amount">${q(r.missing)} left</span></div>`).join(''):'<p class="small muted">No shortage among these priority materials.</p>'}</div></div></section>
      </div>
    </div>
`;
}
function stepFullCost(s){return stats.done.has(s.step)?0:copper(s.directGold)+stepRequirements(s,data,effective,stats.allocation).reduce((x,m)=>x+(m.estimatedCopper??0),0);}
function stepCard(s){
  const isDone=stats.done.has(s.step), isNext=stats.next?.step===s.step, open=expanded.has(s.step), req=stepRequirements(s,data,effective,stats.allocation);
  const prereq=unmetPrerequisites(s,data,effective);
  return `<article id="step-${s.step}" class="upgrade-card ${isDone?'is-done':isNext?'is-next':''}">
    <div class="upgrade-top"><button class="upgrade-expand" data-action="expand" data-step="${s.step}" data-focus="expand-${s.step}" aria-expanded="${open}" aria-controls="details-${s.step}"><span class="step-num">${isDone?'✓':s.step}</span><span><span class="step-name">${h(s.name)} ${isNext?'<span class="badge next">Next</span>':''}</span><span class="step-sub">${n(s.favor)} Favor · ${n(s.aetherium)} Aetherium · ${gold(stepFullCost(s))} remaining known · ${req.length} items</span></span><span class="chevron" aria-hidden="true">⌄</span></button>${completeButton(s)}</div>
    <div id="details-${s.step}" class="upgrade-detail ${open?'':'hidden'}">
      <div class="detail-head"><div><p>Guild level ${s.requiredGuildLevel} · direct fee ${gold(copper(s.directGold))}</p><p>Prerequisites: ${s.prerequisiteNames.length?h(s.prerequisiteNames.join(' · ')):'None'}</p>${!isDone&&prereq.length?`<p class="bad">Still unchecked: ${h(prereq.join(', '))}</p>`:''}</div><a class="text-link" href="${wiki(s.wikiUrl)}" target="_blank" rel="noopener noreferrer">Upgrade wiki ↗</a></div>
      ${req.length?`<div class="detail-materials">${req.map(materialRow).join('')}</div>`:'<p class="small muted" data-spacing="top12">No material donations required.</p>'}
      <div class="actions"><button class="button secondary" data-action="shop-step" data-step="${s.step}">Inspect materials in shopping list →</button></div>
    </div>
  </article>`;
}
function routeResults(){
  const filtered=data.steps.filter(s=>{
    const done=stats.done.has(s.step);return (routeFilter==='all'||(routeFilter==='todo'&&!done)||(routeFilter==='done'&&done))&&(`${s.step} ${s.name} ${s.materials.map(m=>data.items[m.itemId].name).join(' ')}`.toLowerCase().includes(routeSearch.toLowerCase().trim()));
  });
  const weeks=[...new Set(filtered.map(s=>s.modeledWeek))];
  return filtered.length?weeks.map(w=>{
    const steps=filtered.filter(s=>s.modeledWeek===w);
    return `<section class="week-group"><div class="week-label">Week ${w} <span class="small muted">${steps.filter(s=>stats.done.has(s.step)).length}/${steps.length} complete</span></div>${steps.map(stepCard).join('')}</section>`;
  }).join(''):'<div class="empty">No upgrades match this search or filter.</div>';
}
function roadmap(){
  return `<div class="page-head"><div><div class="eyebrow">Recommended route</div><h1>Upgrade path</h1><p>${stats.count} of ${stats.total} upgrades complete. Expand any step for its requirements.</p></div>${stats.next?'<button class="button primary" data-action="jump-next">Jump to next upgrade ↓</button>':''}</div>
  <div class="toolbar"><input class="search" type="search" id="route-search" placeholder="Search upgrades or materials…" value="${h(routeSearch)}" aria-label="Search upgrades or materials"><div class="segment" aria-label="Upgrade status filter">${[['all','All'],['todo','To do'],['done','Done']].map(([key,label])=>`<button data-action="route-filter" data-filter="${key}" aria-pressed="${routeFilter===key}">${label}</button>`).join('')}</div></div>
  <p class="small muted" data-spacing="bottom13">Follow the recommended route. Materials are allocated once, first to the earliest unfinished steps. Completed steps show historical requirements, not additional costs.</p>
  <div id="route-results">${routeResults()}</div>`;
}
function scopeStep(){return materialScope==='all'?null:materialScope==='next'?stats.next:data.steps.find(s=>s.step===Number(materialScope))||null;}
function materialRows(){
  const step=scopeStep();
  let rows=materialScope==='all'?stats.rows.filter(r=>r.quantity>0):step?stepRequirements(step,data,effective,stats.allocation):[];
  if(acquisitionFilter==='tp')rows=rows.filter(r=>r.kind==='listed');
  if(acquisitionFilter==='other')rows=rows.filter(r=>['bound','unlisted'].includes(r.kind)||r.source==='Vendor estimate');
  if(acquisitionFilter==='unknown')rows=rows.filter(r=>r.unpricedQty>0);
  if(missingOnly)rows=rows.filter(r=>r.missing>0);
  if(materialSearch.trim())rows=rows.filter(r=>r.item.name.toLowerCase().includes(materialSearch.toLowerCase().trim()));
  if(sort==='cost')rows.sort((a,b)=>Number(b.missing>0)-Number(a.missing>0)||(b.estimatedCopper??-1)-(a.estimatedCopper??-1)||a.item.name.localeCompare(b.item.name));
  else if(sort==='name')rows.sort((a,b)=>a.item.name.localeCompare(b.item.name));
  else rows.sort((a,b)=>Number(b.missing>0)-Number(a.missing>0)||Number(b.unpricedQty>0)-Number(a.unpricedQty>0)||a.item.name.localeCompare(b.item.name));
  return rows;
}
function materialsTable(){
  const rows=materialRows(), step=scopeStep(), historical=step&&stats.done.has(step.step);
  return rows.length?`<div class="panel table-wrap"><table class="shop-table"><thead><tr><th scope="col">Material / acquisition</th><th scope="col">${materialScope==='all'?'Remaining need':'Step need'}</th><th scope="col">Stock / allocated</th><th scope="col">Treasury allocated</th><th scope="col">Missing</th><th scope="col">Unit price / source</th><th scope="col">Known cost</th></tr></thead><tbody>${rows.map(r=>`<tr><td><div class="item-cell">${icon(r.item)}<div class="item-details">${itemLink(r.item)}<div class="item-meta">${h(r.item.acquisition||'See wiki')}</div>${locationDetails(r)}</div></div></td><td data-label="Required">${q(r.quantity)}</td><td data-label="Stock / allocated">${effective.inventorySource&&effective.inventorySource!=='manual'?`<strong>${q(r.stock)}</strong>`:`<input data-owned="${r.item.id}" type="number" min="0" max="1000000000" step="1" aria-label="Owned ${h(r.item.name)}" value="${r.stock}">${r.stock>=250?'<small class="stack-note">'+stackText(r.stock)+'</small>':''}`}<small class="allocation-label">${q(r.owned)} allocated</small></td><td data-label="Treasury allocated" title="Treasury stock: ${n(r.treasuryStock)}">${q(r.donated)}</td><td data-label="Missing" class="${r.missing?'missing':'ready'}">${historical?'Done':q(r.missing)}</td><td data-label="Unit price"><strong>${gold(r.priceCopper)}</strong>${priceDetails(r)}</td><td data-label="Known cost" class="known-cost">${costText(r)}</td></tr>`).join('')}</tbody></table></div>`:'<div class="empty">No materials match this view. Try clearing filters or select another step.</div>';
}
function materials(){
  const scope=scopeStep(), rows=materialScope==='all'?stats.rows:scope?stepRequirements(scope,data,effective,stats.allocation):[], known=rows.reduce((v,r)=>v+(r.estimatedCopper??0),0), unknown=rows.filter(r=>r.unpricedQty>0).length, count=rows.filter(r=>r.missing>0).length;
  return `<div class="page-head"><div><div class="eyebrow">Inventory & procurement</div><h1>Materials</h1><p>${effective.inventorySource&&effective.inventorySource!=='manual'?'Synced personal stock and treasury allocated in recommended route order.':'Enter your current unspent inventory. Missing quantities and costs update automatically.'}</p></div><button class="button secondary" data-action="csv">Download shopping list ↓</button></div>
  <div class="shopping-summary">${kpi('Missing material types',n(count),'Across this view')}${kpi('Known material cost',gold(known),'Direct upgrade fees not included','gold')}${kpi('Unpriced material types',n(unknown),'Excluded from known gold')}</div>
  <div class="shop-controls"><label class="control-label" for="material-scope">View</label><select id="material-scope" aria-label="Material requirements scope"><option value="all" ${materialScope==='all'?'selected':''}>All remaining upgrades</option><option value="next" ${materialScope==='next'?'selected':''}>Auto – next unfinished upgrade</option>${data.steps.map(s=>`<option value="${s.step}" ${String(s.step)===materialScope?'selected':''}>${s.step}. ${h(s.name)}</option>`).join('')}</select><select id="acquisition-filter" aria-label="Acquisition filter"><option value="all" ${acquisitionFilter==='all'?'selected':''}>All acquisition types</option><option value="tp" ${acquisitionFilter==='tp'?'selected':''}>Trading Post listed</option><option value="other" ${acquisitionFilter==='other'?'selected':''}>Bound / vendor / not listed</option><option value="unknown" ${acquisitionFilter==='unknown'?'selected':''}>Unpriced shortages</option></select><label class="check-filter"><input type="checkbox" id="missing-only" ${missingOnly?'checked':''}> Missing only</label></div>
  ${scope?`<div class="notice">Step ${scope.step}: ${h(scope.name)} ${stats.done.has(scope.step)?' · completed (original requirements shown)':''}</div>`:''}
  <div class="toolbar"><input type="search" id="material-search" class="search" placeholder="Search item names…" aria-label="Search material names" value="${h(materialSearch)}"><div class="select-wrap"><select id="material-sort" aria-label="Sort materials"><option value="priority" ${sort==='priority'?'selected':''}>Missing & unpriced first</option><option value="cost" ${sort==='cost'?'selected':''}>Highest known cost</option><option value="name" ${sort==='name'?'selected':''}>Item name A–Z</option></select></div></div>
  <p class="small muted" data-spacing="bottom12">Instant buy walks sell listings in route order; buy orders use the highest current bid as an estimate, not guaranteed fulfillment. Vendor and original estimates are labeled. Unpriced shortages are excluded.</p><div id="materials-results">${materialsTable()}</div>`;
}
function paintProgress(){
  for(const el of document.querySelectorAll("[data-progress-width]")){
    const width=Number(el.dataset.progressWidth);
    el.style.width=(Number.isFinite(width)?Math.min(100,Math.max(0,width)):0)+"%";
  }
}
function render(){
  activeStock=stockFor(stock,snapshot);
  effective={...applyStock(effectiveState(state,snapshot),activeStock,manualStock),market,marketMode};
  syncInfo=snapshot?interpretSnapshot(snapshot):null;
  stats=aggregate(data,effective);
  if(syncInfo)stats.slots=syncInfo.slots;
  $('#sync-banner').innerHTML=apiStatus()+stockNotice();
  $('#market-banner').innerHTML=marketBanner();
  $('#view').innerHTML=view==='roadmap'?roadmap():view==='materials'?materials():view==='account'?accountView():dashboard();
  paintProgress();
  document.querySelectorAll('[data-nav]').forEach(a=>a.dataset.nav===view?a.setAttribute('aria-current','page'):a.removeAttribute('aria-current'));
  document.title=`${view==='roadmap'?'Upgrade path':view==='materials'?'Materials':view==='account'?'GW2 account':'Dashboard'} · Guild Vault Planner — Unofficial GW2 community site`;
}
function routeToHash(){
  const hash=location.hash.slice(1);
  view=['dashboard','roadmap','materials','account'].includes(hash)?hash:'dashboard';render();
}
function navigate(next){
  if(view===next){render();return;}
  location.hash=next; // hashchange handles rendering.
}
function showStep(id){
  routeFilter='all';routeSearch='';expanded.add(id);
  if(view!=='roadmap'){location.hash='roadmap';view='roadmap';}
  render();
  requestAnimationFrame(()=>document.getElementById('step-'+id)?.scrollIntoView({block:'start'}));
}
function shoppingStep(id){materialScope=String(id);missingOnly=false;materialSearch='';navigate('materials');}
function refreshKeepingFocus(){
  // Price refresh must not replace the password field while a user is entering a key.
  if(view==='account'&&$('#api-key')?.value){$('#market-banner').innerHTML=marketBanner();return;}
  const active=document.activeElement;
  const selector=active?.dataset?.owned?'[data-owned="'+active.dataset.owned+'"]':
    active?.dataset?.currency?'[data-currency="'+active.dataset.currency+'"]':
    active?.id&&['material-scope','missing-only','material-sort','route-search','material-search','market-mode','acquisition-filter'].includes(active.id)?'#'+active.id:null;
  const value=active?.value;
  render();
  if(selector){const el=document.querySelector(selector);if(el){if(active?.dataset?.owned||active?.dataset?.currency){if(!el.readOnly&&value!==undefined)el.value=value;}el.focus({preventScroll:true});}}
}
function updateState(){persist();render();}
function toggleStep(id){
  if(snapshot){notify("Return to manual mode to edit completion marks.");return;}
  if(!data.steps.some(s=>s.step===id))return;
  const was=state.completed.includes(id);
  state.completed=was?state.completed.filter(v=>v!==id):[...state.completed,id].sort((a,b)=>a-b);
  updateState();notify(was?'Upgrade marked unfinished.':'Upgrade marked complete. Check recorded unspent stock.');
  document.querySelector(`[data-focus="complete-${id}"]`)?.focus({preventScroll:true});
}
function download(name,content,type){
  const url=URL.createObjectURL(new Blob([content],{type})),a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),2000);
}
function exportCSV(){
  const rows=materialRows().filter(r=>r.missing>0);
  const esc=v=>'"'+String(v??'').replace(/"/g,'""')+'"';
  const lines=shoppingCSVRows(rows);
  download('gw2-shopping-list.csv','\uFEFF'+lines.map(row=>row.map(esc).join(',')).join('\r\n'),'text/csv;charset=utf-8');
  notify(`Exported ${rows.length} missing material types.`);
}
document.addEventListener('click',e=>{
  const btn=e.target.closest('[data-action]');if(!btn)return;if(btn.dataset.action==='reload'){location.reload();return;}if(!data)return;
  const action=btn.dataset.action,id=Number(btn.dataset.step);
  if(action==='api-connect')apiConnect();
  if(action==='market-refresh')refreshQuotes();
  if(action==='api-sync')apiSync();
  if(action==='stock-override')overrideStock(!manualStock);
  if(action==='api-disconnect'){disconnectApi();render();}
  if(action==='api-manual'){disconnectApi(true);render();notify('Manual checklist restored.');}
  if(action==='toggle-step')toggleStep(id);
  if(action==='expand'){
    if(expanded.has(id))expanded.delete(id);else expanded.add(id);
    const open=expanded.has(id);btn.setAttribute('aria-expanded',String(open));document.getElementById('details-'+id)?.classList.toggle('hidden',!open);
  }
  if(action==='route-filter'){routeFilter=btn.dataset.filter;render();}
  if(action==='jump-next'&&stats.next)showStep(stats.next.step);
  if(action==='view-step')showStep(id);
  if(action==='shop-step')shoppingStep(id);
  if(action==='csv')exportCSV();
  if(action==='backup'){download('gw2-vault-progress.json',JSON.stringify(state,null,2),'application/json');notify('Progress backup downloaded.');}
  if(action==='import')$('#backup-file').click();
  if(action==='reset'&&confirm('Reset all manual progress, API snapshot, owned inventory and currencies in this browser?')){disconnectApi(true);state=freshState();updateState();$('#settings').close();notify('Local progress reset.');}
  if(action==='close-settings')$('#settings').close();
});
$('#settings-button').addEventListener('click',()=>$('#settings').showModal());
$('#backup-file').addEventListener('change',async e=>{
  const file=e.target.files[0];e.target.value='';if(!file)return;
  try{
    if(file.size>500000)throw new Error('Backup is too large.');
    const raw=JSON.parse(await file.text());
    if(raw?.version!==1||!Array.isArray(raw.completed)||!raw.owned||typeof raw.owned!=='object')throw new Error('This is not a valid progress backup.');
    if(confirm('Replace your current local progress with this backup?')){state=normalizeState(raw,data);updateState();$('#settings').close();notify('Progress restored.');}
  }catch(err){notify('Could not restore backup: '+err.message);}
});
document.addEventListener('input',e=>{
  if(e.target.id==='route-search'){routeSearch=e.target.value;$('#route-results').innerHTML=routeResults();paintProgress();}
  if(e.target.id==='material-search'){materialSearch=e.target.value;$('#materials-results').innerHTML=materialsTable();}
});
document.addEventListener('change',e=>{
  if(!data)return;
  const el=e.target;
  if(el.id==='guild-select'){liveSynced=false;selectedGuild=el.value;clearInterval(refreshTimer);refreshTimer=null;apiMessage='';apiError=false;render();return;}
  if(el.id==='material-scope'){materialScope=el.value;render();return;}
  if(el.id==='missing-only'){missingOnly=el.checked;render();return;}
  if(el.id==='material-sort'){sort=el.value;render();return;}
  if(el.id==='market-mode'){setMarketMode(el.value);return;}
  if(el.id==='acquisition-filter'){acquisitionFilter=el.value;render();return;}
  if(el.dataset.currency&&!activeStock?.resources?.value){const key=el.dataset.currency;state[key]=Math.min(key==='favor'?6000:5000,integer(el.value));persist();requestAnimationFrame(refreshKeepingFocus);}
  if(el.dataset.owned&&(!effective.inventorySource||effective.inventorySource==='manual')&&data.items[el.dataset.owned]){const k=el.dataset.owned;state.owned[k]=integer(el.value);persist();requestAnimationFrame(refreshKeepingFocus);}

});
document.addEventListener('visibilitychange',()=>{if(data&&!document.hidden){refreshQuotes(true);apiSync(true);}});
window.addEventListener('online',()=>{if(data){refreshQuotes(true);apiSync(true);}});
window.addEventListener('pagehide',()=>{const input=$('#api-key');if(input)input.value='';if(apiKey||apiBusy||account)disconnectApi();});
window.addEventListener('pageshow',e=>{if(e.persisted&&data)render();});
window.addEventListener('hashchange',()=>{if(!data)return;const previous=view;routeToHash();if(previous!==view)window.scrollTo({top:0,behavior:'instant'});});
document.addEventListener('error',e=>{if(e.target instanceof HTMLImageElement&&e.target.closest('.item-icon')){e.target.hidden=true;e.target.parentElement.textContent='?';}},true);
async function start(){
  try{
    const response=await fetch('./assets/v0.6.0-public.1/gw2-roadmap.json',{cache:'default',credentials:'omit',referrerPolicy:'no-referrer'});
    if(!response.ok)throw new Error('Roadmap request failed: '+response.status);
    data=validateData(await response.json());verifyMapping(data);state=readState();snapshot=loadSnapshot();readStock();readMarket();storageStatus();
    routeToHash();
    if(typeof window.setInterval==='function'){refreshQuotes(true);window.setInterval(()=>refreshQuotes(true),60000);}
  }catch(err){
    $('#view').innerHTML=`<div class="panel"><div class="panel-head"><h1>Could not load the roadmap</h1></div><div class="panel-body"><p>${h(err.message)}</p><p class="muted" data-spacing="top12">Start a local HTTP server in the extracted folder (see README.md). Opening index.html directly via file:// may block the data request.</p><div class="actions"><button class="button secondary" data-action="reload">Try again</button></div></div></div>`;
  }
}
start();
