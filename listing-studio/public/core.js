export function parseCSV(text){
 const rows=[];let row=[],cell='',quoted=false;
 for(let i=0;i<text.length;i++){const c=text[i];if(c==='"'){if(quoted&&text[i+1]==='"'){cell+='"';i++;}else quoted=!quoted;}else if(c===','&&!quoted){row.push(cell);cell='';}else if((c==='\n'||c==='\r')&&!quoted){if(c==='\r'&&text[i+1]==='\n')i++;row.push(cell);if(row.some(Boolean))rows.push(row);row=[];cell='';}else cell+=c;}
 if(quoted)throw Error('CSV contains an unclosed quoted field.');
 if(cell||row.length){row.push(cell);rows.push(row);}return rows;
}
export function inventoryCSV(text){const rows=parseCSV(text.replace(/^\uFEFF/,''));const h=rows.shift();if(!h?.includes('SKU')||!h.includes('Item Name')||!h.includes('RRP'))throw Error('Inventory needs SKU, Item Name and RRP columns.');const seen=new Set();return rows.map(r=>{const v=Object.fromEntries(h.map((k,i)=>[k,r[i]||'']));v.SKU=v.SKU.trim().toUpperCase();if(!/^AJ\d+$/.test(v.SKU)||seen.has(v.SKU))throw Error('Invalid or duplicate SKU: '+v.SKU);seen.add(v.SKU);return v;});}
export const LISTING_COPY_STANDARD='2026-11-26-full-taxonomy-v8';
export const SWEATSHIRT_CATEGORY='Men >> Tops >> Sweatshirts (menswear, tops, sweatshirts)';
const sweatpantsName = /\b(?:sweat[ -]?pants|joggers?)\b/i;
export function inventoryGarment(source={}){
 const category=String(source.Category||'').trim();
 const name=String(source['Item Name']||'');
 if(sweatpantsName.test(category)||(/^(?:pants|bottoms)?$/i.test(category)&&sweatpantsName.test(name)))return 'Sweatpants';
 const text=category||name;
 if(/\bhood(?:ie|ies|ed)\b/i.test(text))return 'Hoodies';
 if(/\bcrewneck\b|\bsweatshirt\b/i.test(text))return 'Sweatshirts';
 return '';
}
export function listingCategory(item,tax){
 const category=item.analysis.category;
 // Repair the old tops-only result when the inventory identifies sweatpants.
 // Keep the saved department and leave other category choices open for review.
 if(inventoryGarment(item.source)!=='Sweatpants')return category;
 const top=category?.match(/^(Men|Women|Kids) >> Tops >> (?:Sweatshirts|Hoodies) \(/);
 if(!top)return category;
 const sweatpantsPath=top[1]+' >> Bottoms >> Sweatpants (';
 return tax.categories.find(value=>value.startsWith(sweatpantsPath))??category;
}
export function dropdownChoices(values,current,allowBlank=false){
 const unknown=!values.includes(current)&&!(allowBlank&&current==='');
 return [...(unknown?[{value:'__invalid__',text:`Choose a valid value (saved: ${current||'missing'})`,selected:true,disabled:true}]:[]),...(allowBlank?[{value:'',text:'Not specified',selected:current==='',disabled:false}]:[]),...values.map(value=>({value,text:label(value),selected:value===current,disabled:false}))];
}
export function inventoryEra(source={}){
 const notes=[source['Era'],source['Age'],source['Item Name'],source['Description/Details']].filter(Boolean).join(' ');
 const decades=[...notes.matchAll(/\b(50|60|70|80|90|00)['’]?s\b/gi)].map(m=>m[1]);
 for(const m of notes.matchAll(/\bvintage\s+(19[5-9]\d|200\d)\b/gi))decades.push(m[1].slice(2,3)+'0');
 const unique=[...new Set(decades)];return unique.length===1?unique[0]==='00'?'00s (y2k)':unique[0]+'s ('+unique[0]+'s)':'';
}
export function attributeErrors(item,tax){
 const a=item.analysis;if(!a)return [];const errors=[];
 const garment=inventoryGarment(item.source);
 const group=garment==='Sweatpants'?'Bottoms':'Tops';
 const category=listingCategory(item,tax);
 if(garment&&!category?.includes(' >> '+group+' >> '+garment+' (')){
  const name={Hoodies:'Hoodie',Sweatshirts:'Crewneck',Sweatpants:'Sweatpants'}[garment];
  errors.push(name+' category must match the inventory garment type: '+garment+'.');
 }
 const era=inventoryEra(item.source);if(era&&a.age&&a.age!==era)errors.push('Age conflicts with inventory: '+label(era)+'. Verify the date; select that era or leave age unspecified if dating is uncertain.');
 return errors;
}
// Check only facts that can be extracted with high confidence from seller notes.
// This catches omissions; it does not score persuasiveness or search placement.
export function sellerTitleFacts(source={}){
 const notes=[source['Item Name'],source['Description/Details'],source.Era].filter(Boolean).join(' ');
 const vintage=/\bvintage\b/i.test(notes)&&!/\bvintage[\s-]+(?:inspired|style|look)\b/i.test(String(source['Item Name']||''));
 const datedVintage=notes.match(/\bvintage\s+(19[5-9]\d|200\d)\b/i)?.[1]||'';
 const years=[...new Set([...String(source['Item Name']||'').matchAll(/\b(?:19[5-9]\d|20[0-2]\d)\b/g)].map(m=>m[0]))];
 return {vintage,datedVintage,year:datedVintage||(years.length===1?years[0]:'')};
}
// A model may omit a required seller fact even when prompted. Repair only these
// explicit title facts, before saving the paid generation; never rewrite old drafts.
export function completeGeneratedTitle(title,source={}){
 const facts=sellerTitleFacts(source);let result=formatTitle(title);
 if(facts.vintage&&!/\bvintage\b/i.test(result))result='Vintage '+result;
 if(facts.year&&!new RegExp('\\b'+facts.year+'\\b').test(result)){
  result=/^Vintage\b/i.test(result)?result.replace(/^Vintage\b/i,'Vintage '+facts.year):facts.year+' '+result;
 }
 return formatTitle(result);
}
export function previewSellerTitle(item){
 if(!item.analysis)return item;
 const copy=item.description||description(item);
 return reviewDraft(item,{title:completeGeneratedTitle(copy.split(/\r?\n/)[0]||item.analysis.title,item.source)});
}
export function sellerFactErrors(item){
 const source=item.source||{},a=item.analysis;if(!a)return [];
 const notes=[source['Item Name'],source['Description/Details'],source.Era].filter(Boolean).join(' ');
 const rendered=item.description||description(item);
 const title=rendered.split(/\r?\n/)[0]||String(a.title||'');
 const customerText=rendered.replace(/#[\w]+/g,'');
 const body=customerText.slice(title.length).trim();
 const copy=title+' '+body;
 const errors=[];
 const titleFacts=sellerTitleFacts(source),sellerVintage=titleFacts.vintage;
 if(sellerVintage&&!/\bvintage\b/i.test(title))errors.push('Seller-described vintage status is missing from the title.');
 if(sellerVintage&&/#vintage(?:style|inspired)\b/i.test(rendered))errors.push('Use an actual vintage item hashtag instead of #vintagestyle or #vintageinspired.');
 if(titleFacts.datedVintage&&!new RegExp('\\b'+titleFacts.datedVintage+'\\b').test(title))errors.push('Seller-confirmed vintage year '+titleFacts.datedVintage+' is missing from the title.');
 if(!titleFacts.datedVintage&&titleFacts.year&&!new RegExp('\\b'+titleFacts.year+'\\b').test(copy))errors.push('Seller-described year '+titleFacts.year+' is missing from the listing.');
 const eventYear=notes.match(/\b(19\d{2}|20\d{2})\s+(?:summer\s+|winter\s+)?olympics\b/i);
 if(eventYear&&!new RegExp('\\b'+eventYear[1]+'\\b').test(copy))errors.push('Seller-described Olympics year '+eventYear[1]+' is missing from the listing.');
 const numberedGraphic=notes.match(/\b(?:number|#)\s*(\d{1,3})\b/i);
 if(numberedGraphic&&!new RegExp('\\b'+numberedGraphic[1]+'\\b').test(copy))errors.push('Seller-described graphic number '+numberedGraphic[1]+' is missing from the listing.');
 if(/\b(?:insanely|super|very)?\s*soft\b/i.test(notes)&&!/\bsoft\b/i.test(body))errors.push('Seller-described soft feel is missing from the sales description.');
 if(/\bstain(?:s|ed|ing)?\b/i.test(notes)&&!/\bstain(?:s|ed|ing)?\b/i.test(body))errors.push('Documented stains must be disclosed in the sales description.');
 if(/\b(?:sun\s?faded?|sunfade|fading)\b/i.test(notes)&&!/\b(?:sun\s?faded?|sunfade|fading)\b/i.test(body))errors.push('Seller-described fading is missing from the sales description.');
 if(/\b(?:graphic\s+cracking|cracked\s+graphic)\b/i.test(notes)&&!/\b(?:crack(?:ing|ed|s)?)\b/i.test(body))errors.push('Documented graphic cracking must be disclosed in the sales description.');
 if(/\b(?:no tag|tag removed|missing tag)\b/i.test(notes)&&!/\b(?:(?:no|missing|removed)\s+(?:original\s+)?tag|tag\s+(?:is\s+)?(?:missing|removed))\b/i.test(body))errors.push('Seller-reported missing tag must be disclosed in the sales description.');
 const contrastingCuffs=notes.match(/\b(black|white|red|blue|green|yellow|purple|pink|orange|brown|grey|gray)\s+cuffs\b/i);
 if(contrastingCuffs&&(!new RegExp('\\b'+contrastingCuffs[1]+'\\b','i').test(body)||!/\bcuffs\b/i.test(body)))errors.push('Seller-described '+contrastingCuffs[1]+' cuffs are missing from the sales description.');
 if(/\b(?:collar\s+(?:has\s+been\s+)?cut(?:\s+out)?|cut\s+collar|collar\s+removed)\b/i.test(notes)&&(!/\b(?:cut|removed|altered)\b/i.test(copy)||!/\b(?:collar|neck|neckline)\b/i.test(copy)))errors.push('Seller-described cut collar must be disclosed in the listing.');
 return errors;
}
export const label=v=>(v||'').replace(/ \([^)]*\)$/,'');
// Presentation cleanup only. Never add eras, brands or other SEO claims here.
const titleAcronyms=new Set(['USA','US','UK','NYC','LA','NFL','NBA','MLB','NHL','NCAA','NASCAR','HBCU','Y2K','ACG','DKNY','DMX','WWF','WWE','BMW','ATV','WIP','MTV','DC','2XL','3XL','4XL','XS','XXS','XL','XXL','XXXL']);
const titleSmallWords=new Set(['a','an','and','as','at','by','for','from','in','of','on','or','the','to','with']);
export function formatTitle(value){return String(value||'').trim().replace(/\s+/g,' ').split(' ').map((word,index,words)=>word.replace(/[\p{L}\p{N}]+(?:['’][\p{L}]+)*/gu,part=>{
 const lower=part.toLowerCase(),upper=part.toUpperCase();
 if(titleAcronyms.has(upper))return upper;
 if(/^\d{2,4}s$/i.test(part))return lower;
 if(index>0&&index<words.length-1&&titleSmallWords.has(lower))return lower;
 // Respect spellings such as McDonald's, iPhone and Carhartt WIP.
 if(/[a-z][A-Z]/.test(part))return part;
 return lower.charAt(0).toUpperCase()+lower.slice(1);
})).join(' ');}
export function reviewDraft(item,values={}){
 const draft=structuredClone(item);if(!draft.analysis)throw Error('Analyze this item before editing its listing.');
 Object.assign(draft.analysis,values.fields||{});
 const copy=values.description??draft.description??description(draft);
 draft.analysis.title=formatTitle(values.title??copy.split(/\r?\n/)[0]??draft.analysis.title);
 draft.description=copy.replace(/^[^\r\n]*/,draft.analysis.title);
 draft.price=values.price??draft.price;draft.condition=values.condition??draft.condition;
 return draft;
}
export function coverDraft(item,index){
 if(!Number.isInteger(index)||index<0||index>=item.photos.length)throw Error('Select a valid cover photo.');
 const draft=structuredClone(item);if(index===0)return draft;
 draft.photos.unshift(draft.photos.splice(index,1)[0]);draft.approved=false;draft.status=draft.analysis?'review':'photos ready';draft.error='';
 return draft;
}
export function nextReviewSKU(list,currentSKU,selection=[]){
 const selected=new Set(selection),queue=[...list].filter(i=>!selected.size||selected.has(i.sku)).sort((a,b)=>Number(a.sku.slice(2))-Number(b.sku.slice(2)));
 const position=queue.findIndex(i=>i.sku===currentSKU),ordered=[...queue.slice(position+1),...queue.slice(0,Math.max(position,0))];
 return ordered.find(i=>i.sku!==currentSKU&&i.analysis&&!i.approved&&i.status!=='exported'&&!excludedFromBatch(i))?.sku||null;
}
export const excludedFromBatch=item=>['sold','skipped'].includes(item.status);
export function nextBatchSKU(list,currentSKU,selection=[],direction=1){
 const chosen=new Set(selection);if(!chosen.size)return null;
 const queue=[...list].filter(i=>chosen.has(i.sku)&&!excludedFromBatch(i)&&i.status!=='exported'&&!i.approved).sort((a,b)=>Number(a.sku.slice(2))-Number(b.sku.slice(2)));
 const current=Number(currentSKU.slice(2));
 const next=direction<0?[...queue].reverse().find(i=>Number(i.sku.slice(2))<current)||queue.at(-1):queue.find(i=>Number(i.sku.slice(2))>current)||queue[0];
 return next?.sku!==currentSKU?next?.sku||null:null;
}
export function setBatchStatus(item,status){
 if(!['skipped','sold'].includes(status))throw Error('Invalid batch status');
 const draft=structuredClone(item);draft.previousBatchStatus=excludedFromBatch(item)?item.previousBatchStatus:item.status;
 draft.status=status;draft.approved=false;draft.error='';return draft;
}
export function restoreBatchStatus(item){
 if(!excludedFromBatch(item))throw Error('Item is already in the batch');
 const draft=structuredClone(item),previous=draft.previousBatchStatus;
 draft.status=previous==='approved'?'review':previous||(draft.analysis?'review':'new');
 if(previous==='exported')draft.approved=true;
 delete draft.previousBatchStatus;return draft;
}
export function description(item){const a=item.analysis;if(!a)return '';return [a.title,a.body,(a.sizeVerified===true&&!a.tagMissing?'Tagged size: ':'Size: ')+a.size,'Shipping: FREE','Please message us for the exact measurements.','Open to offers!','~AtlantaJake',a.hashtags.map(x=>'#'+x.replace(/^#/, '')).join(' '),item.sku].join('\n\n');}
const standardSizes = new Set(['S','M','L','XL','XXL','XS','XXS','3XL','4XL','One size']);

function depopSize(item,category){
 const size=String(item.analysis?.size??'').trim();
 if(standardSizes.has(size))return size;
 if(!/^Men >> Bottoms >> /.test(category??''))return '';
 if(['3XS','5XL','6XL','Other'].includes(size))return size;
 // The Depop template uses inch labels for the men's bottoms waist sizes.
 const waist=size.match(/^(?:W(?:aist)?\s*)?(\d{2})(?:\s*(?:["″]|in(?:ches)?|W))?(?:\s*(?:[x×]|L)\s*L?\s*\d{2}(?:["″])?)?$/i)?.[1];
 return waist&&Number(waist)>=26&&Number(waist)<=61?waist+'"':'';
}
export function exportErrors(item,tax,photoOrigin){const a=item.analysis;const e=[];if(excludedFromBatch(item))e.push('Skipped or sold items cannot be approved or exported');if(!a)return [...e,'Analysis required'];if(!item.photos?.length)e.push('Photos missing');if(item.photos?.some(p=>!p.url?.startsWith('https://')))e.push('Upload photos before export');else if(photoOrigin&&item.photos?.some(p=>!csvPhotoURL(p,photoOrigin)))e.push('Invalid photo delivery URL');const d=item.description||description(item);if(!a.title?.trim())e.push('Title required');if((d.match(/#[\w]+/g)||[]).length>5)e.push('Use no more than five hashtags for export');if(d.length>1000)e.push('Description exceeds 1,000 characters');if(!Number.isFinite(Number(item.price))||Number(item.price)<=0)e.push('Price required');for(const [k,list] of [['brand','brands'],['color','colors'],['age','ages'],['style1','styles'],['style2','styles']])if(!(['age','style1','style2'].includes(k)&&a[k]==='')&&!tax[list].includes(a[k]))e.push('Select valid '+k);const category=listingCategory(item,tax);if(!tax.categories.includes(category))e.push('Select valid category');if(!depopSize(item,category))e.push('Check export size against the Depop template; keep the original numeric or designer size in the description and do not guess a conversion');for(const [k,list] of [['color2','colors'],['style3','styles']])if(a[k]!==undefined&&a[k]!==''&&!tax[list].includes(a[k]))e.push('Select valid '+k);const sources=listingSources(item);for(const [field,value] of Object.entries(sources))if(value&&!tax.sources.includes(value))e.push('Select valid '+field);if(!tax.conditions.includes(item.condition))e.push('Condition required');return e;}
export function copyStyleSuggestions(copy){
 const notes=[];
 if(/\b(?:standout|statement piece|eye catching|head turning|must have|timeless appeal|souvenir style look|(?:brings?|gives? off|adds?)\s+(?:\w+\s+){0,2}energy|\w+ vibes)\b/i.test(copy))notes.push('Consider replacing promotional filler with specific garment details.');
 if(/\b(?:condition|grade)\s*[:\-]?\s*(?:AB|A|B|C|D|F)\b|\b(?:AB|A|B|C|D|F)\s+(?:condition|grade)\b/i.test(copy))notes.push('Remove internal condition grades from customer copy; disclose documented flaws in plain language.');
 return notes;
}
export function reviewSuggestions(item,tax){if(!item.analysis)return [];const d=item.description||description(item),e=[];if(/\binventory (?:lists|says|notes|describes)\b|\b(?:size is unverified|unverified from photos|confirmed manufacturing year|design or copyright text|no readable (?:neck )?tag is shown)\b/i.test(d))e.push('Move internal verification commentary out of customer copy and into review notes');if(/\b(featuring|quirky|edgy)\b/i.test(d))e.push('Description contains prohibited wording: featuring, quirky or edgy');const tags=d.match(/#[\w]+/g)||[];if(tags.length!==5)e.push('Use exactly five hashtags');else if(new Set(tags.map(t=>t.toLowerCase())).size!==5)e.push('Use five distinct hashtags');e.push(...attributeErrors(item,tax),...sellerFactErrors(item),...copyStyleSuggestions(d));return [...new Set(e)];}
export function validate(item,tax){return [...exportErrors(item,tax),...reviewSuggestions(item,tax)];}
export function photoDeliveryURL(photo,origin){
 if(!origin||photo.provider!=='drive')return photo.url;
 const current=new URL(photo.url),target=new URL(origin);
 if(target.protocol!=='https:'||!/^\/photos\/drive\/AJ\d+\/[A-Za-z0-9_-]{10,200}\/[a-f0-9]{64}(?:\/image\.(?:jpg|png|webp))?$/.test(current.pathname))throw Error('Invalid photo delivery URL');
 const ext=({'image/jpeg':'jpg','image/png':'png','image/webp':'webp'})[photo.mimeType]||current.pathname.match(/\/image\.(jpg|png|webp)$/)?.[1]||'jpg';
 return target.origin+current.pathname.replace(/\/image\.(jpg|png|webp)$/,'')+'/image.'+ext;
}
export function photoPreviewURL(photo,origin){
 if(photo.preview)return photo.preview;
 if(photo.provider==='drive'){try{return photoDeliveryURL(photo,origin);}catch{return photo.url;}}
 if(/^AJ\d+\/[a-f0-9]{64}\.jpg$/.test(photo.key||''))return new URL('/photos/'+photo.key,origin).href;
 return photo.url;
}
const DESIGNER_SOURCE = 'Designer (designer)';
const VINTAGE_SOURCE = 'Vintage (vintage)';
const PRELOVED_SOURCE = 'Preloved (preloved)';

// Recognized designer labels and aliases. The presence of a brand in the Depop list
// alone does not make it a designer label.
const designerLabels = new Set([
 'diesel', 'dieselblackgold',
 'jeanpaulgaultier', 'jpg', 'gaultierjeans',
 'commedesgarcons', 'commedesgarconsplay', 'commedesgarconsshirt', 'commedesgarconsgirl', 'cdg',
 'helmutlang'
]);
function makerKey(value){
 return String(value ?? '').replace(/ \([^)]*\)$/, '').normalize('NFKD')
  .toLowerCase().replace(/[^a-z0-9]/g, '');
}
export function listingSources(item){
 const analysis = item.analysis;
 const source = item.source ?? {};
 const explicitDesigner = [source.Source, source['Source 1'], source.Category]
  .some(value => makerKey(value) === 'designer');
 const designer = analysis.source1 === DESIGNER_SOURCE || explicitDesigner
  || [analysis.brand, source.Brand].some(brand => designerLabels.has(makerKey(brand)));
 if(!designer){
  return {source1:analysis.source1 ?? VINTAGE_SOURCE, source2:PRELOVED_SOURCE};
 }
 const vintage = analysis.source1 === VINTAGE_SOURCE || analysis.source2 === VINTAGE_SOURCE
  || sellerTitleFacts(source).vintage;
 return {source1:DESIGNER_SOURCE, source2:vintage ? VINTAGE_SOURCE : PRELOVED_SOURCE};
}
export function exportAttributes(a){return {color2:a.color2??'Multi (multi)',style3:a.style3??'Y2K (y2_k)'};}
function csvPhotoURL(photo,origin){
 try{
  const url=photoDeliveryURL(photo,origin);
  return url?.startsWith('https://')?url:'';
 }catch{
  return '';
 }
}

export function listingRow(item,tax,photoOrigin,{drafts=false}={}){
 const a=item.analysis;
 const category=a?listingCategory(item,tax):'';
 const attributes=a?exportAttributes(a):{};
 const sources=a?listingSources(item):{};
 const sourceSize=item.source?.['Size/Shape'];
 const inventoryCopy=[item.source?.['Item Name'],item.source?.['Description/Details'],
  sourceSize?'Size: '+sourceSize:'',item.sku].filter(Boolean).join('\n\n');
 const copy=item.description||(a?description(item):inventoryCopy);
 const exportDescription=copy.replace(/^[^\r\n]*/,formatTitle(copy.split(/\r?\n/)[0]));
 const photos=(item.photos??[]).map(photo=>drafts?csvPhotoURL(photo,photoOrigin):photoDeliveryURL(photo,photoOrigin)).filter(Boolean);
 const row={
  Description:exportDescription,Category:category,Price:item.price,Brand:a?.brand,Condition:item.condition,
  Size:depopSize(item,category)||(drafts?'':a?.size),
  'Color 1':a?.color,'Color 2':attributes.color2,'Source 1':sources.source1,'Source 2':sources.source2,
  Age:a?.age,'Style 1':a?.style1,'Style 2':a?.style2,'Style 3':attributes.style3,
  Location:'Atlanta, United States','Domestic Shipping price':'0','International Shipping price':'25',SKU:item.sku
 };
 for(const [index,url] of photos.slice(0,8).entries()){
  row[index===0?'Picture Hero url':'Picture '+(index+1)+' url']=url;
 }
 if(drafts){
  for(const [header,options] of [
   ['Category',tax.categories],['Brand',tax.brands],['Condition',tax.conditions],
   ['Color 1',tax.colors],['Color 2',tax.colors],['Source 1',tax.sources],['Source 2',tax.sources],
   ['Age',tax.ages],['Style 1',tax.styles],['Style 2',tax.styles],['Style 3',tax.styles]
  ]){
   if(!options.includes(row[header]))row[header]='';
  }
  if(!Number.isFinite(Number(row.Price))||Number(row.Price)<=0)row.Price='';
 }
 return Object.fromEntries(tax.headers.map(header=>[header,row[header]??'']));
}

export function exportCSV(items,tax,photoOrigin,{drafts=false}={}){
 if(!items.length||items.length>100)throw Error('Export 1–100 listings at a time.');
 for(const item of items){
  if(excludedFromBatch(item))throw Error(item.sku+': Skipped or sold items cannot be exported.');
  if(drafts)continue;
  const errors=exportErrors(item,tax,photoOrigin);
  if(errors.length||!item.approved)throw Error(item.sku+': '+(errors.join('; ')||'Review and approve first'));
 }
 const records=[['Template version: 6',...Array(25).fill('')],tax.headers,tax.instructions];
 for(const item of items){
  const row=listingRow(item,tax,photoOrigin,{drafts});
  records.push(tax.headers.map(header=>row[header]));
 }
 return records.map(row=>row.map(value=>'"'+String(value).replaceAll('"','""')+'"').join(',')).join('\r\n');
}
export function importItem(source){const price=Number(source.RRP.replace(/[^\d.]/g,''));return {sku:source.SKU,source,price:price>0?(Math.round(price*125)/100).toFixed(2):'',condition:({'A':'Used - Excellent (used_excellent)','AB':'Used - Good (used_good)','B':'Used - Fair (used_fair)'})[source.Condition]||'',photos:[],approved:false,status:'new'};}
export function mergeInventorySource(existing,source){
 if(!existing)return {item:importItem(source),change:'created'};
 if(existing.status==='exported')return {item:existing,change:'exported'};
 if(excludedFromBatch(existing))return {item:existing,change:'excluded'};
 const equal=(a,b)=>JSON.stringify(Object.entries(a).sort(([x],[y])=>x.localeCompare(y)))===JSON.stringify(Object.entries(b).sort(([x],[y])=>x.localeCompare(y)));
 if(equal(existing.source,source))return {item:existing,change:'unchanged'};
 const oldDefaults=importItem(existing.source),newDefaults=importItem(source),item=structuredClone(existing);
 item.source=source;
 if(item.price===oldDefaults.price)item.price=newDefaults.price;
 if(item.condition===oldDefaults.condition)item.condition=newDefaults.condition;
 item.approved=false;item.error='';item.status='inventory changed';
 return {item,change:'updated'};
}
