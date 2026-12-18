import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {DatabaseSync} from 'node:sqlite';
import {JSDOM} from 'jsdom';
import {generateKeyPair,exportPKCS8} from 'jose';
import worker from '../src/worker.js';
import {session} from '../src/auth.js';
import * as core from '../public/ebay-core.js';
import * as template from '../public/ebay-template.js';
import {parseCSV} from '../public/core.js';
const csvTemplate=JSON.parse(await readFile(new URL('../public/ebay-csv-template.json',import.meta.url),'utf8'));
const html=await readFile(new URL('../public/ebay.html',import.meta.url),'utf8');
const app=await readFile(new URL('../public/ebay.js',import.meta.url),'utf8');
const migration1=await readFile(new URL('../migrations/0001_items.sql',import.meta.url),'utf8');
const migration2=await readFile(new URL('../migrations/0002_ebay.sql',import.meta.url),'utf8');
const origin='https://studio.example';
const photo=n=>({key:'AJ9001/'+String(n).repeat(64)+'.jpg',name:n+'.jpg',url:origin+'/photos/AJ9001/'+String(n).repeat(64)+'.jpg'});
const item=()=>({sku:'AJ9001',source:{SKU:'AJ9001','Item Name':'Vintage Red Graphic Crewneck','YOUR PRICE':'$40.00',RRP:'100',Condition:'AB','Size/Shape':'36','In Stock':'Yes'},price:'125',status:'exported',approved:true,analysis:{title:'Depop copy'},photos:[photo(1),photo(2)]});
const payload=d=>({...d,photoOrder:d.photos.map(p=>p.url)});
function fixture(){
 const sql=new DatabaseSync(':memory:');sql.exec(migration1+migration2+migration2);
 const seed=item();sql.prepare('INSERT INTO items VALUES(?,?,?)').run(seed.sku,JSON.stringify(seed),1);
 sql.exec('CREATE TABLE ebay_catalogue(id INTEGER PRIMARY KEY, data TEXT, updated INTEGER)');
 sql.prepare('INSERT INTO ebay_catalogue VALUES(1,?,1)').run(JSON.stringify([seed.source]));
 sql.prepare('INSERT INTO ebay_drafts VALUES(?,?,1,1)').run(seed.sku,JSON.stringify({...core.initialEbayDraft(seed),categoryEdited:false}));
 let failSave=false;
 const DB={prepare(query){let args=[];const statement={bind(...a){args=a;return statement;},async all(){return {results:sql.prepare(query).all(...args)};},async first(){return sql.prepare(query).get(...args)||null;},async run(){if(failSave&&/^(?:UPDATE|INSERT INTO) ebay_drafts/.test(query))throw Error('Simulated save outage');const result=sql.prepare(query).run(...args);return {meta:{changes:Number(result.changes)}};}};return statement;}};
 const env={ADMIN_TOKEN:'test',DB,OPENAI_API_KEY:'test-not-real',OPENAI_MODEL:'fixture-model',PHOTOS:{head:async()=>true},ASSETS:{fetch:async request=>new URL(request.url).pathname.endsWith('.json')?Response.json(csvTemplate):new Response(html)}};
 const call=(path,data,method,headers={Authorization:'Bearer test'})=>worker.fetch(new Request(origin+'/api/'+path,{method:method||(data?'POST':'GET'),headers:{...headers,...(data?{'Content-Type':'application/json'}:{})},...(data?{body:JSON.stringify(data)}:{})}),env);
 return {sql,env,call,failSave(value){failSave=value;},depop:()=>sql.prepare('SELECT data FROM items').get().data,async draft(){return(await(await call('ebay/items')).json())[0].draft;},async save(d){return call('ebay/items/AJ9001',payload(d),'PUT');},close(){sql.close();}};
}
test('Draft CSV preserves all 11 fields, multiline text, gallery order and HTML escaping',()=>{
 const d={...core.initialEbayDraft(item()),title:'Vintage "Red", Crewneck',about:'Soft & red.\n<tag> is literal.',conditionNotes:'Small mark.',categoryId:'155183',conditionId:'3000',flags:['PRIVATE FLAG'],evidence:[{fact:'PRIVATE FACT',support:'source'}]};
 const text=core.buildEbayCSV([d],csvTemplate,origin),rows=parseCSV(text.replace(/^\uFEFF/,''));assert.deepEqual(rows.slice(0,5),csvTemplate);assert.equal(rows.length,6);assert.ok(rows.every(r=>r.length===11));assert.equal(rows[5][0],'Draft');assert.equal(rows[5][3],d.title);assert.equal(rows[5][5],'40.00');assert.equal(rows[5][7],d.photos.map(p=>p.url).join('|'));assert.match(rows[5][9],/Soft &amp; red\.<br>&lt;tag&gt;/);assert.doesNotMatch(text,/PRIVATE FLAG|PRIVATE FACT/);assert.equal(rows[5][10],'FixedPrice');assert.deepEqual(parseCSV(rows.map(r=>r.map(v=>'"'+v.replace(/"/g,'""')+'"').join(',')).join('\r\n')),rows);
});
test('Missing details still produce a draft row; unknown prices and unsafe photo URLs stay blank',()=>{
 const d=core.initialEbayDraft({...item(),source:{RRP:'100'}});d.photos=[{url:'https://evil.example/image.jpg'}];assert.equal(d.price,'');d.price='oops';
 const rows=parseCSV(core.buildEbayCSV([d],csvTemplate,origin).slice(1));assert.equal(rows.length,6);assert.equal(rows[5][5],'');assert.equal(rows[5][7],'');assert.equal(rows[5][8],'');assert.ok(core.ebayWarnings(d,{source:{}},origin).some(x=>x.includes('Category')));
 assert.equal(core.validPhotoURL({url:photo(1).url+'?x=1'},d.sku,origin),false);assert.equal(core.validPhotoURL(photo(1),'AJ9002',origin),false);
});
test('Internal source commentary is flagged until edited without blocking draft CSV export',()=>{
 const source=item(),d={...core.initialEbayDraft(source),about:'Seller notes it is insanely soft. Streetwear is the listed brand bucket.',evidence:[{fact:'Internal classification',support:'Seller notes'}],flags:[]};
 assert.ok(core.ebayWarnings(d,source,origin).some(x=>x.includes('internal source commentary')));
 assert.equal(parseCSV(core.buildEbayCSV([d],csvTemplate,origin).slice(1)).length,6);
 d.about='An incredibly soft red crewneck with a bold graphic.';
 assert.ok(!core.ebayWarnings(d,source,origin).some(x=>x.includes('internal source commentary')));
});
test('eBay auth, draft save, stale revision and export history operate independently of Depop',async()=>{
 const f=fixture();try{const before=f.depop();assert.equal((await f.call('ebay/items',undefined,undefined,{})).status,401);assert.equal((await f.call('ebay/export',{skus:['AJ9001']},'POST',{Authorization:'Bearer test',Origin:'https://evil.example'})).status,403);
 const d=await f.draft();d.title='Reviewed title';d.about='Edited body';d.approved=true;d.photos.reverse();const saved=await(await f.save(d)).json();assert.equal(saved.revision,2);assert.equal(saved.approved,true);assert.equal((await f.save(d)).status,409);assert.equal(f.depop(),before);
 const result=await(await f.call('ebay/export',{skus:['AJ9001']})).json();assert.equal(result.count,1);assert.equal(result.historySaved,true);assert.equal(parseCSV(result.csv.slice(1))[5][7],d.photos.map(p=>p.url).join('|'));assert.ok(result.warnings.AJ9001.length);assert.equal((await f.draft()).approved,true);assert.equal(f.depop(),before);
 const history=await(await f.call('ebay/exports')).json();assert.equal(history[0].id,result.id);assert.equal(await(await f.call('ebay/exports/'+result.id)).text(),result.csv.replace(/^\uFEFF/,''));
 const bad=await f.draft();bad.photoOrder=['https://evil.example/image.jpg'];assert.equal((await f.call('ebay/items/AJ9001',bad,'PUT')).status,400);
 }finally{f.close();}
});
test('Sold inventory blocks generation and excludes CSV rows without marking either platform published',async()=>{
 const f=fixture();try{const row=item();row.source['In Stock']='No';f.sql.prepare('UPDATE ebay_catalogue SET data=?').run(JSON.stringify([row.source]));assert.equal((await(await f.call('ebay/items')).json())[0].sold,true);assert.equal((await f.call('ebay/analyze',{sku:'AJ9001',revision:1})).status,409);assert.equal((await f.call('ebay/export',{skus:['AJ9001']})).status,400);}finally{f.close();}
});
const output={title:'Vintage Red Graphic Crewneck Sweatshirt Size 36',about:'Red graphic crewneck in the supplied size 36.',conditionNotes:'Pre-owned.',categoryId:'155183',specifics:[{name:'Size',value:'36'}],flags:[],evidence:[{fact:'Size 36',support:'Inventory Size/Shape'}]};
const modelResult=()=>Response.json({status:'completed',output:[{content:[{type:'output_text',text:JSON.stringify(output)}]}],usage:{input_tokens:120,output_tokens:80}});
test('Generation uses eBay instructions and photo evidence, caches paid calls, and retains saved draft after failure',async()=>{
 const f=fixture(),original=globalThis.fetch;let calls=0,fail=false;
 globalThis.fetch=async(url,options)=>{calls++;assert.equal(url,'https://api.openai.com/v1/responses');const request=JSON.parse(options.body);assert.equal(request.text.format.name,'ebay_listing');assert.equal(request.input[0].content.filter(p=>p.type==='input_image').length,2);assert.match(request.instructions,/at most 80/);return fail?Response.json({status:'incomplete'}):modelResult();};
 try{const before=f.depop();const first=await f.call('ebay/analyze',{sku:'AJ9001',revision:1});assert.equal(first.status,200);let d=await first.json();assert.equal(d.title,output.title);assert.equal(d.price,'40.00');assert.equal(d.conditionId,'3000');assert.equal(d.specifics[0].value,'36');assert.equal(calls,1);
 await f.call('ebay/analyze',{sku:'AJ9001',revision:d.revision});assert.equal(calls,1);fail=true;assert.equal((await f.call('ebay/analyze',{sku:'AJ9001',revision:d.revision,replace:true})).status,502);assert.deepEqual(await f.draft(),d);assert.equal(f.depop(),before);assert.equal(f.sql.prepare('SELECT count(*) AS n FROM ebay_analysis_locks').get().n,0);
 }finally{globalThis.fetch=original;f.close();}
});
test('A department review flag suppresses a contradictory model category but preserves owner choice',async()=>{
 const f=fixture(),original=globalThis.fetch;
 globalThis.fetch=async()=>Response.json({status:'completed',output:[{content:[{type:'output_text',text:JSON.stringify({...output,flags:['Confirm department and eBay category.']})}]}]});
 try{let d=await(await f.call('ebay/analyze',{sku:'AJ9001',revision:1})).json();assert.equal(d.categoryId,'');assert.ok(d.flags.includes('Confirm department and eBay category.'));assert.equal(parseCSV(core.buildEbayCSV([d],csvTemplate,origin).slice(1)).length,6);
 d.categoryId='155183';d=await(await f.save(d)).json();const regenerated=await(await f.call('ebay/analyze',{sku:'AJ9001',revision:d.revision,replace:true})).json();assert.equal(regenerated.categoryId,'155183');
 }finally{globalThis.fetch=original;f.close();}
});
test('Concurrent generation is locked and an edit during generation cannot be overwritten',async()=>{
 const f=fixture(),original=globalThis.fetch;let started,release;const ready=new Promise(r=>started=r);globalThis.fetch=async()=>{started();await new Promise(r=>release=r);return modelResult();};
 try{const first=f.call('ebay/analyze',{sku:'AJ9001',revision:1});await ready;assert.equal((await f.call('ebay/analyze',{sku:'AJ9001',revision:1})).status,409);const d=await f.draft();d.title='Owner edit';assert.equal((await f.save(d)).status,200);release();assert.equal((await first).status,409);assert.equal((await f.draft()).title,'Owner edit');}finally{globalThis.fetch=original;f.close();}
});
async function page(f,storage){
 const dom=new JSDOM(html.replace(/<script[^>]*>.*?<\/script>/gs,''),{url:origin+'/ebay.html',runScripts:'outside-only'}),w=dom.window;let cookie='aj_session='+await session('test'),download;
 Object.assign(w,{structuredClone,Blob,core,template,fetch:async(path,options={})=>{const r=await worker.fetch(new Request(new URL(path,w.location.href),{...options,headers:{...options.headers,Cookie:cookie}}),f.env);if(r.headers.has('Set-Cookie'))cookie=r.headers.get('Set-Cookie').split(';')[0];return r;}});
 w.HTMLDialogElement.prototype.showModal=function(){this.open=true;};w.HTMLDialogElement.prototype.close=function(){this.open=false;};w.URL.createObjectURL=blob=>{download=blob;return 'blob:download';};w.URL.revokeObjectURL=()=>{};w.HTMLAnchorElement.prototype.click=function(){};
 if(storage)w.localStorage.setItem('atlantajake-ebay-review',storage);
 const source=app.replace(/^import .*?;\n/gm,'').replace("const $=",'const {EBAY_CATEGORIES,EBAY_CONDITIONS,ebayWarnings,categoryPlan,genericCondition,gradeId,sourceSnapshot}=window.core;const {renderEbayHTML,escapeHTML:esc}=window.template;const $=');
 await w.eval('(async()=>{'+source+'})()');return {dom,w,$:id=>w.document.getElementById(id),get download(){return download;},async expire(){cookie='aj_session='+await session('test',Date.now()-5*60*60*1000);}};
}
const settle=async()=>{for(let i=0;i<10;i++)await new Promise(r=>setImmediate(r));};
function edit(p,id,value){p.$(id).value=value;p.$(id).dispatchEvent(new p.w.Event('input',{bubbles:true}));}
test('Full eBay DOM flow preserves edits on failed save, signs in again, approves, reorders and exports',async()=>{
 const f=fixture();let p;try{const before=f.depop();p=await page(f);edit(p,'from','AJ9001');edit(p,'to','AJ9001');p.$('selectRange').click();await p.w.document.querySelector('[data-open]').onclick();edit(p,'ebayTitle','Vintage "Red", Crewneck');edit(p,'about','Soft red crewneck.');edit(p,'conditionNotes','Cut collar.');edit(p,'price','42.50');
 assert.match(p.$('preview').srcdoc,/Soft red crewneck/);assert.equal(p.$('preview').getAttribute('sandbox'),'');
 f.failSave(true);await p.$('save').onclick();assert.equal(p.$('price').value,'42.50');assert.match(p.$('notice').textContent,/failed/);f.failSave(false);
 await p.expire();const saving=p.$('approve').onclick();await settle();assert.equal(p.$('sessionDialog').open,true);p.$('sessionPassword').value='test';await p.$('sessionForm').onsubmit(new p.w.Event('submit'));await saving;
 assert.equal((await f.draft()).approved,true);assert.equal((await f.draft()).price,'42.50');
 await p.w.document.querySelector('[data-move="1"][data-direction="-1"]').onclick();assert.equal((await f.draft()).approved,false);assert.equal((await f.draft()).photos[0].url,photo(2).url);
 await p.$('export').onclick();assert.ok(p.download);const rows=parseCSV((await p.download.text()).replace(/^\uFEFF/,''));assert.equal(rows[5][0],'Draft');assert.equal(rows[5][3],'Vintage "Red", Crewneck');assert.equal(rows[5][5],'42.50');assert.equal(rows[5][2],'155183');assert.match(p.$('downloads').textContent,/adult default/);assert.equal(f.depop(),before);
 const storage=p.w.localStorage.getItem('atlantajake-ebay-review');p.dom.window.close();p=await page(f,storage);assert.equal(p.$('ebayTitle').value,'Vintage "Red", Crewneck');assert.equal(p.w.document.querySelectorAll('#items input:checked').length,1);
 }finally{p?.dom.window.close();f.close();}
});

test('Owner-approved grade mapping uses numeric eBay conditions without leaking grades into copy',()=>{
 for(const [grade,id]of Object.entries({N:'1000',A:'2990',AB:'3000',B:'3010'})){const d=core.initialEbayDraft({...item(),source:{Condition:grade}});assert.equal(d.conditionId,id);assert.equal(d.conditionNotes,'');}
 assert.equal(core.initialEbayDraft({...item(),source:{Condition:'Unknown'}}).conditionId,'');
});

test('Free shipping is advertised by default; stock values and source changes remain reviewable',()=>{
 const d=core.initialEbayDraft(item());assert.equal(d.freeShipping,true);assert.match(template.renderEbayHTML(d),/Free<br>shipping/);
 for(const value of ['N','No','False','0','sold out','out-of-stock',false,0])assert.equal(core.sold({source:{'In Stock':value}}),true);
 assert.equal(core.sold({source:{'In Stock':'Yes'}}),false);
 assert.ok(core.ebayWarnings(d,{source:{...item().source,'YOUR PRICE':'50'}},origin).some(s=>s.includes('Inventory changed')));
 d.title='X'.repeat(81);assert.ok(core.ebayWarnings(d,item(),origin).some(s=>s.includes('81 characters')));
});
test('Export history failure does not prevent the CSV download',async()=>{
 const f=fixture();try{f.sql.exec('DROP TABLE ebay_exports');const response=await f.call('ebay/export',{skus:['AJ9001']});assert.equal(response.status,200);const result=await response.json();assert.equal(result.historySaved,false);assert.match(result.csv,/AJ9001/);}finally{f.close();}
});
test('eBay page CSP permits a sandboxed styled preview without changing Depop CSP',async()=>{
 const f=fixture();try{const headers={Authorization:'Bearer test'};const r=await worker.fetch(new Request(origin+'/ebay.html',{headers}),f.env);assert.match(r.headers.get('Content-Security-Policy'),/style-src 'self' 'unsafe-inline'/);assert.match(r.headers.get('Content-Security-Policy'),/script-src 'self'/);const depop=await worker.fetch(new Request(origin+'/',{headers}),f.env);assert.doesNotMatch(depop.headers.get('Content-Security-Policy'),/unsafe-inline/);}finally{f.close();}
});
test('eBay Drive import preserves Depop and selected gallery order; excess images give an actionable error',async()=>{
 const f=fixture(),original=globalThis.fetch,root='ebayroot0123456789',folder='ebayfolder0123456789',ids=['ebayphoto0123456789','ebayphoto1123456789'];
 const pair=await generateKeyPair('RS256',{extractable:true});Object.assign(f.env,{GOOGLE_SERVICE_ACCOUNT_JSON:JSON.stringify({client_email:'ebay-fixture@example.com',private_key:await exportPKCS8(pair.privateKey)}),DRIVE_ROOT_FOLDER_ID:root,PHOTO_LINK_SECRET:'fixture-only'});let excess=false;
 globalThis.fetch=async(url)=>{url=new URL(url);if(url.hostname==='oauth2.googleapis.com')return Response.json({access_token:'fixture-only',expires_in:3600});if(url.pathname.endsWith('/'+folder))return Response.json({id:folder,name:'AJ9001',mimeType:'application/vnd.google-apps.folder',parents:[root]});if(url.pathname.endsWith('/files'))return Response.json({files:(excess?Array.from({length:9},(_,i)=>'extraphoto123456789'+i):ids).map((id,i)=>({id,name:'IMG_'+i+'.jpg',mimeType:'image/jpeg',md5Checksum:String(i)}))});throw Error('Unexpected fixture route');};
 try{const before=f.depop();let r=await f.call('ebay/photos',{sku:'AJ9001',folderId:folder,revision:1});assert.equal(r.status,200);let d=await r.json();assert.equal(d.photos[0].fileId,ids[0]);assert.equal(f.depop(),before);d.photos.reverse();d=await(await f.save(d)).json();r=await f.call('ebay/photos',{sku:'AJ9001',folderId:folder,revision:d.revision});const reloaded=await r.json();assert.equal(reloaded.photos[0].fileId,ids[1]);assert.equal(reloaded.revision,d.revision);excess=true;r=await f.call('ebay/photos',{sku:'AJ9001',folderId:folder,revision:d.revision});assert.equal(r.status,400);assert.match((await r.json()).error,/found 9/);assert.equal((await f.draft()).photos[0].fileId,ids[1]);
 const args={sku:'AJ9001',folderId:folder,revision:d.revision};
 const gallery=await(await f.call('ebay/gallery',args)).json();assert.equal(gallery.length,9);
 assert.equal((await f.call('ebay/photos',{...args,fileIds:['foreign-file']})).status,400);
 assert.equal((await f.call('ebay/photos',{...args,fileIds:[gallery[0].fileId,gallery[0].fileId]})).status,400);
 const picked=await(await f.call('ebay/photos',{...args,fileIds:[gallery[4].fileId,gallery[8].fileId]})).json();
 assert.deepEqual(picked.photos.map(p=>p.fileId),[gallery[4].fileId,gallery[8].fileId]);
 const repeated=await(await f.call('ebay/photos',{...args,revision:picked.revision})).json();
 assert.deepEqual(repeated.photos,picked.photos);assert.equal(repeated.revision,picked.revision);
 assert.equal(f.depop(),before);}finally{globalThis.fetch=original;f.close();}
});

test('Cancelling sign-in stops the generation batch without opening another password prompt',async()=>{
 const f=fixture();let p;try{const second={...item(),sku:'AJ9002',source:{...item().source,SKU:'AJ9002'},photos:[]};f.sql.prepare('UPDATE ebay_catalogue SET data=?').run(JSON.stringify([item().source,second.source]));p=await page(f);edit(p,'from','AJ9001');edit(p,'to','AJ9002');p.$('selectRange').click();await p.expire();let prompts=0;p.w.HTMLDialogElement.prototype.showModal=function(){prompts++;this.open=true;};const generating=p.$('generate').onclick();await settle();assert.equal(prompts,1);p.$('sessionCancel').click();await generating;assert.equal(prompts,1);assert.equal(p.$('sessionDialog').open,false);assert.equal(p.$('main').inert,false);assert.equal(f.sql.prepare('SELECT count(*) AS n FROM ebay_drafts').get().n,1);}finally{p?.dom.window.close();f.close();}
});

const catalogueCSV='SKU,Item Name,Condition,Category,YOUR PRICE,In Stock\nAJ9001,Vintage crewneck,AB,Crewneck,40,YES\nAJ9002,Air Max sneakers,A,Footwear,,YES\nAJ9003,Trench coat,N,Jackets,45,SOLD!\nAJ9004,,,,,';
test('Catalogue refresh isolates Depop, validates the full file and preserves reviewed edits across stock changes',async()=>{
 const f=fixture(),refresh=csv=>f.call('ebay/refresh',{source:'csv',csv});
 try{
  const before=f.depop();
  assert.equal((await refresh(catalogueCSV)).status,200);
  const rows=await(await f.call('ebay/items')).json();
  assert.equal(rows.length,3);assert.equal(rows[1].draft.categoryId,'15709');assert.equal(rows[1].draft.price,'');assert.ok(rows[2].sold);
  assert.equal(rows[0].draft.photos.length,2);
  const draft=rows[0].draft;draft.price='51';draft.title='Seller edit';draft.approved=true;
  assert.equal((await f.save(draft)).status,200);
  assert.equal((await refresh(catalogueCSV+'\nAJ9001,Duplicate,A,Jackets,,YES')).status,400);
  assert.equal((await refresh('SKU,Item Name\nAJ9,Foo')).status,400);
  assert.equal((await f.draft()).approved,true);
  await refresh(catalogueCSV.replace('40,YES','50,YES'));
  const changed=await f.draft();assert.equal(changed.price,'51');assert.equal(changed.approved,false);assert.equal(changed.title,'Seller edit');
  await refresh(catalogueCSV.replace('40,YES','40,SOLD!'));
  const result=await(await f.call('ebay/export',{skus:['AJ9001','AJ9002','AJ9003']})).json();
  assert.equal(result.count,1);assert.equal(parseCSV(result.csv.slice(1))[5][1],'AJ9002');assert.equal(f.depop(),before);
 }finally{f.close();}
});
test('Direct Google refresh requests only the named tab and does not lose inventory on errors',async()=>{
 const f=fixture(),original=globalThis.fetch,pair=await generateKeyPair('RS256',{extractable:true});
 Object.assign(f.env,{EBAY_SHEET_ID:'fixture-sheet',GOOGLE_SERVICE_ACCOUNT_JSON:JSON.stringify({client_email:'catalogue@example.com',private_key:await exportPKCS8(pair.privateKey)})});
 let status=200,seen='';
 globalThis.fetch=async(url,options)=>{
  const u=new URL(url);
  if(u.hostname==='oauth2.googleapis.com')return Response.json({access_token:'fixture',expires_in:3600});
  assert.equal(options.headers.Authorization,'Bearer fixture');
  if(u.hostname==='www.googleapis.com'){assert.equal(u.searchParams.get('mimeType'),'text/csv');return new Response(catalogueCSV);}
  seen=decodeURIComponent(u.pathname);return Response.json({values:parseCSV(catalogueCSV)},{status});
 };
 try{
  const refresh=()=>f.call('ebay/refresh',{source:'google'});
  assert.equal((await refresh()).status,200);assert.ok(seen.endsWith("/fixture-sheet/values/'Main Inventory'!A:N"));
  status=403;assert.equal((await refresh()).status,200);
  status=404;assert.equal((await refresh()).status,502);assert.equal((await(await f.call('ebay/items')).json()).length,3);
 }finally{globalThis.fetch=original;f.close();}
});
test('Category filters constrain range selections and cannot carry a hidden batch to another category',async()=>{
 const f=fixture();let p;
 try{
  await f.call('ebay/refresh',{source:'csv',csv:catalogueCSV});p=await page(f);
  p.$('inventoryCategory').value='Footwear';p.$('inventoryCategory').onchange();
  edit(p,'from','AJ9001');edit(p,'to','AJ9004');p.$('selectRange').click();
  assert.match(p.$('picked').textContent,/1 selected/);await p.$('export').onclick();
  const rows=parseCSV((await p.download.text()).replace(/^\uFEFF/,''));assert.equal(rows.length,6);assert.equal(rows[5][1],'AJ9002');
  p.$('inventoryCategory').value='Crewneck';p.$('inventoryCategory').onchange();assert.match(p.$('picked').textContent,/0 selected/);
 }finally{p?.dom.window.close();f.close();}
});

test('The eBay entry point returns to eBay after login and ignores external redirect targets',async()=>{
 const f=fixture();
 try{
  const open=path=>worker.fetch(new Request(origin+path),f.env);
  const signIn=path=>worker.fetch(new Request(origin+path,{method:'POST',body:'password=test'}),f.env);
  const entry=await open('/ebay');
  assert.equal(entry.headers.get('Location'),'/login?next=/ebay');
  const form=await (await open(entry.headers.get('Location'))).text();
  assert.match(form,/action="\/auth\/login\?next=\/ebay"/);
  const login=await signIn('/auth/login?next=/ebay');
  assert.equal(login.headers.get('Location'),'/ebay');
  assert.equal((await signIn('/auth/login?next=https://other.example')).headers.get('Location'),'/');
  assert.equal((await open('/hub')).headers.get('Location'),'/login?next=/hub');
  assert.equal((await signIn('/auth/login?next=/hub')).headers.get('Location'),'/hub');
  const hub=new JSDOM(await readFile(new URL('../public/hub.html',import.meta.url),'utf8'));
  assert.deepEqual([...hub.window.document.querySelectorAll('nav a')].map(a=>a.getAttribute('href')),['/','/ebay']);
  hub.window.close();
  assert.doesNotMatch(html,/Depop|href="\/"/i);
 }finally{f.close();}
});
test('eBay can start, import, review and export with no other marketplace tables',async()=>{
 const f=fixture();
 try{
  f.sql.exec('DROP TABLE items; DROP TABLE ebay_catalogue; DELETE FROM ebay_drafts;');
  assert.deepEqual(await(await f.call('ebay/items')).json(),[]);
  assert.equal((await f.call('ebay/export',{skus:['AJ9001']})).status,409);
  assert.equal((await f.call('ebay/refresh',{source:'csv',csv:catalogueCSV})).status,200);
  const first=await f.draft();
  assert.equal(first.revision,0);assert.deepEqual(first.photos,[]);
  first.title='Standalone test draft';assert.equal((await f.save(first)).status,200);
  const result=await(await f.call('ebay/export',{skus:['AJ9001','AJ9002','AJ9003']})).json();
  assert.equal(result.count,2);assert.equal(parseCSV(result.csv.slice(1))[5][3],first.title);
 }finally{f.close();}
});
