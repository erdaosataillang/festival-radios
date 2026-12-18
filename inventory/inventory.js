import {api,setupSession} from '../stage-plan/session.js?v=inventory-return-1';

const request=(path,body)=>api(path,body,'https://asia-northeast1-urakata-app.cloudfunctions.net/inventoryApi');
const el=id=>document.getElementById(id);
const conditions={unverified:'未確認',available:'利用可能',loaned:'貸出中',inspection:'点検中',repair:'修理中',retired:'廃棄済み',missing:'所在不明'};
const reasons={quantity_mismatch:'数量差',rental_quantity_missing:'公開数量未設定',
 match_unconfirmed:'対応先の確認が必要',legacy_match_missing:'旧台帳に対応先なし',rental_match_missing:'公開品目との対応なし'};
const state={view:'all',units:[],mappings:[],editing:null,saving:false};
const normalize=value=>String(value??'').normalize('NFKC').toLowerCase();
const legacyName=row=>[row.legacyNumber,row.name,row.maker].filter(Boolean).join(' / ');
const reviewName=status=>status==='matched'?'照合確認済み':'確認待ち';
const rentalName=row=>[row.rentalModel,row.rentalCategory].filter(Boolean).join(' / ');
const quantity=value=>value??'未設定';

function text(tag,value,className){
 const node=document.createElement(tag);
 node.textContent=value;
 if(className)node.className=className;
 return node;
}

function render(){
 const rentals=state.view==='rental';
 const pending=state.view==='pending';
 el('mapping-filter').hidden=!rentals;
 el('category-filter').hidden=rentals;
 const category=el('category').value;
 el('search').placeholder=rentals?'レンタル機材名・カテゴリ・品目ID':'管理番号・旧番号・機材名・メーカー';
 const terms=normalize(el('search').value).trim().split(/\s+/);
 const rows=(rentals?state.mappings:state.units).filter(row=>{
  if(rentals&&el('mapping-status').value!=='all'&&row.reviewStatus!==el('mapping-status').value)return false;
  if(pending&&row.reviewStatus!=='pending_review')return false;
  if(!rentals&&category&&!row.managementNumber.startsWith(category+'-'))return false;
  const searchable=normalize(rentals?[row.id,rentalName(row)].join(' '):[row.managementNumber,legacyName(row)].join(' '));
  return terms.every(term=>searchable.includes(term));
 });
 const items=rows.map(row=>{
  const item=text('li','','row');
  const title=rentals?rentalName(row):row.name;
  const description=rentals
   ? `旧台帳 ${quantity(row.legacyQuantity===undefined?row.legacyQuantityAtImport:row.legacyQuantity)} ／ 公開 ${quantity(row.rentalQuantityAtImport)}`
   : [row.maker,row.legacyNumber&&`旧番号 ${row.legacyNumber}`].filter(Boolean).join(' · ');
  const info=document.createElement('div');
  if(!rentals)info.append(text('span',row.managementNumber,'management-number'));
  info.append(text('strong',title),text('p',description,'detail'));
  const status=text('div','', 'row-status');
  if(!rentals)status.append(text('span',conditions[row.condition]||conditions.unverified,'chip condition-'+(row.condition||'unverified')));
  status.append(text('span',reviewName(row.reviewStatus),row.reviewStatus==='pending_review'?'chip pending':'detail'));
  const button=text('button','編集');
  button.type='button';
  button.className='edit-button';
  button.dataset.recordId=row.id;
  button.setAttribute('aria-label',(rentals?title:row.managementNumber)+'を編集');
  button.onclick=()=>openEditor(row,rentals);
  item.append(info,status,button);
  return item;
 });
 el('records').replaceChildren(...items);
 el('result-status').textContent=items.length?`${items.length} 件`:'該当する記録がありません。';
}

async function load(){
 el('reload').disabled=true;
 el('result-status').textContent='台帳を読み込んでいます。';
 try{
  const {units,mappings}=await request('/records');
  state.units=units.sort((a,b)=>a.managementNumber.localeCompare(b.managementNumber));
  state.mappings=mappings.sort((a,b)=>rentalName(a).localeCompare(rentalName(b),'ja'));
  render();
 }catch(error){el('result-status').textContent=error.message;}
 finally{el('reload').disabled=false;}
}

function renderLegacyChoices(){
 const query=normalize(el('legacy-search').value).trim();
 const choices=new Map(state.units.map(row=>[row.legacyEquipmentId,row]));
 el('legacy-choices').replaceChildren(...[...choices.values()].filter(row=>normalize(legacyName(row)).includes(query)).map(row=>{
  const label=document.createElement('label');
  const input=document.createElement('input');
  const id=row.legacyEquipmentId;
  input.type='checkbox';
  input.checked=state.editing.legacyIds.has(id);
  input.onchange=()=>input.checked?state.editing.legacyIds.add(id):state.editing.legacyIds.delete(id);
  label.append(input,document.createTextNode(legacyName(row)));
  return label;
 }));
}

function openEditor(row,rentals){
 state.editing={row,rentals,legacyIds:new Set(row.legacyEquipmentIds||[])};
 el('editor-title').textContent=rentals?rentalName(row):row.name;
 const reason=row.reviewStatus==='pending_review'?reasons[row.reviewReason]:'';
 el('record-summary').textContent=rentals
  ? [`公開数量 ${quantity(row.rentalQuantityAtImport)}`,reason].filter(Boolean).join(' ／ ')
  : [row.managementNumber,`旧番号 ${row.legacyNumber}`,row.legacyStatus?`旧台帳の状態 ${row.legacyStatus}`:'',reason].filter(Boolean).join(' ／ ');
 el('condition-field').hidden=rentals;
 el('rental-field').hidden=rentals;
 el('legacy-field').hidden=!rentals;
 el('condition').value=conditions[row.condition]?row.condition:'unverified';
 el('rental-item').replaceChildren(new Option('対応なし',''),...state.mappings.map(mapping=>new Option(rentalName(mapping),mapping.id)));
 el('rental-item').value=row.rentalItemId||'';
 el('review-status').value=row.reviewStatus==='matched'?'matched':'pending_review';
 el('notes').value=(rentals?row.reviewNote:row.notes)||'';
 el('edit-status').textContent='';
 el('legacy-search').value='';
 if(rentals)renderLegacyChoices();
 el('editor').showModal();
}

el('edit-form').onsubmit=async event=>{
 event.preventDefault();
 if(state.saving)return;
 const {row,rentals,legacyIds}=state.editing;
 const body={id:row.id,version:row.version,reviewStatus:el('review-status').value,notes:el('notes').value};
 if(rentals)body.legacyEquipmentIds=[...legacyIds];
 else Object.assign(body,{condition:el('condition').value,rentalItemId:el('rental-item').value||null});
 state.saving=true;
 el('save').disabled=true;
 el('close').disabled=true;
 el('edit-status').textContent='';
 try{
  const {record}=await request(rentals?'/mappings/update':'/units/update',body);
  const records=rentals?state.mappings:state.units;
  records[records.findIndex(item=>item.id===record.id)]=record;
  el('editor').close();
  render();
  const button=[...el('records').querySelectorAll('button')].find(item=>item.dataset.recordId===record.id);
  (button||document.querySelector('nav [aria-pressed=true]'))?.focus({preventScroll:true});
  el('result-status').textContent+=' · 保存しました。';
 }catch(error){el('edit-status').textContent=error.message;}
 finally{state.saving=false;el('save').disabled=false;el('close').disabled=false;}
};
el('editor').addEventListener('cancel',event=>{if(state.saving)event.preventDefault();});
el('close').onclick=()=>el('editor').close();
el('condition').replaceChildren(...Object.entries(conditions).map(([value,label])=>new Option(label,value)));
el('legacy-search').oninput=renderLegacyChoices;
el('search').oninput=render;
el('mapping-status').onchange=render;
el('category').onchange=render;
el('reload').onclick=load;
document.querySelectorAll('[data-view]').forEach(button=>{
 button.onclick=()=>{
  state.view=button.dataset.view;
  document.querySelectorAll('[data-view]').forEach(tab=>tab.setAttribute('aria-pressed',String(tab===button)));
  render();
 };
});
setupSession(()=>{
 el('workspace').hidden=false;
 load();
},()=>el('editor').open,{profileApi:()=>request('/me')});
