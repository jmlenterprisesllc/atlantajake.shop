import {renderEbayHTML} from './ebay-template.js';
export const EBAY_STANDARD='2026-12-09-ebay-v3';
// Pilot choices, never a blanket department/category conversion from Depop.
export const EBAY_CATEGORIES=[
 ['155183',"Men's Hoodies & Sweatshirts"],['11483',"Men's Jeans"],['52365',"Men's Hats"],
 ['15687',"Men's T-Shirts"],['57990',"Men's Casual Button-Down Shirts"],['57989',"Men's Pants"],
 ['57988',"Men's Coats, Jackets & Vests"],['11484',"Men's Sweaters"],['15689',"Men's Shorts"]
];
export const EBAY_CONDITIONS=[['1000','New with tags'],['1500','New without tags'],['1750','New with defects'],['2990','Pre-owned - Excellent'],['3000','Pre-owned - Good'],['3010','Pre-owned - Fair']];
export const GRADE_CONDITIONS={N:'1000',A:'2990',AB:'3000',B:'3010'};
export const sourceSnapshot=source=>JSON.stringify(Object.fromEntries(Object.entries(source||{}).sort(([a],[b])=>a.localeCompare(b))));
export function sold(item){return item?.status==='sold'||/^(?:no|n|false|0|sold(?: out)?|out[- ]of[- ]stock)$/i.test(String(item?.source?.['In Stock']??'').trim());}
export function initialEbayDraft(item){return {sku:item.sku,revision:0,title:'',about:'',conditionNotes:'',categoryId:'',conditionId:GRADE_CONDITIONS[String(item.source?.Condition||'').trim().toUpperCase()]||'',price:String(item.source?.['YOUR PRICE']??'').replace(/[$,]/g,'').trim(),quantity:'1',freeShipping:true,photos:structuredClone(item.photos||[]),specifics:[],flags:[],evidence:[],approved:false,status:'draft',sourceSnapshot:sourceSnapshot(item.source)};}
export function validPhotoURL(photo,sku,origin){
 try{const u=new URL(photo.url);return u.protocol==='https:'&&u.origin===origin&&!u.search&&!u.hash&&new RegExp('^/photos/(?:'+sku+'/[a-f0-9]{64}\\.jpg|drive/'+sku+'/[A-Za-z0-9_-]{10,200}/[a-f0-9]{64}/image\\.(?:jpg|png|webp))$').test(u.pathname);}catch{return false;}
}
export function ebayWarnings(d,item,origin){
 const warnings=[];
 if(!d.title.trim())warnings.push('Title is missing.');
 if(d.title.length>80)warnings.push(`Title has ${d.title.length} characters; shorten to 80 before import.`);
 if(!/^\d+$/.test(d.categoryId))warnings.push('Category is required for eBay draft import.');
 else if(!EBAY_CATEGORIES.some(([id])=>id===d.categoryId))warnings.push('Custom category: check its required specifics and allowed conditions in Seller Hub.');
 if(!EBAY_CONDITIONS.some(([id])=>id===d.conditionId))warnings.push('Select a category-appropriate eBay condition; unrecognized grades require review.');
 if(!/^\d+(?:\.\d{1,2})?$/.test(d.price)||Number(d.price)<=0)warnings.push('Enter a positive eBay price. No RRP or Depop markup is substituted.');
 if(!/^[1-9]\d*$/.test(d.quantity))warnings.push('Quantity must be a positive whole number.');
 if(!d.about.trim())warnings.push('About This Piece is empty.');
 if(!d.conditionNotes.trim())warnings.push('Condition Notes are empty.');
 if(/\b(?:seller(?:[- ]listed|\s+(?:notes|says|states|reports))|brand\s+bucket|listed\s+brand|inventory\s+(?:field|notes?|says)|provided\s+photos)\b/i.test([d.title,d.about,d.conditionNotes].join(' ')))warnings.push('Rewrite internal source commentary as direct buyer-facing description.');
 if(d.generatedAt&&d.standard!==EBAY_STANDARD)warnings.push('Generated with an older writing standard. Review the copy before approval.');
 if(!d.photos.length)warnings.push('No gallery photos. Add photos in Studio or Seller Hub.');
 if(d.photos.some(p=>!validPhotoURL(p,d.sku,origin)))warnings.push('Unusable photo links are omitted from CSV. Reload photos from Drive.');
 if(d.sourceSnapshot!==sourceSnapshot(item.source))warnings.push('Inventory changed since this draft was saved. Review the source and update the draft.');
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
