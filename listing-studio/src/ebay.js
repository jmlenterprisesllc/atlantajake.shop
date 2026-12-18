import {refreshCatalogue,snapshot} from './ebay-catalogue.js';
import {categoryPlan,recommendedCategory} from '../public/ebay-categories.js';
import {driveReady,drivePhotos} from './drive.js';
import {initialEbayDraft,ebayWarnings,buildEbayCSV,sourceSnapshot,sold,validPhotoURL,gradeId} from '../public/ebay-core.js';
import {EBAY_INSTRUCTIONS,listingSchema,listingBrief,EBAY_STANDARD} from './ebay-prompt.js';
const json=(data,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'no-store'}});
const fail=(message,status=400)=>Object.assign(Error(message),{status});
const skuOK=s=>typeof s==='string'&&/^AJ\d+$/.test(s);
async function body(req){const raw=await req.text();if(raw.length>100000)throw fail('Request is too large.',413);try{return JSON.parse(raw);}catch{throw fail('Invalid JSON.');}}
async function inventory(env,sku,cache){
 const catalogue=cache===undefined?await snapshot(env):cache;
 const source=catalogue?.items.get(sku);
 if(!catalogue)throw fail('Refresh Main Inventory to load your eBay catalogue.',409);
 if(!source)throw fail('This SKU is no longer in Main Inventory. Reload the catalogue.',409);
 return {sku,source};
}
function restore(item,row){
 if(!row)return initialEbayDraft(item);
 const draft={...JSON.parse(row.data),revision:row.revision};
 if(draft.sourceSnapshot!==sourceSnapshot(item.source)){
  draft.approved=false;
  draft.status='review';
  const old=JSON.parse(draft.sourceSnapshot||'{}');
  const previous=initialEbayDraft({sku:item.sku,source:old}),latest=initialEbayDraft(item);
  if(!draft.priceEdited&&draft.price===previous.price)draft.price=latest.price;
  if(!draft.conditionEdited&&draft.conditionId===gradeId(old,draft.categoryId))draft.conditionId=gradeId(item.source,draft.categoryId);
  if(draft.categoryEdited===false&&!draft.generatedAt)draft.categoryId=latest.categoryId;
 }
 return draft;
}
async function draftFor(env,item){const row=await env.DB.prepare('SELECT data,revision FROM ebay_drafts WHERE sku=?').bind(item.sku).first();return restore(item,row);}
async function save(env,d,expected){
 const revision=expected+1,record={categoryEdited:!!(expected&&d.categoryId),...d,revision};
 const result=expected===0?
 await env.DB.prepare('INSERT INTO ebay_drafts(sku,data,revision,updated) VALUES(?,?,?,?) ON CONFLICT(sku) DO NOTHING').bind(d.sku,JSON.stringify(record),revision,Date.now()).run():
 await env.DB.prepare('UPDATE ebay_drafts SET data=?,revision=?,updated=? WHERE sku=? AND revision=?').bind(JSON.stringify(record),revision,Date.now(),d.sku,expected).run();
 if(!result.meta.changes)throw fail('This eBay draft changed in another action. Reload before saving; your edits have not overwritten it.',409);
 return record;
}
function edits(input,current){
 if(input.revision!==current.revision)throw fail('This eBay draft changed. Reload before saving.',409);
 const d={...current};
 for(const key of ['title','about','conditionNotes','categoryId','conditionId','price','quantity']){if(typeof input[key]!=='string'||input[key].length>(['about','conditionNotes'].includes(key)?12000:500))throw fail('Invalid '+key);d[key]=input[key];}
 if(typeof input.freeShipping!=='boolean'||typeof input.approved!=='boolean')throw fail('Invalid review state.');
 if(!Array.isArray(input.specifics)||input.specifics.length>40||input.specifics.some(p=>!p||typeof p.name!=='string'||typeof p.value!=='string'||p.name.length>100||p.value.length>500))throw fail('Invalid suggested specifics.');
 // The client may reorder existing photos, not supply remote URLs or another SKU's photos.
 const urls=input.photoOrder;
 if(!Array.isArray(urls)||urls.length!==current.photos.length||new Set(urls).size!==urls.length||urls.some(url=>!current.photos.some(p=>p.url===url)))throw fail('Photo order must contain each current photo exactly once.');
 if(input.sourceSnapshot&&input.sourceSnapshot!==current.sourceSnapshot)throw fail('Inventory changed in another window. Reload before saving.',409);
 if(d.price!==current.price)d.priceEdited=true;
 if(d.categoryId!==current.categoryId)d.categoryEdited=true;
 if(d.conditionId!==current.conditionId)d.conditionEdited=true;
 d.photos=urls.map(url=>current.photos.find(p=>p.url===url));d.specifics=input.specifics;
 d.freeShipping=input.freeShipping;d.approved=input.approved;d.status=input.approved?'approved':'review';
 return d;
}
async function loadDrivePhotos(env,sku,folderId,origin,limit=8){
 try{return await drivePhotos(env,sku,folderId,origin,limit);}catch(error){
  const message=/^(Convert unsupported|AJ\d+ needs|SKU folder must|Drive request failed|Drive authorization failed|Invalid Drive identifier|Folder exceeds)/.test(error.message)?error.message:'Drive photos could not load. Check the connection and SKU folder, then retry.';
  throw fail(message,400);
 }
}
async function freshPhotos(env,d,origin){
 const sets=new Map(),out=[];
 for(const p of d.photos){
  if(p.provider==='drive'){
   if(!driveReady(env)||!p.folderId||!p.fileId)throw fail('Reload photos from Drive.');
   if(!sets.has(p.folderId))sets.set(p.folderId,await loadDrivePhotos(env,d.sku,p.folderId,origin,64));
   const match=sets.get(p.folderId).find(x=>x.fileId===p.fileId);if(!match)throw fail('A photo is missing from the SKU folder. Reload photos from Drive.');out.push(match);
  }else{
   if(!new RegExp('^'+d.sku+'/[a-f0-9]{64}\\.jpg$').test(p.key)||!env.PHOTOS||!await env.PHOTOS.head(p.key))throw fail('A saved photo is missing. Load photos from Drive.');
   out.push({...p,url:origin+'/photos/'+p.key});
  }
 }
 return out;
}
export async function ebayRoute(req,env){
 try{
 const u=new URL(req.url),path=u.pathname;
 if(path==='/api/ebay/refresh'&&req.method==='POST')return json(await refreshCatalogue(req,env));
 if(path==='/api/ebay/items'&&req.method==='GET'){
  const [catalogue,draftRows]=await Promise.all([snapshot(env),env.DB.prepare('SELECT data,revision FROM ebay_drafts').all()]);
  const drafts=new Map(draftRows.results.map(r=>[JSON.parse(r.data).sku,r]));
  if(!catalogue)return json([]);
  const items=[...catalogue.items.values()].map(source=>({sku:source.SKU,source}));
  return json(items.map(item=>{
   const draft=restore(item,drafts.get(item.sku));
   return {sku:item.sku,source:item.source,catalogueUpdated:catalogue?.updated,sold:sold(item),draft,warnings:ebayWarnings(draft,item,u.origin)};
  }));
 }
 if(path==='/api/ebay/exports'&&req.method==='GET'){const r=await env.DB.prepare('SELECT id,skus,created FROM ebay_exports ORDER BY created DESC LIMIT 20').all();return json(r.results.map(r=>({...r,skus:JSON.parse(r.skus)})));}
 const history=path.match(/^\/api\/ebay\/exports\/([a-f0-9-]{36})$/);
 if(history&&req.method==='GET'){const r=await env.DB.prepare('SELECT csv FROM ebay_exports WHERE id=?').bind(history[1]).first();if(!r)throw fail('Export not found.',404);return new Response(r.csv,{headers:{'Content-Type':'text/csv;charset=utf-8','Cache-Control':'no-store','Content-Disposition':'attachment; filename="AtlantaJake_eBay_'+history[1]+'.csv"'}});}
 if(path==='/api/ebay/export'&&req.method==='POST'){
  const {skus}=await body(req);if(!Array.isArray(skus)||!skus.length||skus.length>100||new Set(skus).size!==skus.length||skus.some(s=>!skuOK(s)))throw fail('Select 1–100 distinct SKUs per export.');
  const drafts=[],warnings={},catalogue=await snapshot(env);
  for(const sku of skus){const item=await inventory(env,sku,catalogue);if(sold(item)){warnings[sku]=['Sold or out of stock: excluded from export.'];continue;}const d=await draftFor(env,item);drafts.push(d);warnings[sku]=ebayWarnings(d,item,u.origin);}
  if(!drafts.length)throw fail('All selected items are sold or out of stock.');
  const template=await(await env.ASSETS.fetch(new Request(u.origin+'/ebay-csv-template.json'))).json();
  const csv=buildEbayCSV(drafts,template,u.origin),id=crypto.randomUUID();let historySaved=true;
  try{await env.DB.prepare('INSERT INTO ebay_exports(id,csv,skus,created) VALUES(?,?,?,?)').bind(id,csv,JSON.stringify(drafts.map(d=>d.sku)),Date.now()).run();}catch{historySaved=false;}
  return json({id,csv,warnings,historySaved,count:drafts.length});
 }
 const itemRoute=path.match(/^\/api\/ebay\/items\/(AJ\d+)$/);
 if(itemRoute&&req.method==='PUT'){
  const input=await body(req),item=await inventory(env,itemRoute[1]);if(sold(item))throw fail('This item is sold or out of stock.',409);
  const current=await draftFor(env,item);
  if(input.reviewedSource&&input.reviewedSource!==sourceSnapshot(item.source))throw fail('Main Inventory changed during review. Reload before saving.',409);
  const d=edits(input,current);d.sourceSnapshot=sourceSnapshot(item.source);
  return json(await save(env,d,current.revision));
 }
 if(['/api/ebay/photos','/api/ebay/gallery'].includes(path)&&req.method==='POST'){
  const {sku,folderId,revision,fileIds}=await body(req);if(!skuOK(sku))throw fail('Invalid SKU.');
  const item=await inventory(env,sku);if(sold(item))throw fail('This item is sold or out of stock.',409);
  if(!driveReady(env))throw fail('Drive connection is not configured.',503);
  const current=await draftFor(env,item);if(revision!==current.revision)throw fail('Draft changed. Reload before loading photos.',409);
  const picker=path==='/api/ebay/gallery';
  // Keep a curated set across bulk reloads. Explicit picker changes replace that set.
  const keepSelection=!picker&&!fileIds&&(current.photoSelection||current.generatedAt)&&current.photos.length&&current.photos.every(p=>p.provider==='drive');
  let photos=await loadDrivePhotos(env,sku,folderId,u.origin,picker||fileIds||keepSelection?64:8);
  if(keepSelection){
   photos=current.photos.map(old=>photos.find(p=>p.fileId===old.fileId));
   if(photos.some(p=>!p))throw fail('A selected photo is missing. Open this item and choose Drive photos again.');
  }
  if(picker)return json(photos);
  if(fileIds){
   if(!Array.isArray(fileIds)||!fileIds.length||fileIds.length>8||new Set(fileIds).size!==fileIds.length||fileIds.some(id=>!photos.some(p=>p.fileId===id)))throw fail('Choose 1–8 different photos from this SKU folder.');
   photos=fileIds.map(id=>photos.find(p=>p.fileId===id));
  }
  // Retain the chosen gallery order when the same files are reloaded.
  const rank=new Map(current.photos.map((p,i)=>[p.fileId,i]));photos.sort((a,b)=>(rank.get(a.fileId)??999)-(rank.get(b.fileId)??999));
  if(JSON.stringify(photos)===JSON.stringify(current.photos)&&(!fileIds||current.photoSelection))return json(current);
  return json(await save(env,{...current,photos,photoSelection:!!(fileIds||keepSelection),approved:false,status:'review',flags:current.title?[...new Set([...current.flags,'Photos changed. Review the existing copy against the new gallery.'])]:current.flags},current.revision));
 }
 if(path==='/api/ebay/analyze'&&req.method==='POST'){
  const {sku,replace=false,revision}=await body(req);if(!skuOK(sku)||typeof replace!=='boolean')throw fail('Invalid analysis request.');
  const item=await inventory(env,sku);if(sold(item))throw fail('This item is sold or out of stock.',409);
  const current=await draftFor(env,item);if(current.generatedAt&&!replace)return json(current);
  if(revision!==current.revision)throw fail('Draft changed. Reload before generating.',409);
  if(!env.OPENAI_API_KEY||!(env.OPENAI_EBAY_MODEL||env.OPENAI_MODEL))throw fail('Configure an OpenAI model and API key before generating.',503);
  if(!current.photos.length||current.photos.length>8)throw fail('Load 1–8 photos before generating.');
  const token=crypto.randomUUID(),lease=await env.DB.prepare('INSERT INTO ebay_analysis_locks(sku,token,expires) VALUES(?,?,?) ON CONFLICT(sku) DO UPDATE SET token=excluded.token,expires=excluded.expires WHERE expires<?').bind(sku,token,Date.now()+600000,Date.now()).run();
  if(!lease.meta.changes)throw fail('This eBay item is already being generated. Wait before retrying.',409);
  try{
   const afterLock=await draftFor(env,item);
   if(afterLock.revision!==current.revision){if(afterLock.generatedAt&&!replace)return json(afterLock);throw fail('Draft changed before generation. Reload before retrying.',409);}
   const photos=await freshPhotos(env,current,u.origin);
   if(photos.some(p=>!validPhotoURL(p,sku,u.origin)))throw fail('Photos need public HTTPS delivery URLs.');
   const model=env.OPENAI_EBAY_MODEL||env.OPENAI_MODEL;
   const lockedCategory=current.categoryEdited||(!('categoryEdited' in current)&&current.revision>0&&!!current.categoryId);
   const brief=listingBrief(item.source,lockedCategory?current.categoryId:'');
   const ebaySchema=listingSchema(brief.categoryChoices);
   const content=[{type:'input_text',text:JSON.stringify(brief)},...photos.map(p=>({type:'input_image',image_url:p.url,detail:'high'}))];
   const response=await fetch('https://api.openai.com/v1/responses',{method:'POST',headers:{Authorization:'Bearer '+env.OPENAI_API_KEY,'Content-Type':'application/json'},body:JSON.stringify({model,store:false,instructions:EBAY_INSTRUCTIONS,input:[{role:'user',content}],text:{format:{type:'json_schema',name:'ebay_listing',strict:true,schema:ebaySchema}},max_output_tokens:3200})});
   if(!response.ok)throw fail('eBay generation failed ('+response.status+'). Your saved draft is retained; check billing/model access before retrying.',502);
   const result=await response.json();if(result.status!=='completed')throw fail('Generation did not complete. Your saved draft is retained.',502);
   let output;try{output=JSON.parse(result.output?.flatMap(x=>x.content||[]).filter(x=>x.type==='output_text').map(x=>x.text).join(''));}catch{throw fail('Generation returned no usable listing. Your saved draft is retained.',502);}
   if(['title','about','conditionNotes','categoryId'].some(k=>typeof output[k]!=='string')||!Array.isArray(output.specifics)||output.specifics.some(p=>typeof p.name!=='string'||typeof p.value!=='string')||!Array.isArray(output.flags)||output.flags.some(v=>typeof v!=='string')||!Array.isArray(output.evidence)||output.evidence.some(p=>typeof p.fact!=='string'||typeof p.support!=='string')||!ebaySchema.properties.categoryId.enum.includes(output.categoryId))throw fail('Generation returned an invalid listing. Your saved draft is retained.',502);
   if(output.title.length>80||!output.title.trim()||!output.about.trim()||!output.evidence.length||
    output.evidence.some(p=>typeof p?.fact!=='string'||typeof p?.support!=='string')||
    output.specifics.some(p=>p.name.length>100||p.value.length>500)||
    output.specifics.length>40||output.about.length>12000||output.conditionNotes.length>12000)
    throw fail('Incomplete copy, unsupported field length or missing evidence. The existing draft was kept.',502);
   // Check Main Inventory again after the paid call; never approve stale source facts.
   const latest=await inventory(env,sku);if(sold(latest)||sourceSnapshot(latest.source)!==sourceSnapshot(item.source))throw fail('Inventory changed during generation. The saved draft was retained; review inventory before retrying.',409);
   const suggestedCategory=recommendedCategory(categoryPlan(item.source),output);
   const categoryId=lockedCategory?current.categoryId:suggestedCategory;
   const conditionId=current.conditionEdited||current.conditionId!==gradeId(item.source,current.categoryId)?current.conditionId:gradeId(item.source,categoryId);
   if(!categoryId&&!output.flags.some(f=>/category/i.test(f)))output.flags.push('Review the product type and department before import.');
   if(lockedCategory&&categoryId!==suggestedCategory)output.flags.push('Your saved category was kept. Check it against the photo evidence.');
   const d={...current,title:output.title,about:output.about,conditionNotes:output.conditionNotes,categoryId,categoryEdited:!!lockedCategory,conditionId,specifics:output.specifics,evidence:output.evidence,flags:output.flags,photos,approved:false,status:'review',sourceSnapshot:sourceSnapshot(item.source),generatedAt:Date.now(),standard:EBAY_STANDARD,model,usage:result.usage};
   return json(await save(env,d,current.revision));
  }finally{await env.DB.prepare('DELETE FROM ebay_analysis_locks WHERE sku=? AND token=?').bind(sku,token).run();}
 }
 return json({error:'Not found'},404);
 }catch(error){return json({error:error.status?error.message:'eBay request failed. Check the database migration and connections; saved drafts were retained.'},error.status||500);}
}
