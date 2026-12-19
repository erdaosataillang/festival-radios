import {api,setupSession} from '../stage-plan/session.js?v=inventory-return-1';

const request=(path,body)=>api(path,body,'https://asia-northeast1-urakata-app.cloudfunctions.net/inventoryApi');
const el=id=>document.getElementById(id);
const conditions={unverified:'未確認',available:'利用可能',loaned:'貸出中',inspection:'点検中',repair:'修理中',retired:'廃棄済み',missing:'所在不明'};
const reasons={quantity_mismatch:'数量差',rental_quantity_missing:'公開数量未設定',
 match_unconfirmed:'対応先の確認が必要',legacy_match_missing:'旧台帳に対応先なし',rental_match_missing:'公開品目との対応なし'};
const state={view:'all',genre:'',openGroups:new Set(),visibleRows:[],units:[],mappings:[],mappingById:new Map(),tagCatalog:null,editing:null,saving:false};
const normalize=value=>String(value??'').normalize('NFKC').toLowerCase();
const legacyName=row=>[row.legacyNumber,row.name,row.maker].filter(Boolean).join(' / ');
const reviewName=status=>status==='matched'?'照合確認済み':'確認待ち';
const rentalName=row=>[row.rentalModel,row.rentalCategory].filter(Boolean).join(' / ');
const quantity=value=>value??'未設定';
const yen=new Intl.NumberFormat('ja-JP',{style:'currency',currency:'JPY'});
const photos=new Map();
const mappingFor=row=>state.mappingById.get(row.rentalItemId);
const genreOf=(row,rentals)=>(rentals?row.rentalCategory:row.genre||mappingFor(row)?.rentalCategory)?.trim()||'未分類';
function catalogTags(row,rentals=false){
 const mapping=rentals?row:mappingFor(row);
 if(!mapping)return [];
 const id=mapping.rentalItemId||mapping.id;
 const items=state.tagCatalog?.items;
 return items&&Object.hasOwn(items,id)?items[id]:[];
}

function tagsOf(row,rentals=false){
 return [...new Set([...catalogTags(row,rentals),...(rentals?[]:row.tags||[])])];
}

function refreshTagFilter(){
 const select=el('tag-filter');
 const previous=select.value;
 const choices=[...new Set([...state.units.flatMap(row=>tagsOf(row)),...state.mappings.flatMap(row=>tagsOf(row,true))])]
  .sort((a,b)=>a.localeCompare(b,'ja'));
 select.replaceChildren(new Option('すべてのタグ',''),...choices.map(tag=>new Option(tag)));
 if(choices.includes(previous))select.value=previous;
 el('tag-filter-field').hidden=!choices.length;
}

const photoUrl=jpeg=>'data:image/jpeg;base64,'+jpeg;

function getPhoto(id){
 if(!photos.has(id)){
  photos.set(id,request('/units/photo/'+encodeURIComponent(id)).then(data=>data.photoJpeg).catch(error=>{
   photos.delete(id);
   throw error;
  }));
 }
 return photos.get(id);
}

const photoObserver=new IntersectionObserver(entries=>{
 for(const {target,isIntersecting} of entries){
  if(!isIntersecting)continue;
  photoObserver.unobserve(target);
  getPhoto(target.dataset.unitId).then(jpeg=>{
   if(jpeg&&target.isConnected){
    target.src=photoUrl(jpeg);
    target.hidden=false;
   }
  }).catch(()=>{});
 }
},{rootMargin:'80px'});

function formatRentalPrice(price){
 if(!Number.isSafeInteger(price?.amountYen))return '未設定';
 return yen.format(price.amountYen)+(price.from?'〜':'')+(price.perDay?' / 日':'')+
  (price.taxIncluded===true?'（税込）':price.taxIncluded===false?'（税別）':'');
}

function compareGenre(a,b){
 return Number(a==='未分類')-Number(b==='未分類')||a.localeCompare(b,'ja');
}

function updateGenreFilter(rentals){
 const choices=[...new Set((rentals?state.mappings:state.units).map(row=>genreOf(row,rentals)))].sort(compareGenre);
 if(!choices.includes(state.genre))state.genre='';
 const tabs=el('genre-tabs');
 tabs.replaceChildren(...['',...choices].map(genre=>{
  const button=text('button',genre||'すべてのジャンル');
  button.type='button';
  button.setAttribute('aria-pressed',String(genre===state.genre));
  button.onclick=()=>{
   state.genre=genre;
   for(const tab of tabs.children)tab.setAttribute('aria-pressed',String(tab===button));
   render();
  };
  return button;
 }));
 if(!rentals)el('genre-options').replaceChildren(...choices.filter(genre=>genre!=='未分類').map(genre=>new Option(genre)));
}

function showRentalDetails(mapping){
 const reference=mapping?.rentalReference;
 const list=el('reference-data');
 el('rental-reference').hidden=!mapping;
 list.replaceChildren();
 if(!mapping)return;
 const values=[
  ['掲載名',mapping.rentalModel],['ジャンル',mapping.rentalCategory],
  ['メーカー',reference?.manufacturer],['掲載料金',formatRentalPrice(reference?.price)],
  ['掲載数',reference?.quantity==null?'未設定':String(reference.quantity)+(reference.unit||'')],
  ['説明',reference?.description],
 ];
 for(const [label,value] of values)if(value)list.append(text('dt',label),text('dd',value));
}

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
 el('condition-filter').hidden=rentals;
 el('clear-search').hidden=!el('search').value;
 const category=el('category').value;
 const condition=el('filter-condition').value;
 const genre=state.genre;
 const tag=el('tag-filter').value;
 el('search').placeholder=rentals?'レンタル機材名・カテゴリ・品目ID':'管理番号・機材名・IP・シリアルナンバー';
 const terms=normalize(el('search').value).trim().split(/\s+/);
 const rows=(rentals?state.mappings:state.units).filter(row=>{
  if(rentals&&el('mapping-status').value!=='all'&&row.reviewStatus!==el('mapping-status').value)return false;
  if(pending&&row.reviewStatus!=='pending_review')return false;
  if(!rentals&&category&&!row.managementNumber.startsWith(category+'-'))return false;
  if(!rentals&&condition&&(row.condition||'unverified')!==condition)return false;
  if(genre&&genreOf(row,rentals)!==genre)return false;
  const tags=tagsOf(row,rentals);
  if(tag&&!tags.includes(tag))return false;
  const searchable=normalize(rentals?[row.id,rentalName(row),row.rentalReference?.manufacturer].join(' '):
   [row.managementNumber,legacyName(row),genreOf(row,false),row.ipAddress,row.serialNumber,row.notes].join(' '));
  const searchableTags=normalize(tags.join(' '));
  return terms.every(term=>searchable.includes(term)||searchableTags.includes(term));
 });
 state.visibleRows=rows;
 const items=rentals?rows.map(row=>renderRecord(row,true)):renderGroupedUnits(rows);
 for(const image of el('records').querySelectorAll('.row-photo'))photoObserver.unobserve(image);
 el('records').replaceChildren(...items);
 el('result-status').textContent=rows.length
  ? (rentals?`${rows.length} 件`:`${el('records').querySelectorAll('.equipment-group').length} 種類 · ${rows.length} 台`)
  : '該当する記録がありません。';
}

function groupKey(row){
 const name=normalize(row.name).trim().replace(/\s+/g,' ');
 return JSON.stringify([genreOf(row,false),name||row.id,normalize(row.maker).trim().replace(/\s+/g,' ')]);
}

function groupPhoto(members){
 return members.find(row=>row.hasSharedPhoto)||members.find(row=>row.hasPhoto);
}

function photoThumbnail(row){
 const image=document.createElement('img');
 image.alt='';
 image.className='row-photo';
 image.dataset.unitId=row.id;
 photoObserver.observe(image);
 return image;
}

function renderGroupedUnits(rows){
 const allGroups=new Map();
 for(const row of state.units){
  const key=groupKey(row);
  if(!allGroups.has(key))allGroups.set(key,[]);
  allGroups.get(key).push(row);
 }
 const genres=new Map();
 for(const row of rows){
  const genre=genreOf(row,false);
  if(!genres.has(genre))genres.set(genre,new Map());
  const models=genres.get(genre);
  const key=groupKey(row);
  if(!models.has(key))models.set(key,[]);
  models.get(key).push(row);
 }
 const search=normalize(el('search').value).trim();
 return [...genres].sort(([a],[b])=>compareGenre(a,b)).map(([genre,models])=>{
  const section=text('li','','genre-section');
  const groups=text('ul','','equipment-groups');
  for(const [key,units] of models){
   const members=allGroups.get(key);
   const group=text('li','','equipment-group');
   const details=document.createElement('details');
   const summary=text('summary','','equipment-summary');
   const identity=text('span','','equipment-name');
   identity.append(text('strong',units[0].name||'名称未設定'));
   if(units[0].maker)identity.append(text('span',units[0].maker,'detail'));
   const label=text('span','','equipment-label');
   const photo=groupPhoto(members);
   if(photo)label.append(photoThumbnail(photo));
   const tags=[...new Set(members.flatMap(row=>tagsOf(row)))];
   for(const tag of tags)identity.append(text('span','#'+tag,'inventory-tag'));
   label.append(identity);
   summary.append(label,text('span',`${units.length} 台`,'equipment-count'));
   const records=text('ul','','equipment-units');
   records.append(...units.map(row=>renderRecord(row,false)));
   const add=text('button','同じ機材を追加');
   add.type='button';
   add.onclick=()=>openIncrease(units[0],key);
   const actions=text('div','','equipment-actions');
   const edit=text('button','共通情報を編集');
   edit.type='button';
   edit.onclick=()=>{
    const anchor=members.find(row=>row.manualPdfName)||members[0];
    openEditor(anchor,false,false,members);
   };
   actions.append(edit,add);
   details.append(summary,records,actions);
   details.open=state.openGroups.has(key)||units.some(row=>normalize(row.managementNumber)===search);
   summary.onclick=()=>{
    if(details.open)state.openGroups.delete(key);
    else state.openGroups.add(key);
   };
   group.append(details);
   groups.append(group);
  }
  section.append(text('h2',genre),groups);
  return section;
 });
}

let increase;
function openIncrease(source,key){
 increase={source,key,saving:false};
 el('increase-model').textContent=[source.name,source.maker,source.managementNumber].filter(Boolean).join(' ／ ');
 el('increase-count').value=1;
 el('increase-error').textContent='';
 el('increase-dialog').showModal();
 el('increase-count').select();
}

el('increase-close').onclick=()=>el('increase-dialog').close();
el('increase-dialog').addEventListener('cancel',event=>{if(increase.saving)event.preventDefault();});
el('increase-form').onsubmit=async event=>{
 event.preventDefault();
 if(increase.saving)return;
 const input=el('increase-count');
 const count=input.valueAsNumber;
 if(increase.count!==count){
  increase.count=count;
  increase.requestId=crypto.randomUUID();
 }
 const save=el('increase-save');
 const close=el('increase-close');
 increase.saving=input.disabled=save.disabled=close.disabled=true;
 el('increase-error').textContent='';
 try{
  const {records}=await request('/units/increase',{sourceId:increase.source.id,requestId:increase.requestId,count});
  const known=new Set(state.units.map(row=>row.id));
  state.units.push(...records.filter(row=>!known.has(row.id)));
  state.units.sort((a,b)=>a.managementNumber.localeCompare(b.managementNumber,'ja',{numeric:true}));
  state.openGroups.add(increase.key);
  el('increase-dialog').close();
  if(state.view!=='all')document.querySelector('[data-view="all"]').click();
  el('filter-condition').value='';
  el('tag-filter').value='';
  el('search').value='';
  render();
  if(records.length)focusRecord(records[0].id);
  const numbers=records.length===1?records[0].managementNumber:
   records.length?records[0].managementNumber+' 〜 '+records.at(-1).managementNumber:'';
  el('result-status').textContent+=` · ${records.length} 台追加しました${numbers?'（'+numbers+'）':''}。`;
 }catch(error){el('increase-error').textContent=error.message;}
 finally{increase.saving=input.disabled=save.disabled=close.disabled=false;}
};

function focusRecord(id){
 const button=[...el('records').querySelectorAll('.edit-button')].find(item=>item.dataset.recordId===id);
 const group=button?.closest('details');
 if(group)group.open=true;
 button?.focus({preventScroll:true});
 return button;
}

function renderRecord(row,rentals){
 const item=text('li','','row');
 const title=rentals?rentalName(row):row.name;
 const description=rentals
  ? `旧台帳 ${quantity(row.legacyQuantity===undefined?row.legacyQuantityAtImport:row.legacyQuantity)} ／ 公開 ${quantity(row.rentalQuantityAtImport)}`
  : [row.maker,row.legacyNumber&&`旧番号 ${row.legacyNumber}`].filter(Boolean).join(' · ');
 const identity=text('div','','row-identity');
 const info=text('div','','row-details');
 if(!rentals)info.append(text('span',row.managementNumber,'management-number'));
 info.append(text('strong',title),text('p',description,'detail'));
 if(!rentals)info.append(text('p',genreOf(row,false),'genre-label'));
 const reference=rentals?row.rentalReference:mappingFor(row)?.rentalReference;
 if(!rentals){
  const specs=[row.powerWatts!=null&&`${row.powerWatts} W`,row.ipAddress&&`IP ${row.ipAddress}`,row.serialNumber&&`S/N ${row.serialNumber}`].filter(Boolean);
  if(specs.length)info.append(text('p',specs.join(' · '),'detail'));
 }
 if(!rentals&&row.priceYen!=null)info.append(text('p','台帳価格 '+yen.format(row.priceYen),'detail'));
 if(!rentals&&row.rentalPriceYen!=null)info.append(text('p','台帳のレンタル料金 '+yen.format(row.rentalPriceYen),'detail'));
 if(rentals)for(const tag of tagsOf(row,true))info.append(text('span','#'+tag,'inventory-tag'));
 if(reference?.price)info.append(text('p','掲載料金 '+formatRentalPrice(reference.price),'detail'));
 const notes=rentals?row.reviewNote:row.notes;
 if(!rentals&&(row.manualUrl||row.manualPdfName))info.append(text('p','マニュアルあり','detail'));
 if(notes)info.append(text('p','備考 '+notes,'row-note'));
 identity.append(info);
 const status=text('div','', 'row-status');
 if(!rentals)status.append(text('span',conditions[row.condition]||conditions.unverified,'chip condition-'+(row.condition||'unverified')));
 status.append(text('span',reviewName(row.reviewStatus),row.reviewStatus==='pending_review'?'chip pending':'detail'));
 const button=text('button','編集');
 button.type='button';
 button.className='edit-button';
 button.dataset.recordId=row.id;
 button.setAttribute('aria-label',(rentals?title:row.managementNumber)+'を編集');
 button.onclick=()=>openEditor(row,rentals);
 item.onclick=event=>{
  if(event.target.closest('button')||window.getSelection()?.toString())return;
  button.focus({preventScroll:true});
  openEditor(row,rentals);
 };
 item.append(identity,status,button);
 return item;

}

async function load(){
 el('reload').disabled=true;
 el('result-status').textContent='台帳を読み込んでいます。';
 try{
  const {units,mappings,tagCatalog}=await request('/records');
  state.tagCatalog=tagCatalog??null;
  state.units=units.sort((a,b)=>a.managementNumber.localeCompare(b.managementNumber));
  state.mappings=mappings.sort((a,b)=>rentalName(a).localeCompare(rentalName(b),'ja'));
  state.mappingById=new Map(state.mappings.map(row=>[row.id,row]));
  refreshTagFilter();
  updateGenreFilter(state.view==='rental');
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

const sharedFields={
 'unit-name':'name','unit-maker':'maker',genre:'genre',price:'priceYen',
 'power-watts':'powerWatts','rental-price':'rentalPriceYen','manual-url':'manualUrl',
};

function renderTagEditor(rows,rentals){
 const inherited=[...new Set(rows.flatMap(row=>catalogTags(row,rentals)))];
 el('tag-details').hidden=rentals;
 el('tag-details').open=false;
 el('inherited-tags').textContent=inherited.length?'レンタル掲載品目のタグ '+inherited.map(tag=>'#'+tag).join(' '):
  (state.tagCatalog?'レンタルで使われているタグから選べます。':'レンタルのタグを読み込めません。');
 const choices=[...new Set([...(state.tagCatalog?.tags||[]),...rows.flatMap(row=>row.tags||[])])];
 el('tag-options').replaceChildren(...choices.map(tag=>{
  const label=text('label','','tag-option');
  const input=document.createElement('input');
  input.type='checkbox';
  const assigned=rows.filter(row=>row.tags?.includes(tag)).length;
  const available=state.tagCatalog?.tags.includes(tag);
  input.checked=assigned===rows.length;
  input.indeterminate=assigned>0&&assigned<rows.length;
  input.disabled=!available;
  input.onchange=()=>state.editing.tagChanges.set(tag,input.checked);
  label.append(input,document.createTextNode(tag));
  return label;
 }));
}

function openEditor(row,rentals,creating=false,members=null){
 const editing={row,rentals,creating,members,changed:new Set(),tagChanges:new Map(),legacyIds:new Set(row.legacyEquipmentIds||[])};
 state.editing=editing;
 el('remove-unit').hidden=rentals||creating||!!members;
 el('remove-confirmation').hidden=true;
 el('editor-title').textContent=members?'共通情報を編集':creating?'機材を追加':rentals?rentalName(row):row.name;
 const reason=row.reviewStatus==='pending_review'?reasons[row.reviewReason]:'';
 el('record-summary').textContent=members?`${row.name}の${members.length}台に、変更した項目を一括で反映します。`:creating?'管理番号は登録時に割り振られます。':rentals
  ? [`公開数量 ${quantity(row.rentalQuantityAtImport)}`,reason].filter(Boolean).join(' ／ ')
  : [row.managementNumber,row.legacyNumber&&`旧番号 ${row.legacyNumber}`,row.legacyStatus?`旧台帳の状態 ${row.legacyStatus}`:'',reason].filter(Boolean).join(' ／ ');
 el('unit-identity').hidden=rentals;
 el('new-category-field').hidden=!creating;
 el('new-category').value=el('category').value||'A';
 el('unit-name').required=!rentals;
 el('unit-name').value=row.name||'';
 el('unit-maker').value=row.maker||'';
 el('manual-details').hidden=rentals;
 el('manual-details').open=!rentals&&!!(row.manualUrl||row.manualPdfName);
 el('manual-url').value=row.manualUrl||'';
 updateManualLink();
 el('manual-file').value='';
 el('download-manual').disabled=false;
 updateManual();
 renderTagEditor(members||[row],rentals);
 for(const id of ['ip-field','serial-field','review-field','notes-field'])el(id).hidden=!!members;
 el('condition-field').hidden=rentals||!!members;
 el('rental-field').hidden=rentals||!!members;
 el('rental-price-field').hidden=rentals;
 el('rental-price').value=row.rentalPriceYen??'';
 el('legacy-field').hidden=!rentals;
 el('unit-details').hidden=rentals;
 const groupKeyForRow=!rentals&&!creating&&!members?groupKey(row):null;
 const groupHasPeers=groupKeyForRow&&state.units.some(unit=>unit.id!==row.id&&groupKey(unit)===groupKeyForRow);
 const photoSource=members?groupPhoto(members):row;
 const showPhotoEditor=!rentals&&!groupHasPeers;
 el('photo-details').hidden=!showPhotoEditor;
 el('photo-details').open=false;
 el('photo-title').textContent=members&&members.length>1?'共通の機材写真':'機材写真';
 el('rental-details').open=rentals||!!members;
 el('genre').value=row.genre||(creating?state.genre:'');
 el('genre').placeholder=!rentals&&genreOf(row,false)!=='未分類'?genreOf(row,false):'例：マイク';
 el('price').value=row.priceYen??'';
 el('power-watts').value=row.powerWatts??'';
 el('ip-address').value=row.ipAddress||'';
 el('serial-number').value=row.serialNumber||'';
 el('photo-file').value='';
 el('save').disabled=false;
 el('photo-status').textContent='';
 showPhoto(null);
 el('remove-photo').hidden=!(photoSource?.hasPhoto&&showPhotoEditor);
 el('condition').value=conditions[row.condition]?row.condition:'unverified';
 el('rental-item').replaceChildren(new Option('対応なし',''),...state.mappings.map(mapping=>new Option(rentalName(mapping),mapping.id)));
 el('rental-item').value=row.rentalItemId||'';
 showRentalDetails(rentals?row:mappingFor(row));
 el('review-status').value=row.reviewStatus==='matched'?'matched':'pending_review';
 el('notes').value=(rentals?row.reviewNote:row.notes)||'';
 el('edit-status').textContent='';
 el('legacy-search').value='';
 for(const [id,field] of Object.entries(sharedFields)){
  const input=el(id);
  if(id!=='genre'&&id!=='manual-url')input.placeholder='';
  if(id==='manual-url')input.placeholder='https://';
  if(members?.some(member=>(member[field]??'')!==(row[field]??''))){
   input.value='';
   input.placeholder='個体ごとに異なります';
  }
 }
 updateManualLink();
 if(rentals)renderLegacyChoices();
 el('editor').showModal();
 (creating?el('unit-name'):el('editor-title')).focus({preventScroll:true});
 if(showPhotoEditor&&photoSource?.hasPhoto)getPhoto(photoSource.id).then(jpeg=>{
  if(state.editing===editing&&editing.photoJpeg===undefined&&el('editor').open)showPhoto(jpeg);
 }).catch(()=>{
  if(state.editing===editing)el('photo-status').textContent='写真を読み込めませんでした。';
 });
}

function showPhoto(jpeg){
 const image=el('photo-preview');
 image.hidden=!jpeg;
 if(jpeg)image.src=photoUrl(jpeg);
 else image.removeAttribute('src');
}

async function encodePhoto(file){
 if(file.size>20*1024*1024)throw new Error('20 MB以下の画像を選んでください。');
 const url=URL.createObjectURL(file);
 try{
  const image=new Image();
  image.src=url;
  await image.decode();
  const scale=Math.min(1,480/Math.max(image.naturalWidth,image.naturalHeight));
  const canvas=document.createElement('canvas');
  canvas.width=Math.max(1,Math.round(image.naturalWidth*scale));
  canvas.height=Math.max(1,Math.round(image.naturalHeight*scale));
  const context=canvas.getContext('2d');
  context.fillStyle='#fff';
  context.fillRect(0,0,canvas.width,canvas.height);
  context.drawImage(image,0,0,canvas.width,canvas.height);
  for(const quality of [.82,.65,.45]){
   const jpeg=canvas.toDataURL('image/jpeg',quality).split(',')[1];
   if(jpeg&&jpeg.length<=160000)return jpeg;
  }
  throw new Error('画像を圧縮できませんでした。');
 }finally{URL.revokeObjectURL(url);}
}

el('photo-file').onchange=async()=>{
 const editing=state.editing;
 const file=el('photo-file').files[0];
 if(!file)return;
 editing.photoLoading=true;
 el('save').disabled=true;
 el('photo-status').textContent='写真を準備しています。';
 try{
  const jpeg=await encodePhoto(file);
  if(state.editing!==editing||el('photo-file').files[0]!==file)return;
  editing.photoJpeg=jpeg;
  showPhoto(jpeg);
  el('remove-photo').hidden=false;
  el('photo-status').textContent='';
 }catch(error){
  if(state.editing===editing&&el('photo-file').files[0]===file)
   el('photo-status').textContent=error instanceof DOMException?'読み込める形式の画像を選んでください。':error.message;
 }finally{
  if(state.editing===editing&&el('photo-file').files[0]===file){
   editing.photoLoading=false;
   el('save').disabled=false;
  }
 }
};
el('remove-photo').onclick=()=>{
 state.editing.photoJpeg=null;
 state.editing.photoLoading=false;
 el('photo-file').value='';
 el('photo-status').textContent='';
 el('save').disabled=state.saving;
 el('remove-photo').hidden=true;
 showPhoto(null);
};
el('rental-item').onchange=()=>showRentalDetails(state.mappingById.get(el('rental-item').value));

function updateManual(){
 const {row,removeManual}=state.editing;
 const file=el('manual-file').files[0];
 const saved=!removeManual&&row.manualPdfName;
 el('download-manual').hidden=!saved;
 el('remove-manual').hidden=!(saved||file);
 el('manual-status').textContent=file?file.name:saved|| (removeManual?'保存するとPDFが外れます。':'');
}

function updateManualLink(){
 const link=el('open-manual-url');
 let url;
 try{url=new URL(el('manual-url').value);}catch{}
 link.hidden=!url||!['https:','http:'].includes(url.protocol)||!!(url.username||url.password);
 if(link.hidden)link.removeAttribute('href');
 else link.href=url.href;
}

for(const id of Object.keys(sharedFields)){
 el(id).addEventListener('input',()=>state.editing?.changed.add(id));
}
el('manual-url').oninput=updateManualLink;
el('manual-file').onchange=updateManual;
el('remove-manual').onclick=()=>{
 el('manual-file').value='';
 state.editing.removeManual=true;
 updateManual();
};
el('download-manual').onclick=async()=>{
 const editing=state.editing;
 const button=el('download-manual');
 button.disabled=true;
 try{
  const {base64,name}=await request('/units/manual/'+encodeURIComponent(editing.row.id));
  if(state.editing!==editing||!el('editor').open)return;
  const bytes=Uint8Array.from(atob(base64),character=>character.charCodeAt(0));
  const url=URL.createObjectURL(new Blob([bytes],{type:'application/pdf'}));
  const link=document.createElement('a');
  link.href=url;
  link.download=name;
  link.click();
  setTimeout(()=>URL.revokeObjectURL(url),30000);
 }catch(error){
  if(state.editing===editing)el('manual-status').textContent=error.message;
 }finally{
  if(state.editing===editing)button.disabled=false;
 }
};

function encodeManual(file){
 if(file.size>4*1024*1024||!/\.pdf$/i.test(file.name))throw new Error('4 MB以下のPDFを選んでください。');
 return new Promise((resolve,reject)=>{
  const reader=new FileReader();
  reader.onload=()=>resolve({name:file.name,base64:reader.result.split(',')[1]});
  reader.onerror=()=>reject(new Error('PDFを読み込めませんでした。'));
  reader.readAsDataURL(file);
 });
}

el('new-category').replaceChildren(...[...el('category').options].filter(option=>option.value).map(option=>option.cloneNode(true)));
el('add-unit').onclick=()=>openEditor({id:'new-'+crypto.randomUUID(),version:0,reviewStatus:'matched'},false,true);

function setEditorBusy(busy){
 state.saving=busy;
 for(const id of ['save','close','dismiss-editor','remove-unit','confirm-removal','cancel-removal'])el(id).disabled=busy;
}

el('remove-unit').onclick=()=>{
 const {row,photoLoading}=state.editing;
 if(state.saving||photoLoading)return;
 el('remove-target').textContent=[row.managementNumber,row.name].join(' ／ ');
 el('remove-confirmation').hidden=false;
 el('cancel-removal').focus();
};
el('cancel-removal').onclick=()=>{
 el('remove-confirmation').hidden=true;
 el('remove-unit').focus();
};
el('confirm-removal').onclick=async()=>{
 if(state.saving||state.editing.photoLoading)return;
 const {row}=state.editing;
 setEditorBusy(true);
 el('edit-status').textContent='';
 try{
  await request('/units/remove',{id:row.id,version:row.version});
  state.units=state.units.filter(unit=>unit.id!==row.id);
  photos.delete(row.id);
  el('editor').close();
  updateGenreFilter(false);
  refreshTagFilter();
  render();
  el('search').focus({preventScroll:true});
  el('result-status').textContent+=` · ${row.managementNumber} を削除しました。`;
 }catch(error){el('edit-status').textContent=error.message;}
 finally{setEditorBusy(false);}
};

el('edit-form').onsubmit=async event=>{
 event.preventDefault();
 if(state.saving||state.editing.photoLoading)return;
 const {row,rentals,creating,members,changed,tagChanges,legacyIds,photoJpeg,removeManual}=state.editing;
 const body={id:row.id,version:row.version,reviewStatus:el('review-status').value,notes:el('notes').value};
 if(rentals)body.legacyEquipmentIds=[...legacyIds];
 else if(members){
  body.members=members.map(({id,version})=>({id,version}));
  body.photoJpeg=photoJpeg;
  body.condition=row.condition||'unverified';
  body.rentalItemId=null;
  for(const id of changed){
   const input=el(id);
   body[sharedFields[id]]=input.type==='number'?(input.value===''?null:input.valueAsNumber):input.value;
  }
 }else Object.assign(body,{condition:el('condition').value,rentalItemId:el('rental-item').value||null,
  name:el('unit-name').value,maker:el('unit-maker').value,manualUrl:el('manual-url').value,
  rentalPriceYen:el('rental-price').value===''?null:el('rental-price').valueAsNumber,
  powerWatts:el('power-watts').value===''?null:el('power-watts').valueAsNumber,
  ipAddress:el('ip-address').value,serialNumber:el('serial-number').value,
  genre:el('genre').value,priceYen:el('price').value===''?null:el('price').valueAsNumber,photoJpeg});
 if(!rentals&&tagChanges.size){
  const add=[],remove=[];
  for(const [tag,selected] of tagChanges)(selected?add:remove).push(tag);
  body.tagPatch={add,remove};
 }
 setEditorBusy(true);
 el('edit-status').textContent='';
 try{
  if(!rentals){
   const file=el('manual-file').files[0];
   if(file)body.manualPdf=await encodeManual(file);
   else if(removeManual)body.manualPdf=null;
  }
  if(creating)body.prefix=el('new-category').value;
  if(members){
   if(!changed.size&&!body.tagPatch&&body.manualPdf===undefined&&photoJpeg===undefined){el('editor').close();return;}
   const {records}=await request('/units/shared',body);
   const updates=new Map(records.map(record=>[record.id,record]));
   if(photoJpeg!==undefined)for(const record of records)photos.set(record.id,Promise.resolve(photoJpeg));
   state.units=state.units.map(unit=>updates.get(unit.id)||unit);
   const updated=updates.get(row.id);
   if(updated)state.openGroups.add(groupKey(updated));
   el('editor').close();
   updateGenreFilter(false);
   refreshTagFilter();
   render();
   if(!focusRecord(row.id))document.querySelector('nav [aria-pressed=true]')?.focus({preventScroll:true});
   el('result-status').textContent+=` · ${records.length} 台の共通情報を保存しました。`;
   return;
  }
  const path=rentals?'/mappings/update':creating?'/units/create':'/units/update';
  const {record}=await request(path,body);
  const records=rentals?state.mappings:state.units;
  const index=records.findIndex(item=>item.id===record.id);
  if(index<0){
   records.push(record);
   records.sort((a,b)=>a.managementNumber.localeCompare(b.managementNumber,'ja',{numeric:true}));
  }else records[index]=record;
  if(creating){
   document.querySelector('[data-view="all"]').click();
   el('search').value=record.managementNumber;
   el('category').value='';
   el('filter-condition').value='';
   el('tag-filter').value='';
   state.genre='';
  }
  if(rentals)state.mappingById.set(record.id,record);
  else if(photoJpeg!==undefined)photos.set(record.id,Promise.resolve(photoJpeg));
  el('editor').close();
  updateGenreFilter(rentals);
  refreshTagFilter();
  render();
  if(!focusRecord(record.id))document.querySelector('nav [aria-pressed=true]')?.focus({preventScroll:true});
  el('result-status').textContent+=creating?` · ${record.managementNumber} を登録しました。`:' · 保存しました。';
 }catch(error){el('edit-status').textContent=error.message;}
 finally{setEditorBusy(false);}
};
el('editor').addEventListener('cancel',event=>{if(state.saving)event.preventDefault();});
el('close').onclick=()=>el('editor').close();
el('dismiss-editor').onclick=()=>el('editor').close();
el('condition').replaceChildren(...Object.entries(conditions).map(([value,label])=>new Option(label,value)));
el('filter-condition').append(...Object.entries(conditions).map(([value,label])=>new Option(label,value)));
el('legacy-search').oninput=renderLegacyChoices;
el('search').oninput=render;
el('search').onkeydown=event=>{
 if(event.key!=='Enter'||event.isComposing)return;
 const query=normalize(el('search').value).trim();
 const row=state.visibleRows.find(item=>item.managementNumber&&normalize(item.managementNumber)===query)
  ||(state.visibleRows.length===1?state.visibleRows[0]:null);
 if(row)focusRecord(row.id)?.click();
};
el('clear-search').onclick=()=>{
 el('search').value='';
 render();
 el('search').focus();
};
el('mapping-status').onchange=render;
el('category').onchange=render;
el('tag-filter').onchange=render;
el('filter-condition').onchange=render;
el('reload').onclick=load;
document.querySelectorAll('[data-view]').forEach(button=>{
 button.onclick=()=>{
  state.view=button.dataset.view;
  updateGenreFilter(state.view==='rental');
  document.querySelectorAll('[data-view]').forEach(tab=>tab.setAttribute('aria-pressed',String(tab===button)));
  render();
 };
});
setupSession(()=>{
 el('workspace').hidden=false;
 load();
},()=>el('editor').open||el('increase-dialog').open,{profileApi:()=>request('/me')});
