// US listing destinations. Inventory labels identify families, not eBay leaf IDs.
// [type, display name, men, women, boys, girls, kids, neutral]
const rows=[
 ['tee','T-Shirts',15687,53159,260966,260965,155199],
 ['polo','Polos',185101,53159,260966,260965,155199],
 ['button','Casual Button-Down Shirts',57990,53159,260966,260965,155199],
 ['dressShirt','Dress Shirts',57991,53159,260966,260965,155199],
 ['sweat','Hoodies & Sweatshirts',155183,155226,260972,260979,260986],
 ['knit','Sweaters & Cardigans',11484,63866],
 ['jacket','Coats, Jackets & Vests',57988,63862],
 ['jeans','Jeans',11483,11554,77475,77411],
 ['pants','Pants',57989,63863,51920,51568],
 ['track','Activewear Pants',260956,260954],
 ['shorts','Shorts',15689,11555,15615,15648],
 ['sneaker','Athletic Shoes',15709,95672,57929,57974,155202],
 ['boot','Boots',11498,53557,57929,57974,155202],
 ['casual','Casual Shoes',24087,null,57929,57974,155202],
 ['dressShoe','Dress Shoes',53120,null,57929,57974,155202],
 ['sandal','Sandals',11504,62107,57929,57974,155202],
 ['flat','Flats',null,45333],['heel','Heels',null,55793],
 ['hat','Hats',52365,45230,null,null,50426],
 ['bag','Bags',52357,169291],['belt','Belts',2993,3003],
 ['shades','Sunglasses',79720,45246],['scarf','Scarves',52382,45238],
 ['wallet','Wallets',2996,45258],['gloves','Gloves',2994,105559],
 ['umbrella','Umbrellas',90634,105569],['dress','Dresses',null,63861],['skirt','Skirts',null,63864],
 ...Object.entries({
  frames:['Eyeglass Frames',180957],watch:['Wristwatches',31387],travel:['Luggage',16080],
  passport:['Passport & ID Holders',164795],mask:['Winter Sports Headwear',62175],
  towel:['Beach Towels',40587],zippo:['Other Zippo Lighters',952],
  necklace:['Fashion Necklaces & Pendants',155101],ring:['Fashion Rings',67681],bracelet:['Fashion Bracelets',262022],
  fineNecklace:['Fine Necklaces & Pendants',261993],fineRing:['Fine Rings',261994],fineBracelet:['Fine Bracelets',261988]
 }).map(([key,[label,id]])=>[key,label,null,null,null,null,null,id])
];
const departments=['Men','Women','Boys','Girls','Kids','Neutral'];
const catalogue=new Map();
for(const [type,label,...ids] of rows)ids.forEach((num,i)=>{
 if(!num)return;
 const id=String(num),department=departments[i];
 const name=({53159:'Women’s Tops',260966:'Boys’ Tops',260965:'Girls’ Tops',155199:'Unisex Kids’ Tops',57929:'Boys’ Shoes',57974:'Girls’ Shoes',155202:'Unisex Kids’ Shoes',50426:'Unisex Kids’ Hats',169291:'Women’s Bags & Handbags'})[id]||
 (department==='Neutral'?label:department+(i>1?'’ ':'’s ')+label);
 if(!catalogue.has(id))catalogue.set(id,{id,name,department,types:[]});
 catalogue.get(id).types.push(type);
});
export const EBAY_CATEGORIES=[...catalogue.values()].map(c=>[c.id,c.name]).sort((a,b)=>a[1].localeCompare(b[1]));
const groups={
 tops:['tee','polo','button','dressShirt'],layers:['sweat','knit'],outerwear:['jacket'],
 bottoms:['jeans','pants','shorts','track'],footwear:['boot','sneaker','casual','dressShoe','sandal','heel','flat'],
 headwear:['hat','mask'],eyewear:['frames','shades'],bags:['bag','travel','passport','wallet'],
 jewelry:['necklace','ring','bracelet','fineNecklace','fineRing','fineBracelet'],
 other:['watch','towel','zippo','belt','scarf','umbrella','gloves','dress','skirt']
};
const families={shirts:'tops',shirt:'tops',pants:'bottoms',denim:'bottoms',shorts:'bottoms',footwear:'footwear',shoes:'footwear',hoodies:'layers',crewneck:'layers',sweatshirts:'layers',jacket:'outerwear',jackets:'outerwear',bags:'bags',accessories:'accessories'};
const patterns=[
 ['hat',/\b(hats?|baseball cap|dad cap|trucker|snapback|shapback|beanie|new era fitted|59fifty)\b/],
 ['mask',/\b(ski mask|balaclava)\b/],['frames',/\b(perscription|prescription|eyeglasses|eyeglass frames)\b/],
 ['shades',/\b(s[ui]nglasses|aviators|shades)\b/],['watch',/\b(wristwatch|watch|clipper chrono)\b/],
 ['travel',/\b(keepall|luggage|suitcase)\b/],['passport',/\bpassport\b/],['wallet',/\b(wallet|cardholder|bi-?fold)\b/],
 ['bag',/\b(tote|backpack|fanny pack|crossbody|handbag|bag)\b/],['belt',/\bbelt\b/],
 ['necklace',/\b(necklace|pendant)\b/],['ring',/\brings?\b/],['bracelet',/\bbracelets?\b/],
 ['umbrella',/\bumbrella\b/],['scarf',/\b(scarf|scarves)\b/],['gloves',/\bgloves\b/],
 ['towel',/\bbeach towel\b/],['zippo',/\bzippo\b/],
 ['knit',/\b(sweater|knit) vest\b/],
 ['jacket',/\b(jackets?|coats?|parka|windbreaker|vest|bomber|puffer|anorak)\b/],
 ['boot',/\bboots?\b/],['sandal',/\b(sandals?|slides?|flip[- ]flops?)\b/],
 ['sneaker',/\b(sneakers?|dunks?|air ?force 1|af1|jordan \d+|air max|sk8-hi|triple s|runners|gel[- ]1130|chuck taylor|adi ?foam q)\b/],
 ['dressShoe',/\bdress shoes\b/],['heel',/\bheels\b/],['flat',/\bflats\b/],
 ['shorts',/\bshorts\b/],['track',/\b(sweat ?pants?|track ?pants?|joggers?)\b/],
 ['jeans',/\bjeans\b/],['pants',/\b(pants|trousers|chinos)\b/],
 ['dressShirt',/\bdress shirt\b/],['button',/\b(button[ -]?(up|down)|pearl snap)\b/],
 ['sweat',/\b(hoodies?|hooded sweatshirt|sweat ?shirts?)\b/],
 ['knit',/\b(sweaters?|cardigan|cable knit)\b/],
 ['polo',/\bpolo(?! ralph| sport| jeans| bear| club)\b/],['tee',/\b(tees?|t[- ]?shirts?)\b/],
 ['sweat',/\bcrew ?necks?\b/],['skirt',/\bskirt\b/],['dress',/\bdress\b/]
];
function departmentOf(s){
 const t=[s.Department,s['Item Name'],s['Description/Details'],s['Size/Shape']].join(' ').toLowerCase().replaceAll('’',"'").replace(/\b(billionaire boys club|fa(?:s)?t boys rule|baby (?:milo|blue|tee|pink)|calvin klein jeans|good woman wanted|x-girl)\b/g,'');
 if(/\b(baby|infant|toddler)\b/.test(t))return 'Infant';
 const child=/\b(kid'?s?|youth|junior boys|junior girls|children'?s?)\b/.test(t);
 const boys=/\bboys\b|\bboy's\b/.test(t),girls=/\bgirls\b|\bgirl's\b/.test(t);
 if(boys!==girls)return boys?'Boys':'Girls';
 if(child||boys)return 'Kids';
 const w=/\b(wom[ae]n'?s?|ladies|female)\b/.test(t),m=/\b(m[ae]n'?s?|male)\b/.test(t);
 if((w&&m)||/\buni(sex|sesx)\b/.test(t))return 'Unisex';
 return w?'Women':m?'Men':'';
}
export function categoryPlan(s={}){
 const label=String(s.Category||'').toLowerCase().trim();
 const raw=String(s['Item Name']||'').toLowerCase().split('|')[0];
 const name=raw.replace(/\bpolo ralph lauren\b/g,'').replace(/\b(jordan|nike|adidas) (?:logo )?(t-shirt|tee|hoodie)\b/g,'$2');
 const family=Object.hasOwn(families,label)?families[label]:'unknown';
 const lot=/\b(lot of|bundle of|wholesale lot|\d+\s*(?:pc|piece)s? (?:lot|bundle))\b/.test(name);
 let type=patterns.find(([,re])=>re.test(name))?.[0]||'';
 if(family==='footwear'&&!groups.footwear.includes(type))type='';
 if(family==='tops'&&!['button','dressShirt','polo','sweat','knit','jacket'].includes(type)&&/\b(shirt|tee|jersey|longsleeve|tshirt)\b/.test(name))type=/\b(tee|t[- ]?shirt)\b/.test(name)?'tee':'';
 if(family==='layers'&&['tee','polo'].includes(type)&&!/\b(tee|t[- ]?shirt)\b/.test(name))type='';
 if(!type&&family!=='unknown')type=({hoodies:'sweat',crewneck:'sweat',sweatshirts:'sweat',jackets:'jacket',jacket:'jacket',shorts:'shorts',bags:'bag',denim:'jeans'})[label]||'';
 const group=Object.keys(groups).find(g=>groups[g].includes(type))||family;
 const types=group==='other'?[type]:group==='accessories'?['headwear','bags','eyewear','jewelry','other'].flatMap(g=>groups[g]):groups[group];
 const explicit=departmentOf(s);
 const department=explicit||(['dress','skirt','heel','flat'].includes(type)?'Women':'Men');
 const children=['Boys','Girls','Kids'].includes(department);
 const matches=[...catalogue.values()].filter(c=>!types||c.types.some(t=>types.includes(t)));
 const possible=matches.filter(c=>c.department==='Neutral'||c.department===department||(children&&c.department==='Kids'));
 const best=possible.find(c=>c.types.includes(type)&&c.department===department)||possible.find(c=>c.types.includes(type));
 const uncertain=lot||group==='jewelry'||department==='Infant'||(!type&&family==='unknown');
 const id=uncertain?'':best?.id||'';
 // A label in a photo can override the adult default. Never infer age group from a brand or size.
 const choices=lot||department==='Infant'?[]:matches.filter(c=>!explicit||possible.includes(c)||(explicit==='Kids'&&['Boys','Girls'].includes(c.department))).map(c=>[c.id,c.name]);
 return {group,type,department,explicit,choices,id,lot,defaulted:!explicit&&department==='Men'&&best?.department!=='Neutral'};
}
export function departmentFor(id){return catalogue.get(id)?.department||'';}
export function genericCondition(id){return departmentFor(id)==='Neutral';}
export function recommendedCategory(plan,output){
 if(output.flags.some(f=>/confirm department and ebay category/i.test(f)))return '';
 const id=output.categoryId;
 if(!id)return '';
 if(!plan.choices.some(([key])=>key===id))return '';
 const dept=departmentFor(id);
 const stated=output.specifics?.find(v=>/^department$/i.test(v.name))?.value||'';
 if(dept==='Men'&&/\b(wom[ae]n'?s?|girl'?s?|boy'?s?|youth|unisex|kid'?s?|infant)\b/i.test(stated))return '';
 if(dept==='Women'&&/\b(m[ae]n'?s?|girl'?s?|boy'?s?|youth|unisex|kid'?s?|infant)\b/i.test(stated))return '';
 if(!plan.explicit&&dept!=='Men'&&dept!=='Neutral'&&dept!==plan.department){
  const terms={Women:/\bwom[ae]n'?s?\b/i,Boys:/\bboy'?s?\b/i,Girls:/\bgirl'?s?\b/i,Kids:/\b(kid'?s?|youth|children)\b/i};
  const proof=output.evidence.some(e=>terms[dept]?.test(e.fact+' '+e.support)&&/\b(photo|tag|label)\b/i.test(e.support));
  if(!proof)return '';
 }
 return id;
}
