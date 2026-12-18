import test from 'node:test';
import assert from 'node:assert/strict';
import {categoryPlan,recommendedCategory,EBAY_CATEGORIES} from '../public/ebay-categories.js';
import {initialEbayDraft,ebayWarnings,sold} from '../public/ebay-core.js';
import {listingBrief,listingSchema} from '../src/ebay-prompt.js';
const source=(Category,name)=>({Category,'Item Name':name});
test('All Main Inventory labels and mixed product families support relevant draft categories',()=>{
 const examples=[
  ['Denim','Black straight leg jeans','11483'],['Shirts','Embroidered polo','185101'],['Shirts','Button up work shirt','57990'],
  ['Shirts','Graphic T Shirt','15687'],['Crewneck','Knit cardigan sweater','11484'],['Crewneck','Vintage crewneck','155183'],
  ['Hoodies','Zip hoodie','155183'],['Jackets','Womens quilted jacket','63862'],['Jacket','Varsity jacket','57988'],
  ['Pants','Black jeans','11483'],['Pants','Track pants','260956'],['Pants','Cargo pants','57989'],['Pants','Golf shorts','15689'],
  ['Shorts','Shorts','15689'],['Footwear','Leather boots','11498'],['Footwear','Womens sneakers','95672'],
  ['Footwear','Air Force 1 Mid 07','15709'],['Bags','Backpack','52357'],['Accessories','Sling bag','52357'],
  ['Accessories','Trucker hat','52365'],['Accessories','Vintage aviators','79720'],['Accessories','Womans sunglasses','45246'],
  ['Accessories','Bifold wallet','2996'],['Accessories','Wristwatch','31387'],['Accessories','Prescription glasses','180957'],
  ['Accessories','Silk scarf','52382'],['Accessories','Keepall 55','16080'],['Accessories','Leather Belt','2993'],
  ['Accessories','Wool Jacket','57988'],['','Trench coat','57988'],['Hoodies','Kids graphic hoodie','260986']
 ];
 for(const [family,name,id] of examples){
  const plan=categoryPlan(source(family,name));
  assert.equal(plan.id,id,name);
  assert.ok(plan.choices.some(([code])=>code===id),name);
 }
 assert.equal(new Set(EBAY_CATEGORIES.map(([id])=>id)).size,EBAY_CATEGORIES.length);
});
test('Brand and graphic text do not override the product or adult default',()=>{
 for(const name of ['Fast Boys Rule Tee','Good Woman Wanted Tee','Bape Sunglasses Green Tee','Baby Milo Tee','College Tee Gold Pendant','Billionaire Boys Club T Shirt'])assert.equal(categoryPlan(source('Shirts',name)).id,'15687',name);
 assert.equal(categoryPlan(source('Shirts','Calvin Klein Jeans Longsleeve')).id,'');
 assert.equal(categoryPlan(source('Shirts','Knit vest')).id,'11484');
 assert.equal(categoryPlan(source('Accessories','Baby blue trucker hat')).id,'52365');
 for(const name of ['Unisex T-shirt','Infant T-shirt','Wholesale lot of tees'])assert.equal(categoryPlan(source('Shirts',name)).id,'');
 assert.equal(categoryPlan(source('Accessories','Gold color pendant')).id,'');
 assert.equal(categoryPlan(source('Shirts','Embroidered garment')).id,'');
});
test('Photo evidence can override adult default and category choice stays within family',()=>{
 const plan=categoryPlan(source('Footwear','Sneakers'));
 const result={categoryId:'95672',evidence:[],flags:[]};
 assert.equal(recommendedCategory(plan,result),'');
 result.evidence=[{fact:'Department: Women',support:'Photo 2 size tag'}];
 assert.equal(recommendedCategory(plan,result),'95672');
 assert.equal(recommendedCategory(plan,{...result,categoryId:'155183'}),'');
 assert.equal(recommendedCategory(plan,{...result,categoryId:'15709',specifics:[{name:'Department',value:'Women'}]}),'');
 assert.ok(!categoryPlan(source('Shirts','Girls Tee')).choices.some(([key])=>key==='15687'));
});
test('Model receives only buyer-relevant fields, normalized brands and evidence-specific guidance',()=>{
 const data={...source('Footwear','Blue sneakers'),Brand:'Addias',RRP:'100',Storage:'Private','YOUR PRICE':45};
 const brief=listingBrief(data);
 assert.equal(brief.inventory.Brand,'Adidas');assert.equal(data.Brand,'Addias');
 assert.ok(!/Storage|RRP|YOUR PRICE/.test(JSON.stringify(brief)));assert.match(brief.focus,/style code/);
 const schema=listingSchema(brief.categoryChoices);assert.equal(schema.properties.title.maxLength,80);
 assert.ok(!schema.properties.categoryId.enum.includes('155183'));
 assert.equal(listingBrief({Brand:'Streetwear'}).inventory.Brand,'');
 assert.equal(listingBrief({'Item Name':'Vintage 1985 sweatshirt'}).titleFacts.year,'1985');
});
test('Weak or inaccurate copy, unknown stock and non-apparel conditions have specific review behavior',()=>{
 const item={sku:'AJ9',source:{...source('Accessories','Vintage watch 1980'),Condition:'A','In Stock':'Unsure'}};
 const d=initialEbayDraft(item);assert.equal(d.conditionId,'3000');
 d.title='Collector watch';d.about='qty3. A timeless wardrobe staple.';d.conditionNotes='No visible flaws.';
 const warnings=ebayWarnings(d,item,'https://studio.example').join(' ');
 for(const re of [/shorthand/,/generic sales/,/Verify claims/,/1980/,/availability/])assert.match(warnings,re);
 assert.ok(sold({source:{'In Stock':' SOLD! '}}));
});
