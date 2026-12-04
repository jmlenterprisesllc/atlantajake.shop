import {EBAY_CATEGORIES,EBAY_CONDITIONS,ebayWarnings} from './ebay-core.js';
import {renderEbayHTML,escapeHTML as esc} from './ebay-template.js';
const $=id=>document.getElementById(id),records=new Map(),selected=new Set();
let active='',dirty=false,busy=false,sessionRecovery=null,downloadURLs=[];
const notice=message=>$('notice').textContent=message;
function signIn(){
 if(sessionRecovery)return sessionRecovery;
 sessionRecovery=new Promise((resolve,reject)=>{
  const dialog=$('sessionDialog'),password=$('sessionPassword');let submitting=false;
  const finish=error=>{password.value='';dialog.close();error?reject(error):resolve();};
  const cancel=()=>{if(!submitting)finish(Object.assign(Error('Sign in to save. Your edits are still on this page.'),{code:'AUTH_CANCELLED'}));};
  $('sessionMessage').textContent='Your sign-in expired. Your edits are still on this page.';password.value='';
  $('sessionCancel').onclick=cancel;dialog.oncancel=e=>{e.preventDefault();cancel();};
  $('sessionForm').onsubmit=async e=>{e.preventDefault();if(submitting)return;submitting=true;$('sessionSubmit').disabled=true;$('sessionCancel').disabled=true;
   try{const r=await fetch('/auth/login',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/x-www-form-urlencoded',Accept:'application/json'},body:new URLSearchParams({password:password.value}).toString()}),data=await r.json();if(!r.ok||!data.signedIn)throw Error(data.error||'Sign-in failed.');finish();}
   catch(error){$('sessionMessage').textContent=error.message;password.value='';}
   finally{submitting=false;$('sessionSubmit').disabled=false;$('sessionCancel').disabled=false;}
  };dialog.showModal();password.focus();
 }).finally(()=>{sessionRecovery=null;});return sessionRecovery;
}
async function api(path,body,method){
 const options={credentials:'same-origin',...(body?{method:method||'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{})};
 let r=await fetch('/api/'+path,options);if(r.status===401){await signIn();r=await fetch('/api/'+path,options);}
 const data=await r.json();if(!r.ok)throw Object.assign(Error(data.error||'Request failed.'),{code:r.status===401?'AUTH_CANCELLED':'REQUEST_FAILED'});return data;
}
async function run(fn){if(busy)return;busy=true;$('main').inert=true;try{await fn();}catch(e){notice(e.message);}finally{busy=false;$('main').inert=false;}}
function remember(){try{localStorage.setItem('atlantajake-ebay-review',JSON.stringify({active,selected:[...selected],search:$('search').value,from:$('from').value,to:$('to').value}));}catch{}}
function visible(){const q=$('search').value.toLowerCase();return [...records.values()].filter(r=>(r.sku+' '+r.source['Item Name']).toLowerCase().includes(q)).sort((a,b)=>Number(a.sku.slice(2))-Number(b.sku.slice(2)));}
function render(){
 $('count').textContent=records.size;$('items').innerHTML=visible().map(r=>`<tr data-sku="${r.sku}" class="${active===r.sku?'active':''}"><td><input type="checkbox" aria-label="Select ${r.sku}" ${r.sold?'disabled':''} ${selected.has(r.sku)?'checked':''}></td><td><button class="text" data-open="${r.sku}">${r.sku}</button><small>${esc(r.draft.title||r.source['Item Name'])}</small></td><td>${r.draft.photos.length}/8</td><td>${r.draft.price?'$'+esc(r.draft.price):'Missing'}</td><td>${r.sold?'Sold':r.draft.approved?'Approved':r.draft.generatedAt?'Review':'Draft'}</td></tr>`).join('');
 for(const tr of $('items').querySelectorAll('tr')){tr.querySelector('input').onchange=e=>{e.target.checked?selected.add(tr.dataset.sku):selected.delete(tr.dataset.sku);remember();};tr.querySelector('button').onclick=()=>run(async()=>{await saveDirty();active=tr.dataset.sku;render();review();remember();});}
 remember();
}
function readDraft(){
 const r=records.get(active),d=structuredClone(r.draft);if(!$('ebayTitle'))return d;
 for(const [key,id] of Object.entries({title:'ebayTitle',about:'about',conditionNotes:'conditionNotes',categoryId:'category',conditionId:'condition',price:'price',quantity:'quantity'}))d[key]=$(id).value;
 d.freeShipping=$('freeShipping').checked;
 d.specifics=[...$('specifics').querySelectorAll('.specific-pair')].map(row=>({name:row.querySelector('[data-name]').value.trim(),value:row.querySelector('[data-value]').value.trim()})).filter(p=>p.name||p.value);
 return d;
}
function refreshPreview(){const r=records.get(active),d=readDraft();$('titleCount').textContent=d.title.length+'/80 characters';$('preview').srcdoc=renderEbayHTML(d);$('warnings').innerHTML=ebayWarnings(d,{source:r.source},location.origin).map(s=>'<li>'+esc(s)+'</li>').join('');}
function payload(d,approved){return {...d,approved,photoOrder:d.photos.map(p=>p.url)};}
async function saveCurrent(approved=false){const r=records.get(active);if(!r||r.sold)return;const d=readDraft();r.draft=await api('ebay/items/'+r.sku,payload(d,approved),'PUT');dirty=false;render();review();notice(r.sku+(approved?' approved.':' draft saved.'));}
async function saveDirty(){if(dirty)await saveCurrent(false);}
function nextSKU(direction=1){const list=visible().filter(r=>!r.sold&&(!selected.size||selected.has(r.sku)));const i=list.findIndex(r=>r.sku===active);return list[i+direction]?.sku;}
function specificRows(values){return values.map((p,i)=>`<div class="specific-pair specifics"><input data-name aria-label="Specific ${i+1} name" value="${esc(p.name)}"><input data-value aria-label="Specific ${i+1} value" value="${esc(p.value)}"></div>`).join('');}
function review(){
 const r=records.get(active);if(!r)return;const d=r.draft;
 const options=(list,value)=>'<option value="">Choose in review</option>'+list.map(([id,name])=>`<option value="${id}" ${id===value?'selected':''}>${esc(name)} (${id})</option>`).join('');
 $('review').innerHTML=`<p class="eyebrow">${r.sku} · EBAY REVIEW</p><h2>${esc(r.source['Item Name'])}</h2><div class="reviewActions"><button id="previous" class="secondary">Previous</button><button id="next" class="secondary">Next</button></div><details><summary>Seller inventory facts</summary><div class="review-source">${esc(Object.entries(r.source).filter(([,v])=>v).map(([k,v])=>k+': '+v).join('\n'))}</div></details>${r.sold?'<p>This item is sold or out of stock and cannot be exported.</p>':''}<div class="photos">${d.photos.map((p,i)=>`<div class="photo"><img src="${esc(p.url)}" alt="${r.sku} photo ${i+1}" loading="lazy"><div class="photo-actions"><button data-move="${i}" data-direction="-1" ${i===0||r.sold?'disabled':''}>${i===0?'Cover':'Earlier'}</button><button data-move="${i}" data-direction="1" ${i===d.photos.length-1||r.sold?'disabled':''}>Later</button></div></div>`).join('')}</div>
 <label>eBay title<input id="ebayTitle" value="${esc(d.title)}"></label><p id="titleCount" class="title-count"></p><div class="fields"><label>Category suggestion<select id="categoryChoice">${options(EBAY_CATEGORIES,d.categoryId)}</select></label><label>Category ID (editable)<input id="category" value="${esc(d.categoryId)}" inputmode="numeric"></label><label>Condition<select id="condition">${options(EBAY_CONDITIONS,d.conditionId)}</select></label><label>eBay price<input id="price" value="${esc(d.price)}" inputmode="decimal"></label><label>Quantity<input id="quantity" value="${esc(d.quantity)}" inputmode="numeric"></label></div>
 <label>About This Piece<textarea id="about">${esc(d.about)}</textarea></label><label>Condition Notes<textarea id="conditionNotes" class="condition-copy">${esc(d.conditionNotes)}</textarea></label><label class="shipping-choice"><input id="freeShipping" type="checkbox" ${d.freeShipping?'checked':''}>Show free shipping in the description</label><p>Match this wording to the shipping policy you select in Seller Hub.</p>
 <details><summary>Suggested item specifics</summary><p>Review these against the category in Seller Hub. They are saved here but are not columns in this draft CSV.</p><div id="specifics">${specificRows(d.specifics)}</div><button id="addSpecific" class="secondary">Add specific</button></details>
 <details><summary>Facts used in this draft</summary><ul>${d.evidence.map(p=>'<li>'+esc(p.fact)+': '+esc(p.support)+'</li>').join('')}</ul></details><ul id="warnings" class="review-warnings"></ul>
 <div class="reviewActions"><button id="approve" ${r.sold?'disabled':''}>Approve and next</button><button id="save" class="secondary" ${r.sold?'disabled':''}>Save draft</button><button id="replace" class="secondary" ${r.sold?'disabled':''}>${d.generatedAt?'Generate replacement':'Generate this item'} (API credits)</button></div>
 <h3>Listing preview</h3><button id="previewWidth" class="secondary">Toggle mobile preview</button><iframe id="preview" class="preview-frame" title="eBay description preview" sandbox="" referrerpolicy="no-referrer"></iframe>`;
 for(const input of $('review').querySelectorAll('input,textarea,select'))input.oninput=()=>{dirty=true;refreshPreview();};
 $('categoryChoice').onchange=()=>{$('category').value=$('categoryChoice').value;dirty=true;refreshPreview();};
 $('addSpecific').onclick=()=>{const d=readDraft();d.specifics.push({name:'',value:''});$('specifics').innerHTML=specificRows(d.specifics);for(const el of $('specifics').querySelectorAll('input'))el.oninput=()=>{dirty=true;};dirty=true;};
 $('save').onclick=()=>run(()=>saveCurrent(false));
 $('approve').onclick=()=>run(async()=>{await saveCurrent(true);const next=nextSKU();if(next){active=next;render();review();}remember();});
 for(const [id,direction] of [['previous',-1],['next',1]])$(id).onclick=()=>run(async()=>{await saveDirty();const next=nextSKU(direction);if(next){active=next;render();review();}else notice('No more items in this selection.');});
 $('replace').onclick=()=>run(async()=>{await saveDirty();notice('Generating '+r.sku+' using API credits…');r.draft=await api('ebay/analyze',{sku:r.sku,revision:r.draft.revision,replace:!!r.draft.generatedAt});render();review();notice(r.sku+' generated. Review the facts, condition and price.');});
 for(const button of $('review').querySelectorAll('[data-move]'))button.onclick=()=>run(async()=>{const draft=readDraft(),i=Number(button.dataset.move),j=i+Number(button.dataset.direction);[draft.photos[i],draft.photos[j]]=[draft.photos[j],draft.photos[i]];r.draft=await api('ebay/items/'+r.sku,payload(draft,false),'PUT');dirty=false;render();review();notice('Photo order saved. Approval cleared for review.');});
 $('previewWidth').onclick=()=>$('preview').classList.toggle('mobile');refreshPreview();
}
async function history(){try{$('history').innerHTML=(await api('ebay/exports')).map(h=>`<li><a href="/api/ebay/exports/${h.id}">${esc(new Date(h.created).toLocaleString())} · ${h.skus.length} items</a></li>`).join('')||'<li>No exports yet.</li>';}catch{$('history').textContent='Export history could not load.';}}
async function load(){const values=await api('ebay/items');records.clear();for(const r of values)records.set(r.sku,r);for(const sku of selected)if(!records.has(sku)||records.get(sku).sold)selected.delete(sku);$('connection').textContent='Connected';render();if(records.has(active))review();await history();notice('Loaded '+records.size+' items. Select a SKU range to begin.');}
$('reload').onclick=()=>run(async()=>{await saveDirty();await load();});
$('search').oninput=render;
$('selectAll').onchange=e=>{for(const r of visible())if(!r.sold)e.target.checked?selected.add(r.sku):selected.delete(r.sku);render();};
$('selectRange').onclick=()=>{if(busy)return;const from=Number($('from').value.replace(/\D/g,'')),to=Number($('to').value.replace(/\D/g,''));if(!from||to<from||to-from>5000)return notice('Enter a valid SKU range of up to 5,001 numbers.');selected.clear();for(const r of records.values()){const n=Number(r.sku.slice(2));if(!r.sold&&n>=from&&n<=to)selected.add(r.sku);}render();notice(selected.size+' available items selected.');};
$('drive').onclick=()=>run(async()=>{await saveDirty();if(!selected.size)throw Error('Select an inventory range first.');const folders=await api('drive/folders'),problems=[];let count=0;for(const sku of selected){const r=records.get(sku);if(r.sold)continue;try{const matches=folders.filter(f=>f.sku===sku);if(matches.length!==1)throw Error(matches.length?'Duplicate SKU folders in Drive.':'SKU folder missing in Drive.');notice('Loading '+sku+' photos…');r.draft=await api('ebay/photos',{sku,folderId:matches[0].folderId,revision:r.draft.revision});count++;}catch(e){problems.push(sku+': '+e.message);if(e.code==='AUTH_CANCELLED')break;}}render();if(active)review();notice('Loaded photos for '+count+' items.'+(problems.length?'\n'+problems.join('\n'):''));});
$('generate').onclick=()=>run(async()=>{await saveDirty();if(!selected.size)throw Error('Select items to generate.');let count=0,cached=0;const problems=[];for(const sku of selected){const r=records.get(sku);if(r.sold)continue;if(r.draft.generatedAt||r.draft.approved){cached++;continue;}try{notice('Generating '+sku+' using API credits…');r.draft=await api('ebay/analyze',{sku,revision:r.draft.revision});count++;}catch(e){problems.push(sku+': '+e.message);if(e.code==='AUTH_CANCELLED')break;}}render();if(active)review();notice(`${count} generated; ${cached} saved drafts kept.`+(problems.length?'\n'+problems.join('\n'):''));});
$('export').onclick=()=>run(async()=>{
 await saveDirty();if(!selected.size)throw Error('Select items to export.');
 for(const url of downloadURLs)URL.revokeObjectURL(url);downloadURLs=[];$('downloads').replaceChildren();
 const skus=[...selected],issues=[];let total=0;
 for(let i=0;i<skus.length;i+=100){const data=await api('ebay/export',{skus:skus.slice(i,i+100)}),url=URL.createObjectURL(new Blob([data.csv],{type:'text/csv;charset=utf-8'}));downloadURLs.push(url);const a=document.createElement('a');a.href=url;a.download='AtlantaJake_eBay_Drafts_'+new Date().toISOString().slice(0,10)+'_part_'+(i/100+1)+'.csv';a.textContent='Download '+a.download+' ('+data.count+' items)';$('downloads').append(a);if(i===0)a.click();total+=data.count;for(const [sku,warnings]of Object.entries(data.warnings))if(warnings.length)issues.push(sku+': '+warnings.join(' '));if(!data.historySaved)issues.push('Export history could not be saved. Keep the downloaded CSV.');}
 const details=document.createElement('details'),summary=document.createElement('summary'),copy=document.createElement('p');summary.textContent='Review notes for this export';copy.textContent=issues.join('\n')||'No field warnings.';details.append(summary,copy);$('downloads').append(details);notice(total+' drafts exported. Review the upload report and imported photos in Seller Hub before publishing.');await history();
});
window.addEventListener('beforeunload',e=>{if(dirty){e.preventDefault();e.returnValue='';}});
try{const state=JSON.parse(localStorage.getItem('atlantajake-ebay-review')||'null');if(state){active=state.active||'';for(const sku of state.selected||[])selected.add(sku);for(const k of ['search','from','to'])$(k).value=state[k]||'';}}catch{}
await run(load);
