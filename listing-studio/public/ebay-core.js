import {renderEbayHTML} from './ebay-template.js';
import {categoryPlan,EBAY_CATEGORIES,genericCondition} from './ebay-categories.js';
export {categoryPlan,EBAY_CATEGORIES,genericCondition};
export const EBAY_STANDARD='2026-12-17-ebay-v5';
export const EBAY_CONDITIONS=[['1000','New with tags'],['1500','New without tags'],['1750','New with defects'],['2990','Pre-owned - Excellent'],['3000','Pre-owned - Good'],['3010','Pre-owned - Fair']];
export const GRADE_CONDITIONS={N:'1000',A:'2990',AB:'3000',B:'3010'};
export const sourceSnapshot=source=>JSON.stringify(Object.fromEntries(Object.entries(source||{}).sort(([a],[b])=>a.localeCompare(b))));
export function sold(item){return item?.status==='sold'||/^(?:no|n|false|0|sold(?: out)?[!.*]*|out[- ]of[- ]stock)$/i.test(String(item?.source?.['In Stock']??'').trim());}
export function gradeId(source,id){
 const grade=String(source?.Condition||source?.['eBay Condition']||'').trim().toUpperCase();
 const value=GRADE_CONDITIONS[grade]||'';
 return genericCondition(id)&&['2990','3010'].includes(value)?'3000':value;
}
export function initialEbayDraft(item){
 const categoryId=categoryPlan(item.source).id;
 return {sku:item.sku,revision:0,title:'',about:'',conditionNotes:'',categoryId,conditionId:gradeId(item.source,categoryId),price:String(item.source?.['YOUR PRICE']??'').replace(/[$,]/g,'').trim(),quantity:'1',freeShipping:true,photos:structuredClone(item.photos||[]),specifics:[],flags:[],evidence:[],approved:false,status:'draft',sourceSnapshot:sourceSnapshot(item.source)};}
export function validPhotoURL(photo,sku,origin){
 try{const u=new URL(photo.url);return u.protocol==='https:'&&u.origin===origin&&!u.search&&!u.hash&&new RegExp('^/photos/(?:'+sku+'/[a-f0-9]{64}\\.jpg|drive/'+sku+'/[A-Za-z0-9_-]{10,200}/[a-f0-9]{64}/image\\.(?:jpg|png|webp))$').test(u.pathname);}catch{return false;}
}
// Seller text and printed names may deliberately differ from the manufacturer.
export function identityTerms(source={}){
 const name=String(source['Item Name']||'');
 const all=[name,source['Description/Details'],source['Additional Info']].filter(Boolean).join(' ');
 const seasons=[...new Set((name.match(/\b(?:SS|FW|AW)\s?(?:20)?\d{2}\b/gi)||[]).map(code=>code.toUpperCase().replace(' ','')))];
 const marks=[...name.matchAll(/(?:^|[^\p{L}\d])([\p{L}\d'’-]+(?:\s+[\p{L}\d'’-]+)?)[®™]/gu)].map(m=>m[1]);
 const singleStitch=/\bsingle[- ]stitch(?:ed)?\b/i.test(all)&&!/\b(?:not|no)\s+single[- ]stitch/i.test(all);
 return {seasons,marks,singleStitch};
}
const normalizeSize=s=>String(s||'').toLowerCase().replace(/\b(?:os|o\/s|osfa|one[- ]size(?: fits all)?)\b/g,'onesize').replace(/(\d)\.(?=\d)/g,'$1decimal').replace(/[^a-z0-9]+/g,' ').trim();
export function ebayWarnings(d,item,origin){
 const warnings=[];
 const plan=categoryPlan(item.source);
 const copy=[d.title,d.about,d.conditionNotes].join(' ');
 const facts=[item.source?.['Item Name'],item.source?.['Description/Details'],item.source?.['Additional Info']].join(' ');
 if(!/^(yes|true|1|y)$/i.test(String(item.source?.['In Stock']??'').trim())&&!sold(item))warnings.push('Confirm inventory availability before publishing.');
 if(plan.lot)warnings.push('Lot or bundle. Confirm contents, quantity and lot category.');
 if(plan.defaulted&&d.categoryId&&plan.choices.some(([id,label])=>id===d.categoryId&&label.startsWith('Men')))warnings.push('Men’s is the adult default. Check for contrary tag information.');
 if(genericCondition(d.categoryId))warnings.push('Check the non-apparel condition options in Seller Hub. Keep the exact wear description.');
 if(/\b(?:qty\s*[:=]?\s*\d+|grade\s+(?:A|AB|B|N)|condition\s+(?:AB|A|B|N)\b|SB\s*=|your price|RRP|AJ\d{2,})\b/i.test(copy))warnings.push('Remove inventory shorthand from buyer copy.');
 if(/\b(?:timeless|wardrobe staple|must[- ]have|elevate your|perfect for|smart.casual|most iconic|cultural heritage|turn heads|standout|quirky|edgy|on file)\b/i.test(copy))warnings.push('Replace generic sales language with a specific item detail.');
 if([/\bauthentic\b/i,/\brare\b/i,/\bdeadstock\b/i,/\bno (?:visible )?flaws\b/i].some(re=>re.test(copy)&&!re.test(facts)))warnings.push('Verify claims about authenticity, rarity, deadstock or lack of flaws.');
 if(d.about.trim()&&d.about.trim().split(/\s+/).length<12)warnings.push('Add a distinguishing design, construction or fit detail when available.');
 if(d.title&&/\bvintage\b/i.test(facts)&&!/\bvintage[ -](?:inspired|style|look)\b/i.test(facts)&&!/\bvintage\b/i.test(d.title))warnings.push('Seller marked this item vintage. Check the title.');
 if(d.title&&d.about){
  const terms=identityTerms(item.source);
  for(const code of terms.seasons)if(!d.title.replace(/\s/g,'').toUpperCase().includes(code))warnings.push('Check missing season code in the title: '+code+'.');
  for(const mark of terms.marks)if(!copy.toLowerCase().includes(mark.toLowerCase()))warnings.push('Verify artwork wording against the seller text: '+mark+'. Keep it distinct from the brand.');
  if(terms.singleStitch&&!/\bsingle[- ]stitch/i.test(copy))warnings.push('Check the single-stitch detail from the inventory.');
  if(/\b(?:stitch marks|residue or|no other (?:specific )?flaws|possible damage|appears to|may be)\b/i.test(d.conditionNotes))warnings.push('Check uncertain wear claims against the photos. Keep unresolved questions in review.');
  const missing=[...new Set(facts.match(/\b(?:19|20)\d\d\b/g)||[])].filter(y=>!copy.includes(y));
  if(missing.length)warnings.push('Check omitted date or number from the inventory: '+missing.join(', '));
  for(const [pattern,word] of [[/\bdry rot\b/i,'dry rot'],[/\b(?:stain|staining|stains|stained)\b/i,'staining'],[/\bholes?\b/i,'holes'],[/\b(?:cut collar|collar cut)\b/i,'cut collar'],[/\b(?:soft|softness)\b/i,'softness'],[/\b(?:repair(?:s|ed)?|torn|tear|ripped|rip)\b/i,'damage or repairs'],[/\b(?:cropped|altered|hemmed)\b/i,'alteration'],[/\b(?:fading|faded)\b/i,'fading']]){
   if(pattern.test(facts)&&!pattern.test(copy))warnings.push('Check seller detail missing from the copy: '+word+'.');
  }
 }
 if(d.photos.some((p,i,a)=>p.name&&a.slice(0,i).some(q=>q.name?.replace(/\.\w+$/,'')===p.name.replace(/\.\w+$/,''))))warnings.push('Some filenames repeat. Check the gallery for duplicate views.');
 if(d.title&&d.about){
  const statedSize=String(item.source?.['Size/Shape']||'').trim();
  const specific=k=>d.specifics.find(p=>k.test(p.name))?.value;
  const code=specific(/^(style code|mpn|model number)$/i);
  if(code&&!/does not apply|unknown/i.test(code)&&!d.title.toLowerCase().includes(code.toLowerCase()))warnings.push('Check whether the title should include the model or style code '+code+'.');
  const hasSize=v=>(' '+normalizeSize(v)+' ').includes(' '+normalizeSize(statedSize)+' ');
  if(statedSize&&!hasSize(copy)&&!d.specifics.some(p=>/size/i.test(p.name)&&hasSize(p.value)))warnings.push('Check inventory size '+statedSize+' against this draft.');
  const tagged=specific(/^size$/i);
  if(tagged&&statedSize&&normalizeSize(tagged)!==normalizeSize(statedSize))warnings.push('Check suggested size '+tagged+' against inventory size '+statedSize+'.');
  if(d.generatedAt&&!d.specifics.length)warnings.push('Check missing item specifics before import.');
 }
 if(!d.title.trim())warnings.push('Title is missing.');
 if(d.title.length>80)warnings.push(`Title has ${d.title.length} characters; shorten to 80 before import.`);
 if(!/^\d+$/.test(d.categoryId))warnings.push('Category is required for eBay draft import.');
 else if(!EBAY_CATEGORIES.some(([id])=>id===d.categoryId))warnings.push('Custom category: check its required specifics and allowed conditions in Seller Hub.');
 if(!EBAY_CONDITIONS.some(([id])=>id===d.conditionId))warnings.push('Select a category-appropriate eBay condition; unrecognized grades require review.');
 if(!/^\d+(?:\.\d{1,2})?$/.test(d.price)||Number(d.price)<=0)warnings.push('Enter a positive eBay price. Missing catalogue prices stay blank.');
 if(!/^[1-9]\d*$/.test(d.quantity))warnings.push('Quantity must be a positive whole number.');
 if(!d.about.trim())warnings.push('About This Piece is empty.');
 if(!d.conditionNotes.trim())warnings.push('Condition Notes are empty.');
 if(/\b(?:seller(?:[- ]listed|\s+(?:notes|says|states|reports))|brand\s+bucket|listed\s+brand|inventory\s+(?:field|notes?|says)|provided\s+photos)\b/i.test([d.title,d.about,d.conditionNotes].join(' ')))warnings.push('Rewrite internal source commentary as direct buyer-facing description.');
 if(d.generatedAt&&d.standard!==EBAY_STANDARD)warnings.push('Generated with an older writing standard. Review the copy before approval.');
 if(!d.photos.length)warnings.push('No gallery photos. Add photos in Studio or Seller Hub.');
 if(d.photos.some(p=>!validPhotoURL(p,d.sku,origin)))warnings.push('Unusable photo links are omitted from CSV. Reload photos from Drive.');
 if(d.sourceSnapshot!==sourceSnapshot(item.source))warnings.push('Inventory changed since this draft was saved. Review the source and update the draft.');
 if(d.generatedAt&&d.price&&Number(d.price)<=5&&d.freeShipping)warnings.push('Check this low selling price against free shipping costs.');
 if(!d.approved)warnings.push('This draft has not been approved.');
 if(!d.generatedAt)warnings.push('No generated eBay copy yet; edit the blank draft or generate it.');
 if(d.freeShipping)warnings.push('Set free shipping in Seller Hub to match this description.');
 if(d.specifics.length)warnings.push('Suggested item specifics are saved here for review; the supplied 11-column draft template does not export them.');
 return [...new Set([...warnings,...(d.flags||[])])];
}
export function buildEbayCSV(drafts,template,origin){
 if(template.length!==5||template.some(r=>r.length!==11)||template[4][7]!=='Item photo URL'||!template[4][0].startsWith('Action('))throw Error('Invalid eBay draft template.');
 const rows=template.map(r=>[...r]);
 for(const d of drafts)rows.push(['Draft',d.sku,/^\d+$/.test(d.categoryId)?d.categoryId:'',d.title,'',/^\d+(?:\.\d{1,2})?$/.test(d.price)&&Number(d.price)>0?d.price:'',/^[1-9]\d*$/.test(d.quantity)?d.quantity:'',d.photos.filter(p=>validPhotoURL(p,d.sku,origin)).map(p=>p.url).join('|'),EBAY_CONDITIONS.some(([id])=>id===d.conditionId)?d.conditionId:'',renderEbayHTML(d),'FixedPrice']);
 return '\uFEFF'+rows.map(r=>r.map(v=>'"'+String(v??'').replace(/"/g,'""')+'"').join(',')).join('\r\n')+'\r\n';
}
