'use strict';

const catalogUrl='https://firestore.googleapis.com/v1/projects/urakatabu-homepage/databases/(default)/documents/publicEquipment/catalog';
const cacheMs=5*60*1000;
let cached=null;
let refreshAt=0;
let pending;

// Use the public rental catalog’s category and model tag rules.
function tagsFor({group,category,model}){
 const tags=new Set([group,category]);
 const label=category+' '+model;
 if(/ケーブル/.test(category))tags.add('ケーブル');
 if(/XLR/i.test(label))tags.add('XLR');
 if(/DMX/i.test(label))tags.add('DMX');
 if(/SDI/i.test(label))tags.add('SDI');
 if(/LAN/i.test(category))tags.add('LAN');
 if(/スピーカーケーブル/.test(label))tags.add('スピコン');
 if(/灯体/.test(category)){tags.add('灯体');tags.add('照明器具');}
 if(/ハンガー/.test(model)){tags.add('ハンガー');tags.add('取付金具');}
 if(/マイク|ワイヤレス/.test(category))tags.add('マイク');
 return [...tags].filter(Boolean);
}

async function fetchCatalog(){
 const response=await fetch(catalogUrl,{signal:AbortSignal.timeout(4000)});
 if(!response.ok)throw new Error('Rental catalog unavailable');
 const source=await response.json();
 const items=source.fields?.items?.arrayValue;
 if(!items)throw new Error('Rental catalog format changed');
 const entries=(items.values??[]).flatMap(item=>{
  const fields=item.mapValue?.fields;
  const id=fields?.id?.stringValue;
  const group=fields?.group?.stringValue;
  const category=fields?.category?.stringValue;
  const model=fields?.model?.stringValue;
  return id&&group&&category&&model?[[id,tagsFor({group,category,model})]]:[];
 });
 if(items.values?.length&&!entries.length)throw new Error('Rental catalog items could not be read');
 return {
  tags:[...new Set(entries.flatMap(([,tags])=>tags))].sort((a,b)=>a.localeCompare(b,'ja')),
  items:Object.fromEntries(entries),
 };
}

async function rentalTags(){
 if(Date.now()<refreshAt)return cached;
 if(!pending)pending=fetchCatalog().then(value=>{
  cached=value;
  refreshAt=Date.now()+cacheMs;
 }).catch(()=>{
  refreshAt=Date.now()+30000;
 }).finally(()=>{pending=null;});
 await pending;
 return cached;
}

module.exports={rentalTags,tagsFor};
