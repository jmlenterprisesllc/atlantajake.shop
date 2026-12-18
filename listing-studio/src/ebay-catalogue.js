import {driveRequest,driveToken} from './drive.js';
import {parseCSV} from '../public/core.js';

const error=(message,status=400)=>Object.assign(Error(message),{status});
const select='SELECT data,updated FROM ebay_catalogue WHERE id=1';
export function catalogueRows(rows){
 const headers=rows[0]?.map(h=>String(h??'').trim())||[];
 if(!['SKU','Item Name','Category','In Stock'].every(h=>headers.includes(h))||new Set(headers.filter(Boolean)).size!==headers.filter(Boolean).length)
  throw error('Use Main Inventory with unique headers including SKU, Item Name, Category and In Stock.');
 const items=new Map();
 for(const row of rows.slice(1)){
  const data=Object.fromEntries(headers.map((h,i)=>[h,String(row[i]??'').trim()]).filter(([k])=>k));
  if(!data['Item Name'])continue;
  const sku=data.SKU.toUpperCase();
  if(!/^AJ\d+$/.test(sku)||items.has(sku))throw error('Invalid or repeated SKU in Main Inventory: '+sku.slice(0,30));
  data.SKU=sku;
  items.set(sku,data);
 }
 if(!items.size)throw error('The sheet has no named inventory. The previous catalogue was kept.');
 return items;
}
async function readGoogle(env){
 const id=env.EBAY_SHEET_ID;
 if(!id||!env.GOOGLE_SERVICE_ACCOUNT_JSON)throw error('Connect the Studio Drive account or import Main Inventory CSV.',503);
 try{
  const token=await driveToken(env);
  const range=encodeURIComponent("'Main Inventory'!A:N");
  const res=await fetch('https://sheets.googleapis.com/v4/spreadsheets/'+id+'/values/'+range+'?valueRenderOption=FORMATTED_VALUE',{headers:{Authorization:'Bearer '+token}});
  if(res.ok)return (await res.json()).values||[];
  // Drive CSV export is the first tab. Validate Main Inventory headers before accepting.
  if(res.status===403){
   const csv=await (await driveRequest(env,'files/'+id+'/export',{mimeType:'text/csv'})).text();
   return parseCSV(csv.replace(/^\uFEFF/,''));
  }
 }catch{}
 throw error('Could not read Main Inventory. Check the Studio account’s Viewer access or import a complete CSV. The saved catalogue was kept.',502);
}
export async function refreshCatalogue(req,env){
 const raw=await req.text();
 if(raw.length>2000000)throw error('Inventory file is too large.',413);
 let input;
 try{input=JSON.parse(raw);}catch{throw error('Invalid refresh request.');}
 let rows;
 if(input?.source==='google')rows=await readGoogle(env);
 else if(input?.source==='csv'&&typeof input.csv==='string'){
  try{rows=parseCSV(input.csv.replace(/^\uFEFF/,''));}catch{throw error('Check the CSV quoting and try again.');}
 }else throw error('Choose Google Sheets or Main Inventory CSV.');
 const items=catalogueRows(rows);
 const data=JSON.stringify([...items.values()]);
 if(new TextEncoder().encode(data).length>1800000)throw error('Inventory exceeds the snapshot size. The previous catalogue was kept.',413);
 // One atomic snapshot, created only on explicit refresh. Keep Depop and all saved drafts intact.
 await env.DB.prepare('CREATE TABLE IF NOT EXISTS ebay_catalogue(id INTEGER PRIMARY KEY CHECK(id=1), data TEXT NOT NULL, updated INTEGER NOT NULL)').run();
 await env.DB.prepare('INSERT INTO ebay_catalogue(id,data,updated) VALUES(1,?,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data,updated=excluded.updated').bind(data,Date.now()).run();
 return {count:items.size};
}
export async function snapshot(env){
 if(!await env.DB.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='ebay_catalogue'").first())return null;
 const row=await env.DB.prepare(select).first();
 if(!row)return null;
 return {updated:row.updated,items:new Map(JSON.parse(row.data).map(s=>[s.SKU,s]))};
}
export function combine(item,source){
 return source?{...item,sku:source.SKU,source}:item;
}
