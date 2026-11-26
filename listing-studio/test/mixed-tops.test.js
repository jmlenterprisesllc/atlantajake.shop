import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {inventoryGarment,attributeErrors,description,exportErrors,listingRow,exportCSV,parseCSV} from '../public/core.js';
import {listingSchema} from '../src/listing-quality.js';
const tax=JSON.parse(fs.readFileSync(new URL('../public/taxonomy.json',import.meta.url)));
const hoodie=tax.categories.find(c=>c.startsWith('Men >> Tops >> Hoodies '));
const crewneck=tax.categories.find(c=>c.startsWith('Men >> Tops >> Sweatshirts '));
test('Mixed designer batch classifies each inventory item independently',()=>{
 const cases=[['AJ1016','Crewneck','Vintage Jean Paul Gaultier Sweatshirt 2000s','Sweatshirts'],['AJ1017','Hoodies','Light brown Diesel Hoodie','Hoodies'],['AJ1022','Hoodies','Tommy Hilfiger Navy Zip Up Hoodie','Hoodies'],['AJ1025','Hoodies','COMME des GARÇONS SHIRT x KAWS Print Popover Hoodie','Hoodies']];
 for(const [sku,Category,name,expected] of cases){
  const source={Category,'Item Name':name};assert.equal(inventoryGarment(source),expected,sku);
  const category=expected==='Hoodies'?hoodie:crewneck;
  assert.deepEqual(attributeErrors({source,analysis:{category}},tax),[]);
  assert.ok(attributeErrors({source,analysis:{category:expected==='Hoodies'?crewneck:hoodie}},tax).length,sku);
 }
 assert.equal(inventoryGarment({'Item Name':'CDG hooded sweatshirt'}),'Hoodies');

});
test('Generation can select any category in the Depop template',()=>{
 const groups=listingSchema(tax).properties.category.anyOf;
 assert.deepEqual(groups.flatMap(group=>group.enum),tax.categories);
 for(const group of groups){
  assert.ok(group.enum.length<=250||group.enum.join('').length<=15000);
 }
});
test('Designer size 38 survives copy and row construction without an invented conversion',()=>{
 const item={sku:'AJ1016',price:'225.00',condition:tax.conditions[0],source:{Category:'Crewneck'},photos:[{url:'https://example.com/photo.jpg'}],analysis:{title:'Jean Paul Gaultier Crewneck Sweatshirt',body:'Scale graphic.',size:'38',sizeVerified:true,brand:'Other (unbranded)',category:crewneck,color:tax.colors[0],age:'',style1:'',style2:'',hashtags:['jeanpaulgaultier','sweatshirt','crewneck','graphic','designer']}};
 assert.match(description(item),/Tagged size: 38/);
 assert.equal(listingRow(item,tax).Size,'38');
 assert.ok(exportErrors(item,tax).some(e=>/do not guess a conversion/.test(e)));
});

test('A mixed export fills waist sizes and leaves ambiguous sizes for draft review',()=>{
 const base={sku:'AJ1013',price:'43.75',approved:true,condition:tax.conditions[0],
  source:{Category:'Pants'},photos:[{url:'https://example.com/jeans.jpg'}],
  analysis:{title:'Black Denim Jeans',body:'Black denim.',size:'36x32',sizeVerified:true,
   brand:'Other (unbranded)',category:tax.categories.find(c=>c.startsWith('Men >> Bottoms >> Jeans ')),
   color:tax.colors[0],age:'',style1:'',style2:'',hashtags:['jeans','denim','black','pants','workwear']}};
 const designer={...base,sku:'AJ1011',approved:false,analysis:{...base.analysis,title:'Escobar Sweatpants',
  category:tax.categories.find(c=>c.startsWith('Men >> Bottoms >> Sweatpants ')),size:'2'}};
 const raw={sku:'AJ1027',source:{'Item Name':'Denim Jacket','Size/Shape':'M'},photos:[]};
 assert.deepEqual(exportErrors(base,tax),[]);
 assert.match(exportErrors(designer,tax).join(' '),/Check export size/);
 const [,headers,,...rows]=parseCSV(exportCSV([base,designer,raw],tax,undefined,{drafts:true}));
 const [jeans,sweatpants,jacket]=rows.map(row=>Object.fromEntries(headers.map((header,index)=>[header,row[index]])));
 assert.equal(jeans.Size,'36"');
 assert.match(jeans.Description,/Tagged size: 36x32/);
 assert.equal(sweatpants.Size,'');
 assert.match(sweatpants.Description,/Tagged size: 2/);
 assert.equal(jacket.SKU,'AJ1027');
 assert.match(jacket.Description,/Denim Jacket/);
 assert.equal(jacket.Category,'');
 for(const size of ['36','W36','36"','W36 L32']){
  assert.equal(listingRow({...base,analysis:{...base.analysis,size}},tax).Size,'36"');
 }
});
