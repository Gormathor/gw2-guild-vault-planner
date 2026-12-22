// Display and export helpers. Prices are integer copper; quantities remain exact.
const number = v => v.toLocaleString('en-US');
export function coinParts(copper) {
  if (!Number.isSafeInteger(copper) || copper < 0) throw new RangeError('Expected nonnegative integer copper');
  return [Math.floor(copper / 10000), Math.floor(copper / 100) % 100, copper % 100];
}
export function coinText(copper) {
  if (copper == null) return '';
  const [g,s,c]=coinParts(copper);
  return number(g)+' g '+s+' s '+c+' c';
}
export function coinHtml(copper) {
  if (copper == null) return 'Unpriced';
  const values=coinParts(copper), names=['gold','silver','copper'];
  const label=values.map((v,i)=>number(v)+' '+names[i]).join(', ');
  return '<span class="coins" role="img" aria-label="'+label+'">'+values.map((v,i)=>v===0&&(i!==2||copper!==0)?'':'<span class="coin-part" aria-hidden="true">'+number(v)+'<i class="coin coin-'+names[i]+'"></i></span>').join('')+'</span>';
}
export function stackText(q) {
  if (!Number.isSafeInteger(q) || q < 0) throw new RangeError('Expected nonnegative integer quantity');
  if(q<250)return number(q);
  const stacks=Math.floor(q/250), rest=q%250;
  return number(stacks)+' stack'+(stacks===1?'':'s')+(rest?' + '+rest:'');
}
export function quantityHtml(q) {
  return number(q)+(q>=250?' <span class="stack-note">('+stackText(q)+')</span>':'');
}
export function shoppingCSVRows(rows) {
  const fields=[['Required','quantity'],['Personal stock','stock'],['Allocated owned','owned'],['Allocated donated','donated'],['Missing','missing']];
  const prices=[['Unit estimate','priceCopper'],['Highest bid','buy'],['Lowest ask','sell'],['Known cost','estimatedCopper']];
  return [
    ['Material','Item ID',...fields.flatMap(([label])=>[label,label+' stacks']),...prices.flatMap(([label])=>[label+' (g/s/c)',label+' (copper)']),'Unpriced quantity','Unpriced stacks','Price source','Acquisition','Locations'],
    ...rows.map(r=>[r.item.name,r.item.id,...fields.flatMap(([,key])=>[r[key],stackText(r[key])]),...prices.flatMap(([,key])=>[coinText(r[key]),r[key]??'']),r.unpricedQty,stackText(r.unpricedQty),r.source,r.item.acquisition||'',r.locations.map(l=>l.location+': '+l.count+(l.count>=250?' ('+stackText(l.count)+')':'')).join('; ')])
  ];
}
