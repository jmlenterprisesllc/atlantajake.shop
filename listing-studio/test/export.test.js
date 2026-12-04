import test from 'node:test';import assert from 'node:assert/strict';import{readFile}from'node:fs/promises';import vm from'node:vm';
const app=await readFile(new URL('../public/app.js',import.meta.url),'utf8');const source=app.slice(app.indexOf("let exportURLs=[];"));
function setup(records,selectedSKUs,{failSave=false}={}){const elements={export:{after:()=>{}}};const links=[],revoked=[],items=new Map(records.map(i=>[i.sku,i]));let exported;
 const document={createElement:tag=>{const e={setAttribute:()=>{},replaceChildren(...children){this.children=children;},append(){},click(){this.clicked=true;}};if(tag==='div')elements.feedback=e;else links.push(e);return e;},createTextNode:text=>({text})};
 vm.runInNewContext(source,{reviewSaving:false,inventorySaving:false,busy:false,$:id=>elements[id],document,selected:new Set(selectedSKUs),items,tax:{},location:{origin:'https://studio.example'},excludedFromBatch:item=>['sold','skipped'].includes(item.status),exportErrors:item=>item.errors||[],exportCSV:(chosen,tax,origin,options)=>{assert.equal(origin,'https://studio.atlantajake.com');assert.equal(options.drafts,true);exported=chosen;return 'CSV';},URL:{createObjectURL:()=> 'blob:test-'+links.length,revokeObjectURL:url=>revoked.push(url)},Blob,Date,persist:async()=>{if(failSave)throw Error('offline');},render:()=>{},notice:()=>{}});
 return{elements,links,revoked,items,get exported(){return exported;}};}
test('Export retains an attached download link after automatic click',async()=>{const t=setup([{sku:'AJ1028',approved:true,status:'approved'}],['AJ1028']);await t.elements.export.onclick();assert.equal(t.links[0].clicked,true);assert.equal(t.elements.feedback.children[0],t.links[0]);assert.match(t.links[0].download,/\.csv$/);assert.equal(t.revoked.length,0);assert.equal(t.items.get('AJ1028').status,'exported');});
test('Previously exported approved listings can be downloaded again',async()=>{const t=setup([{sku:'AJ1028',approved:true,status:'exported'}],['AJ1028']);await t.elements.export.onclick();assert.equal(t.exported.length,1);await t.elements.export.onclick();assert.equal(t.links.length,2);assert.equal(t.revoked.length,1);});
test('Unapproved and incomplete items download together and stay editable',async()=>{
 const t=setup([{sku:'AJ1028',approved:false,status:'review'},{sku:'AJ1029',approved:true,status:'approved',errors:['Review size']}],['AJ1028','AJ1029']);
 await t.elements.export.onclick();
 assert.equal(t.links[0].clicked,true);
 assert.equal(t.exported.length,2);
 assert.equal(t.items.get('AJ1028').status,'review');
 assert.equal(t.items.get('AJ1029').status,'approved');
 assert.match(t.elements.feedback.children[1].text,/AJ1029: Review size/);
});
test('Export splits a large selection into files of 100 and leaves every link available',async()=>{
 const records=Array.from({length:101},(_,index)=>({sku:'AJ'+(1000+index),status:'review'}));
 const t=setup(records,records.map(item=>item.sku));
 await t.elements.export.onclick();
 assert.equal(t.links.length,2);
 assert.match(t.links[0].download,/_part_1\.csv$/);
 assert.match(t.links[1].download,/_part_2\.csv$/);
 assert.equal(t.links[0].clicked,true);
 assert.equal(t.exported.length,1);
});
test('Empty selection shows actionable feedback beside export',async()=>{
 const t=setup([],[]);
 await t.elements.export.onclick();
 assert.match(t.elements.feedback.textContent,/Select at least one item/);
 assert.equal(t.links.length,0);
});
test('Failed status persistence preserves the download link and prior state',async()=>{const t=setup([{sku:'AJ1028',approved:true,status:'approved'}],['AJ1028'],{failSave:true});await t.elements.export.onclick();assert.equal(t.elements.feedback.children[0],t.links[0]);assert.equal(t.items.get('AJ1028').status,'approved');});
