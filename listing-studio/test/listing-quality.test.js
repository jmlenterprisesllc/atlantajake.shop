import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {resolveBrand,listingSchema,LISTING_STANDARD} from '../src/listing-quality.js';
import {exportAttributes,listingRow,validate,importItem,description,exportErrors,reviewSuggestions,dropdownChoices,inventoryEra,exportCSV,SWEATSHIRT_CATEGORY,sellerFactErrors,reviewDraft,completeGeneratedTitle,previewSellerTitle,sellerTitleFacts} from '../public/core.js';
import worker from '../src/worker.js';
const tax=JSON.parse(await readFile(new URL('../public/taxonomy.json',import.meta.url)));
test('A maker outside the prompt shortlist resolves against the complete template',()=>{
 const name=tax.brands.find(b=>b.startsWith('Russell Athletic ('));
 assert.ok(name);assert.equal(resolveBrand('Russell Athletic',tax.brands).brand,name);
 assert.equal(resolveBrand('Russell Athletic',tax.brands).warning,'');
});
test('Unmatched or ambiguous makers use Other with an explicit review warning',()=>{
 assert.equal(resolveBrand('Unlisted Actual Maker',tax.brands).brand,'Other (unbranded)');
 assert.match(resolveBrand('Unlisted Actual Maker',tax.brands).warning,/Unlisted Actual Maker/);
 assert.match(resolveBrand('a b',['A B (one)','AB (two)','Other (unbranded)']).warning,/unambiguously/);
});
test('Structured generation requires inspectable evidence and search phrases and constrains dropdowns',()=>{
 const s=listingSchema(tax);assert.ok(s.required.includes('evidence'));assert.ok(s.required.includes('searchPhrases'));
 assert.deepEqual(s.properties.color.enum,tax.colors);assert.equal(s.properties.hashtags.minItems,5);
 assert.ok(s.properties.style1.enum.includes(''));assert.ok(s.properties.style2.enum.includes(''));
 assert.equal(s.properties.brand.enum,undefined); // A shortlist must not hide the real manufacturer.
});
function item(){return {...importItem({SKU:'AJ1060','Item Name':'Vintage 1985 crewneck red, front graphic: number 20, Rah Rah. Insanely soft',RRP:'45',Condition:'A'}),analysis:{title:'Vintage 1985 Rah Rah 20 Red Graphic Crewneck Sweatshirt',body:'Super soft red fabric with a bold 20 graphic and Rah Rah lettering. Classic 80s sportswear styling in a vintage graphic crewneck sweatshirt.',brand:'Other (unbranded)',category:tax.categories.find(v=>v.startsWith('Men >> Tops >> Sweatshirts')),color:'Red (red)',age:'80s (80s)',style1:'Retro (retro)',style2:'Casual (casual)',size:'S',tagMissing:false,hashtags:['rahrah','crewneck','sweatshirt','graphic','retro'],flags:[]},photos:[{url:'https://studio.example/photo.jpg'}]};}
test('Explicitly removing irrelevant Multi, Vintage or Y2K persists through export without reinstating defaults',()=>{
 const i=item();Object.assign(i.analysis,{color2:'',source1:'',style3:'',age:''});
 assert.equal(validate(i,tax).length,0);const row=listingRow(i,tax);
 for(const h of ['Color 2','Source 1','Style 3','Age'])assert.equal(row[h],'');
 assert.deepEqual(exportAttributes({}),{color2:'Multi (multi)',style3:'Y2K (y2_k)'});
});
test('Duplicate hashtags and invalid optional attributes cannot pass review validation',()=>{
 const i=item();i.analysis.hashtags=['red','red','crewneck','graphic','retro'];i.analysis.style3='irrelevant';
 assert.ok(validate(i,tax).includes('Use five distinct hashtags'));assert.ok(validate(i,tax).includes('Select valid style3'));
});
async function replace({failed=false,exported=false,sourceName,generatedTitle,generatedBrand,generatedCategory}={}){
 const old=item();old.approved=true;old.status=exported?'exported':'approved';old.photos=[{key:'AJ1060/'+'a'.repeat(64)+'.jpg',url:'https://studio.example/photo.jpg'}];
 if(sourceName)old.source['Item Name']=sourceName;
 let saved,calls=0;const original=globalThis.fetch;
 globalThis.fetch=async()=>{calls++;return failed?Response.json({error:'unavailable'},{status:429}):Response.json({status:'completed',output:[{content:[{type:'output_text',text:JSON.stringify({...old.analysis,title:generatedTitle||old.analysis.title,brand:generatedBrand||'Russell Athletic',category:generatedCategory||old.analysis.category,evidence:[{fact:'Red graphic sweatshirt',support:'Inventory Item Name'}],searchPhrases:['Rah Rah sweatshirt','red graphic crewneck']})}]}]});};
 const env={ADMIN_TOKEN:'test',OPENAI_API_KEY:'fake',OPENAI_MODEL:'configured',ASSETS:{fetch:async()=>Response.json(tax)},PHOTOS:{head:async()=>({})},DB:{prepare:sql=>({bind:(...args)=>({first:async()=>({data:JSON.stringify(old)}),run:async()=>{if(sql.startsWith('UPDATE items'))saved=JSON.parse(args[0]);return {meta:{changes:1}};}})})}};
 try{const response=await worker.fetch(new Request('https://studio.example/api/analyze',{method:'POST',headers:{Authorization:'Bearer test','Content-Type':'application/json'},body:JSON.stringify({sku:'AJ1060',replace:true})}),env);return {response,saved,calls,old};}finally{globalThis.fetch=original;}
}
test('Explicit single-item replacement clears approval, preserves photos, records standard and resolves full brand',async()=>{
 const r=await replace();assert.equal(r.response.status,200);assert.equal(r.calls,1);assert.equal(r.saved.approved,false);
 assert.equal(r.saved.listingStandard,LISTING_STANDARD);assert.deepEqual(r.saved.photos,r.old.photos);
 assert.match(r.saved.analysis.brand,/^Russell Athletic \(/);assert.equal(r.saved.analysis.evidence.length,1);
 assert.equal(r.saved.analysis.color2,'');assert.equal(r.saved.analysis.style3,'');assert.equal(r.saved.analysis.source1,'Vintage (vintage)');
});
test('A newly analyzed Diesel item gets Designer as its source',async()=>{
 const result=await replace({sourceName:'Diesel Hoodie',generatedTitle:'Diesel Hoodie',generatedBrand:'Diesel'});
 assert.equal(result.response.status,200);
 assert.equal(result.saved.analysis.brand,'Diesel (diesel)');
 assert.equal(result.saved.analysis.source1,'Designer (designer)');
 assert.equal(result.saved.analysis.source2,'Preloved (preloved)');
});
test('Generated categories beyond clothing tops survive the Worker and CSV',async()=>{
 const category=tax.categories.find(c=>c.startsWith('Everything else >> Art >> Prints ('));
 const r=await replace({sourceName:'Archival Art Print',generatedTitle:'Archival Art Print',generatedCategory:category});
 assert.equal(r.response.status,200);
 assert.equal(r.saved.analysis.category,category);
 assert.equal(listingRow(r.saved,tax).Category,category);
});
test('Failed paid replacement retains the saved approved listing',async()=>{
 const r=await replace({failed:true});assert.equal(r.response.status,502);assert.equal(r.saved,undefined);assert.equal(r.old.approved,true);
});
test('Exported listing replacement is blocked before any paid API call',async()=>{
 const r=await replace({exported:true});assert.equal(r.response.status,409);assert.equal(r.saved,undefined);assert.equal(r.calls,0);
});

test('One paid replacement keeps seller vintage and 1995 in the saved customer title',async()=>{
 const r=await replace({sourceName:'Vintage deep purple Harley Davidson crewneck 1995',generatedTitle:'Harley Davidson Purple Crewneck Sweatshirt'});
 assert.equal(r.calls,1);assert.equal(r.saved.analysis.title,'Vintage 1995 Harley Davidson Purple Crewneck Sweatshirt');
 assert.ok(r.saved.description.startsWith(r.saved.analysis.title+'\n\n'));
 assert.ok(!r.saved.flags.some(f=>/vintage status|year 1995/.test(f)));
});
test('Title repair uses only seller supplied facts and is idempotent',()=>{
 const source={'Item Name':'Vintage deep purple Harley Davidson crewneck 1995'};
 assert.deepEqual(sellerTitleFacts(source),{vintage:true,datedVintage:'',year:'1995'});
 const title=completeGeneratedTitle('Harley Davidson Purple Crewneck Sweatshirt',source);
 assert.equal(completeGeneratedTitle(title,source),title);
 assert.equal(completeGeneratedTitle('Harley Davidson Purple Crewneck Sweatshirt',{'Item Name':'Purple Harley Davidson crewneck'}),'Harley Davidson Purple Crewneck Sweatshirt');
 assert.equal(completeGeneratedTitle('Rah Rah 20 Red Graphic Crewneck Sweatshirt',{'Item Name':'Vintage 1985 Rah Rah crewneck'}),'Vintage 1985 Rah Rah 20 Red Graphic Crewneck Sweatshirt');
});
test('An earlier cached draft is repaired in review without another model call or a manual title edit',()=>{
 const old=item();old.source['Item Name']='Vintage purple Harley Davidson crewneck 1995';
 old.analysis.title='Harley Davidson Purple Crewneck Sweatshirt';old.description=description(old);
 old.flags=['Seller-described vintage status is missing from the title.','Seller-described year 1995 is missing from the title.'];
 assert.ok(validate(old,tax).some(e=>e.includes('vintage status')));
 const shown=previewSellerTitle(old);
 assert.equal(shown.analysis.title,'Vintage 1995 Harley Davidson Purple Crewneck Sweatshirt');
 assert.ok(shown.description.startsWith(shown.analysis.title+'\n\n'));
 assert.ok(!validate(shown,tax).some(e=>/vintage status|year 1995/.test(e)));
 assert.equal(old.analysis.title,'Harley Davidson Purple Crewneck Sweatshirt');
});

test('Size line uses the supplied size without exporting internal verification caveats',()=>{const i=item();i.analysis.tagMissing=false;i.analysis.sizeVerified=false;assert.match(description(i),/Size: S\n\nShipping/);i.analysis.sizeVerified=true;assert.match(description(i),/Tagged size: S/);i.analysis.tagMissing=true;assert.match(description(i),/Size: S\n\nShipping/);});

test('Unknown dropdown values remain explicitly invalid instead of falling back to Collectibles',()=>{
 const options=dropdownChoices(tax.categories,'Men >> Tops >> Sweatshirts');
 assert.equal(options.filter(o=>o.selected).length,1);assert.equal(options[0].value,'__invalid__');assert.equal(options[0].disabled,true);
 assert.equal(options.find(o=>o.value===tax.categories[0]).selected,false);
 const optional=dropdownChoices(tax.ages,'invalid era',true);assert.equal(optional[0].value,'__invalid__');assert.ok(optional.some(o=>o.value===''&&!o.disabled));
 assert.equal(dropdownChoices(tax.categories,SWEATSHIRT_CATEGORY).find(o=>o.selected).value,SWEATSHIRT_CATEGORY);
});
test('A valid but unrelated category remains a review suggestion after owner approval',()=>{
 const i=item();i.source.Category='Crewneck';i.approved=true;i.analysis.category=tax.categories[0];
 assert.ok(validate(i,tax).some(e=>e.includes('Crewneck category must')));assert.doesNotThrow(()=>exportCSV([i],tax));
 delete i.source.Category;assert.ok(validate(i,tax).some(e=>e.includes('Crewneck category must')));i.analysis.category=SWEATSHIRT_CATEGORY;assert.equal(validate(i,tax).length,0);
});
test('Explicit vintage dating is checked without treating an event year as manufacture proof',()=>{
 assert.equal(inventoryEra({'Item Name':'Vintage 1985 crewneck red'}),'80s (80s)');
 assert.equal(inventoryEra({'Item Name':'Atlanta 1996 Olympics Vintage Champion crewneck'}),'');
 assert.equal(inventoryEra({'Item Name':'HOYAS 80s crewneck'}),'80s (80s)');
 const i=item();i.approved=true;i.analysis.age='90s (90s)';assert.ok(reviewSuggestions(i,tax).some(e=>e.includes('Age conflicts')));assert.doesNotThrow(()=>exportCSV([i],tax));
 i.analysis.age='80s (80s)';assert.equal(validate(i,tax).length,0);i.analysis.age='';assert.equal(validate(i,tax).length,0);
});
test('New generation schema permits unknown age instead of forcing a decade',()=>{assert.ok(listingSchema(tax).properties.age.enum.includes(''));});
test('Server saves owner approval despite category or age review suggestions',async()=>{
 for(const field of ['category','age']){
  const i=item();i.source.Category='Crewneck';i.approved=true;if(field==='category')i.analysis.category=tax.categories[0];else i.analysis.age='90s (90s)';
  let writes=0;const env={ADMIN_TOKEN:'test',DB:{prepare:()=>({bind:()=>({run:async()=>{writes++;}})})},ASSETS:{fetch:async()=>Response.json(tax)}};
  const response=await worker.fetch(new Request('https://studio.example/api/items/AJ1060',{method:'PUT',headers:{Authorization:'Bearer test','Content-Type':'application/json'},body:JSON.stringify(i)}),env);
  assert.equal(response.status,200);assert.equal((await response.json()).saved,true);assert.equal(writes,1);
 }
});

test('Internal verification commentary is flagged for the owner to review',()=>{
 const i=item();i.approved=true;i.analysis.body='Inventory lists size S, but no readable neck tag is shown. The size is unverified.';
 assert.ok(reviewSuggestions(i,tax).some(e=>e.includes('internal verification')));assert.doesNotThrow(()=>exportCSV([i],tax));
 i.analysis.body='Super soft red fabric with a bold 20 graphic and Rah Rah lettering.';
 assert.equal(validate(i,tax).length,0);assert.ok(!description(i).includes('unverified'));
});
test('The actual AJ1060 failure still receives suggestions for seller facts and internal disclaimers',()=>{
 const i=item();i.approved=true;
 i.analysis.title='Rah Rah Red 20 Graphic Crewneck Sweatshirt';
 i.analysis.body='Bright red crewneck with a 20 graphic. The copyright print appears to be design or copyright text rather than confirmed manufacturing year.';
 i.description=description(i);
 assert.ok(sellerFactErrors(i).some(e=>e.includes('1985')));
 assert.ok(sellerFactErrors(i).some(e=>e.includes('soft')));
 assert.doesNotThrow(()=>exportCSV([i],tax));
 assert.ok(validate(i,tax).some(e=>e.includes('internal verification')));
 i.analysis.title='Vintage 1985 Rah Rah Red Graphic Crewneck Sweatshirt';
 i.analysis.body='Super soft red fabric with Rah Rah lettering and a graphic on the front.';
 i.description=description(i);
 assert.ok(validate(i,tax).some(e=>e.includes('graphic number 20')));
 i.analysis.title='Vintage 1985 Rah Rah 20 Red Graphic Crewneck Sweatshirt';i.description=description(i);
 assert.deepEqual(sellerFactErrors(i),[]);assert.equal(validate(i,tax).length,0);
});
test('Manual description edits clear source-fact omissions without another API call',()=>{
 const i=item();i.analysis.body='Red Rah Rah 20 graphic.';i.description=description(i);
 assert.ok(sellerFactErrors(i).some(e=>e.includes('soft')));
 const edited=reviewDraft(i,{description:i.description.replace('Red Rah Rah 20 graphic.','Super soft red Rah Rah 20 graphic.')});
 assert.deepEqual(sellerFactErrors(edited),[]);assert.equal(validate(edited,tax).length,0);
});
test('A documented cut collar is required in the customer listing',()=>{
 const i=item();i.source['Item Name']='HOYAS 80s true vintage crewneck, collar has been cut out into vneck';
 assert.ok(sellerFactErrors(i).some(e=>e.includes('cut collar')));
 i.analysis.body+=' The collar has been cut into a V neck.';i.description=description(i);
 assert.deepEqual(sellerFactErrors(i),[]);
});
test('Event year and contrasting cuffs survive beyond the Rah Rah regression case',()=>{
 const i=item();i.source['Item Name']='Atlanta 1996 Olympics Vintage Champion crewneck green, embroidery';
 assert.ok(sellerFactErrors(i).some(e=>e.includes('Olympics year 1996')));
 i.analysis.title='Vintage Champion Atlanta 1996 Olympics Green Crewneck Sweatshirt';i.description=description(i);
 assert.deepEqual(sellerFactErrors(i),[]);
 i.source['Item Name']='Vintage 80s Agusta Golf crewneck. Off white with green cuffs';
 assert.ok(sellerFactErrors(i).some(e=>e.includes('green cuffs')));
 i.analysis.body+=' Off white fabric with green cuffs.';i.description=description(i);
 assert.deepEqual(sellerFactErrors(i),[]);
});
test('Seller years outside a Vintage YYYY phrase are retained without guessing a manufacturing date',()=>{
 const i=item();i.source['Item Name']='Vintage deep purple Harley Davidson crewneck 1995';
 assert.ok(sellerFactErrors(i).some(e=>e.includes('year 1995')));
 i.analysis.body+=' Year 1995 is printed on the graphic.';i.description=description(i);
 assert.ok(!sellerFactErrors(i).some(e=>e.includes('year 1995')));
 i.analysis.title='Vintage 1995 Harley Davidson Purple Crewneck Sweatshirt';i.description=description(i);
 assert.deepEqual(sellerFactErrors(i),[]);
});
test('Documented flaws and missing tag cannot disappear from customer copy',()=>{
 const i=item();i.source['Item Name']='Vintage 80s Harvard crewneck, sun faded, minor stains, graphic cracking, no tag';
 const errors=sellerFactErrors(i);
 for(const phrase of ['stains','fading','cracking','missing tag'])assert.ok(errors.some(e=>e.includes(phrase)),phrase);
 i.analysis.body+=' There are minor stains, sun fading and cracking in the graphic. No original tag remains.';
 i.description=description(i);assert.deepEqual(sellerFactErrors(i),[]);
 i.analysis.body=i.analysis.body.replace('minor stains','minor staining');i.description=description(i);
 assert.deepEqual(sellerFactErrors(i),[],'staining discloses a documented stain');
});
test('Optional styles can remain blank instead of adding unrelated search terms',()=>{
 const i=item();i.analysis.style1='';i.analysis.style2='';i.analysis.style3='';i.analysis.color2='';
 assert.equal(validate(i,tax).length,0);const row=listingRow(i,tax);
 assert.equal(row['Style 1'],'');assert.equal(row['Style 2'],'');assert.equal(row['Style 3'],'');assert.equal(row['Color 2'],'');
});
test('Accepted AJ1045 copy exposes the remaining missing Vintage title and style hashtag',()=>{
 const i=item();i.source['Item Name']='Vintage Fruit of the Loom SuperCotton Qualatex crewneck, royal blue, perfect vintage sunfade, very heavyweight';
 i.analysis.title='Fruit of the Loom Qualatex Royal Blue Embossed Crewneck L';
 i.analysis.body='Royal blue Fruit of the Loom crewneck with an embossed tone on tone Qualatex graphic on the front. Heavyweight feel with natural sunfade throughout and a classic relaxed sweatshirt drape.';
 i.analysis.hashtags=['qualatex','fruitoftheloom','crewneck','bluecrewneck','vintagestyle'];i.description=description(i);
 assert.ok(sellerFactErrors(i).some(e=>e.includes('vintage status')));
 assert.ok(sellerFactErrors(i).some(e=>e.includes('#vintagestyle')));
 i.analysis.title='Vintage Fruit of the Loom Qualatex Royal Blue Embossed Crewneck L';
 i.analysis.hashtags[4]='vintagesweatshirt';i.description=description(i);
 assert.deepEqual(sellerFactErrors(i),[]);
});
test('Accepted AJ1055 copy retains its wording but requires seller-confirmed Vintage in title',()=>{
 const i=item();i.source['Item Name']='Vintage Catholic University light grey crewneck, MV Sport blank';
 i.analysis.title='Catholic University Light Grey Crewneck MV Sport XL';
 i.analysis.body='Light grey crewneck with Catholic University graphic on the front and small embroidered patch detail on the sleeve.';
 i.description=description(i);
 assert.ok(sellerFactErrors(i).some(e=>e.includes('vintage status')));
 i.analysis.title='Vintage Catholic University Light Grey Crewneck MV Sport XL';i.description=description(i);
 assert.deepEqual(sellerFactErrors(i),[]);
});

test('CSV still requires usable photos, valid fields and a description within the limit',()=>{
 for(const change of [i=>i.photos=[],i=>i.price='0',i=>i.analysis.category='__invalid__',i=>i.description='x'.repeat(1001)]){
 const i=item();i.approved=true;change(i);assert.ok(exportErrors(i,tax).length);assert.throws(()=>exportCSV([i],tax));
 }
});
test('No tag disclosure after the size line satisfies the seller fact suggestion',()=>{
 const i=item();i.source['Item Name']='Mickey Mouse crewneck, no tag';i.description=description(i).replace('Please message','No tag. Please message');
 assert.ok(!sellerFactErrors(i).some(e=>e.includes('missing tag')));
});
