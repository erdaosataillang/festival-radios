'use strict';
const prefixes=new Set(['A','I','C','L','V','P']);
const maxPdfSize=4*1024*1024;
const pdfChunkSize=700000;
const modelKey=value=>value.normalize('NFKC').trim().replace(/\s+/g,' ').toLowerCase();
const {isIP}=require('node:net');
const {rentalTags}=require('./rental-tags');
const {hasAdminRole}=require('./receipt-api');
const origin='https://app.urakatabu.com';
const statuses=new Set(['unverified','available','loaned','inspection','repair','retired','missing']);
const validId=value=>typeof value==='string'&&/^[A-Za-z0-9_-]{1,100}$/.test(value);
const cleanText=(value,max)=>typeof value==='string'&&value.trim().length<=max;
function fail(status,message){throw Object.assign(new Error(message),{status});}

function view(snapshot,keys){
 const data=snapshot.data();
 const record={id:snapshot.id,version:data?.version??0};
 for(const key of keys)if(data?.[key]!==undefined)record[key]=data[key];
 if(keys===unitKeys){
  record.hasPhoto=data?.hasPhoto===true;
  record.hasSharedPhoto=!!data?.photoSharedId;
 }
 return record;
}
const unitKeys=['managementNumber','legacyNumber','legacyEquipmentId','legacyUnitIndex','name','maker','legacyStatus',
 'condition','notes','reviewStatus','reviewReason','rentalItemId','physicalVerificationStatus','genre','tags','priceYen','rentalPriceYen','powerWatts','ipAddress','serialNumber','manualUrl','manualPdfName','manualPdfParts'];
const mappingKeys=['rentalItemId','rentalModel','rentalCategory','rentalQuantityAtImport','legacyQuantityAtImport',
 'legacyEquipmentIds','legacyQuantity','reviewStatus','reviewReason','reviewNote','rentalReference'];

function validPhoto(value){
 if(value===null)return true;
 if(typeof value!=='string'||value.length>160000||!(/^[A-Za-z0-9+/]+={0,2}$/).test(value))return false;
 const bytes=Buffer.from(value,'base64');
 return bytes.length>=4&&bytes[0]===255&&bytes[1]===216&&bytes[2]===255&&
  bytes[bytes.length-2]===255&&bytes[bytes.length-1]===217;
}

async function increaseUnits(db,Timestamp,profile,body){
 if(!body||!validId(body.sourceId)||!validId(body.requestId)||!Number.isInteger(body.count)||body.count<1||body.count>30)
  fail(400,'追加する台数を1〜30台で指定してください。');
 const units=db.collection('equipmentUnits');
 const batch=db.doc('equipmentUnitAdditions/'+body.requestId);
 return db.runTransaction(async transaction=>{
  const previous=await transaction.get(batch);
  if(previous.exists){
   if(previous.get('createdBy')!==profile.id||previous.get('sourceId')!==body.sourceId||
      previous.get('count')!==body.count)fail(409,'追加内容を確認してやり直してください。');
   const snapshots=await transaction.getAll(...previous.get('ids').map(id=>units.doc(id)));
   return snapshots.filter(snapshot=>snapshot.exists&&!snapshot.get('archivedAt')).map(snapshot=>view(snapshot,unitKeys));
  }
  const source=await transaction.get(units.doc(body.sourceId));
  if(!source.exists||source.get('archivedAt'))fail(404,'元の機材が見つかりません。');
  const match=source.get('managementNumber')?.match(/^([AICLVP])-(\d+)-\d+$/);
  if(!match)fail(400,'元の機材の管理番号を確認してください。');
  const [,prefix,group]=match;
  const stem=prefix+'-'+group+'-';
  const counter=db.doc('equipmentUnitSequences/'+prefix);
  const [sequence,existing]=await Promise.all([
   transaction.get(counter),
   transaction.get(units.orderBy('managementNumber').startAt(stem).endAt(stem+'\uf8ff').select('managementNumber')),
  ]);
  const lastIndex=Math.max(0,...existing.docs.map(doc=>Number(doc.get('managementNumber').slice(stem.length)))
   .filter(Number.isSafeInteger));
  const now=Timestamp.now();
  const common={condition:'unverified',reviewStatus:source.get('reviewStatus')||'matched',version:1,
   createdAt:now,updatedAt:now,createdBy:profile.id,updatedBy:profile.id,hasPhoto:false,notes:''};
  for(const key of ['name','maker','genre','tags','priceYen','rentalPriceYen','powerWatts','rentalItemId','manualUrl','reviewReason']){
   const value=source.get(key);
   if(value!==undefined)common[key]=value;
  }
  if(source.get('photoSharedId'))Object.assign(common,{photoSharedId:source.get('photoSharedId'),hasPhoto:true});
  if(source.get('manualPdfSharedId'))for(const key of ['manualPdfSharedId','manualPdfName','manualPdfParts'])common[key]=source.get(key);
  const records=[];
  for(let offset=1;offset<=body.count;offset++){
   const ref=units.doc();
   const record={...common,managementNumber:stem+(lastIndex+offset)};
   transaction.create(ref,record);
   records.push(view({id:ref.id,data:()=>record},unitKeys));
  }
  transaction.set(counter,{lastGroup:Math.max(Number(group),sequence.get('lastGroup')||0)});
  transaction.create(batch,{createdBy:profile.id,sourceId:body.sourceId,count:body.count,createdAt:now,ids:records.map(row=>row.id)});
  return records;
 });
}

function applyTags(existing,patch){
 const tags=new Set(Array.isArray(existing)?existing:[]);
 for(const tag of patch.remove)tags.delete(tag);
 for(const tag of patch.add)tags.add(tag);
 return [...tags];
}

function createInventoryHandler({auth,db,Timestamp}){
 async function identity(req){
  const token=req.get('authorization')?.match(/^Bearer (\S+)$/i)?.[1];
  if(!token)fail(401,'裏方アカウントでログインしてください。');
  let claims;
  try{claims=await auth.verifyIdToken(token,true);}
  catch{fail(401,'ログインをやり直してください。');}
  if(claims.line!==true||claims.registered!==true)fail(403,'管理者権限が必要です。');
  const user=(await db.doc('users/'+claims.uid).get()).data();
  if(!user||user.disabled===true||user.active===false||!(hasAdminRole(user.role)||hasAdminRole(user.roll)))
   fail(403,'管理者権限が必要です。');
  return {id:claims.uid,name:user.name||'管理者',icon:typeof user.icon==='string'?user.icon:null};
 }
 return async(req,res)=>{
  res.set('Cache-Control','no-store');
  if(req.get('origin')===origin){
   res.set('Access-Control-Allow-Origin',origin);
   res.set('Vary','Origin');
   res.set('Access-Control-Allow-Headers','Content-Type, Authorization');
   res.set('Access-Control-Allow-Methods','GET, POST, OPTIONS');
  }
  try{
   if(req.get('origin')&&req.get('origin')!==origin)fail(403,'許可されていない接続元です。');
   if(req.method==='OPTIONS'){res.status(204).send('');return;}
   const profile=await identity(req);
   if(req.method==='GET'&&req.path==='/me'){res.json({profile});return;}
   const photoId=req.path.match(/^\/units\/photo\/([A-Za-z0-9_-]{1,100})$/)?.[1];
   if(req.method==='GET'&&photoId){
    const snapshot=await db.doc('equipmentUnits/'+photoId).get();
    if(!snapshot.exists||snapshot.get('archivedAt'))fail(404,'台帳の記録が見つかりません。');
    const sharedId=snapshot.get('photoSharedId');
    const photo=sharedId?await db.doc('equipmentSharedPhotos/'+sharedId).get():snapshot;
    res.json({photoJpeg:photo.get('photoJpeg')??null});return;
   }
   const manualId=req.path.match(/^\/units\/manual\/([A-Za-z0-9_-]{1,100})$/)?.[1];
   if(req.method==='GET'&&manualId){
    const ref=db.doc('equipmentUnits/'+manualId);
    const result=await db.runTransaction(async transaction=>{
     const snapshot=await transaction.get(ref);
     const count=snapshot.get('manualPdfParts');
     if(!count||snapshot.get('archivedAt'))fail(404,'PDFが登録されていません。');
     const sharedId=snapshot.get('manualPdfSharedId');
     const collection=sharedId?db.doc('equipmentSharedManuals/'+sharedId).collection('parts'):ref.collection('manualPdf');
     const parts=await transaction.getAll(...Array.from({length:count},(_,index)=>collection.doc(String(index))));
     if(parts.some(part=>!part.exists))fail(503,'PDFを読み込めませんでした。');
     return {name:snapshot.get('manualPdfName'),base64:parts.map(part=>part.get('base64')).join('')};
    },{readOnly:true});
    res.json(result);return;
   }
   if(req.method==='GET'&&req.path==='/records'){
    const [units,mappings,tagCatalog]=await Promise.all([
     db.collection('equipmentUnits').select(...unitKeys,'version','hasPhoto','photoSharedId','archivedAt').get(),
     db.collection('equipmentRentalMappings').limit(1001).get(),
     rentalTags(),
    ]);
    const active=units.docs.filter(snapshot=>!snapshot.get('archivedAt'));
    if(active.length>1000||mappings.size>1000)fail(503,'一覧の件数が上限を超えています。');
    res.json({units:active.map(s=>view(s,unitKeys)),mappings:mappings.docs.map(s=>view(s,mappingKeys)),tagCatalog});
    return;
   }
   if(req.method==='POST'&&req.path==='/units/remove'){
    const {id,version}=req.body??{};
    if(!validId(id)||!Number.isSafeInteger(version)||version<0)fail(400,'削除する機材を確認してください。');
    const ref=db.doc('equipmentUnits/'+id);
    await db.runTransaction(async transaction=>{
     const snapshot=await transaction.get(ref);
     if(!snapshot.exists)fail(404,'台帳の記録が見つかりません。');
     if(snapshot.get('archivedAt'))return;
     if((snapshot.get('version')??0)!==version)fail(409,'機材が更新されました。一覧を更新してからやり直してください。');
     transaction.update(ref,{archivedAt:Timestamp.now(),archivedBy:profile.id,version:version+1});
    });
    res.json({id});return;
   }
   if(req.method==='POST'&&req.path==='/units/increase'){
    res.json({records:await increaseUnits(db,Timestamp,profile,req.body)});return;
   }
   const creating=req.path==='/units/create';
   const shared=req.path==='/units/shared';
   const unit=creating||shared||req.path==='/units/update';
   if(req.method!=='POST'||(!unit&&req.path!=='/mappings/update'))fail(404,'操作が見つかりません。');
   const body=req.body;
   if(!body||!validId(body.id)||!Number.isSafeInteger(body.version)||body.version<0||
     !['pending_review','matched'].includes(body.reviewStatus)||!cleanText(body.notes,1000))fail(400,'入力内容を確認してください。');
   if(unit&&(!statuses.has(body.condition)||(body.rentalItemId!==null&&!validId(body.rentalItemId))))
    fail(400,'機材の状態とレンタル品目を確認してください。');
   if(unit&&((body.genre!==undefined&&!cleanText(body.genre,60))||
     (body.priceYen!==undefined&&body.priceYen!==null&&(!Number.isSafeInteger(body.priceYen)||body.priceYen<0||body.priceYen>100000000))||
     (body.photoJpeg!==undefined&&!validPhoto(body.photoJpeg))))fail(400,'ジャンル、価格、写真の形式を確認してください。');
   if(!unit&&(!Array.isArray(body.legacyEquipmentIds)||body.legacyEquipmentIds.length>30||
     !body.legacyEquipmentIds.every(validId)))fail(400,'旧台帳の機材を確認してください。');
   if(creating&&!prefixes.has(body.prefix))fail(400,'機材の分類を選んでください。');
   if(unit&&((creating||body.name!==undefined)&&(!cleanText(body.name,120)||!body.name.trim())||
     (creating||body.maker!==undefined)&&!cleanText(body.maker,100)))fail(400,'機材名とメーカーを確認してください。');
   if(unit&&body.rentalPriceYen!==undefined&&body.rentalPriceYen!==null&&
      (!Number.isSafeInteger(body.rentalPriceYen)||body.rentalPriceYen<0||body.rentalPriceYen>100000000))
    fail(400,'台帳のレンタル料金を確認してください。');
   if(unit&&body.powerWatts!==undefined&&body.powerWatts!==null&&
      (!Number.isFinite(body.powerWatts)||body.powerWatts<0||body.powerWatts>1000000))
    fail(400,'消費電力を0〜1,000,000 Wで入力してください。');
   if(unit&&body.ipAddress!==undefined&&(!cleanText(body.ipAddress,45)||
      (body.ipAddress.trim()&&!isIP(body.ipAddress.trim()))))
    fail(400,'IPアドレスをIPv4またはIPv6形式で入力してください。');
   if(unit&&body.serialNumber!==undefined&&!cleanText(body.serialNumber,120))
    fail(400,'シリアルナンバーは120文字までです。');
   const tagPatch=unit?body.tagPatch:undefined;
   if(tagPatch!==undefined){
    const validTags=tags=>Array.isArray(tags)&&tags.length<=100&&
     tags.every(tag=>typeof tag==='string'&&tag.length>0&&tag.length<=80)&&new Set(tags).size===tags.length;
    if(!tagPatch||!validTags(tagPatch.add)||!validTags(tagPatch.remove)||
       tagPatch.add.some(tag=>tagPatch.remove.includes(tag)))fail(400,'機材タグを確認してください。');
    if(tagPatch.add.length){
     const catalog=await rentalTags();
     if(!catalog)fail(503,'レンタルのタグを読み込めません。時間をおいてやり直してください。');
     const available=new Set(catalog.tags);
     if(tagPatch.add.some(tag=>!available.has(tag)))fail(400,'レンタルに登録されているタグを選んでください。');
    }
   }
   let manualUrl;
   if(unit&&body.manualUrl!==undefined){
    if(!cleanText(body.manualUrl,2048))fail(400,'マニュアルのURLを確認してください。');
    manualUrl=body.manualUrl.trim();
    if(manualUrl){
     let url;
     try{url=new URL(manualUrl);}catch{fail(400,'マニュアルのURLを確認してください。');}
     if(!['https:','http:'].includes(url.protocol)||url.username||url.password)fail(400,'マニュアルにはHTTPまたはHTTPSのURLを入力してください。');
     manualUrl=url.href;
    }
   }
   const pdf=unit?body.manualPdf:undefined;
   if(pdf!==undefined&&pdf!==null){
    if(!cleanText(pdf.name,180)||!pdf.name.trim()||!/\.pdf$/i.test(pdf.name)||
       typeof pdf.base64!=='string'||pdf.base64.length>Math.ceil(maxPdfSize/3)*4||
       !/^[A-Za-z0-9+/]+={0,2}$/.test(pdf.base64))fail(400,'4 MB以下のPDFを選んでください。');
    const bytes=Buffer.from(pdf.base64,'base64');
    if(bytes.length>maxPdfSize||bytes.subarray(0,5).toString()!=='%PDF-'||
       !bytes.subarray(-1024).includes('%%EOF'))fail(400,'PDFファイルの形式を確認してください。');
   }
   const chunks=pdf?.base64.match(new RegExp(`.{1,${pdfChunkSize}}`,'g'))??[];
   if(shared){
    const members=body.members;
    if(!Array.isArray(members)||members.length<1||members.length>400||
       members.some(member=>!validId(member?.id)||!Number.isSafeInteger(member.version)||member.version<0)||
       new Set(members.map(member=>member.id)).size!==members.length||
       !members.some(member=>member.id===body.id))fail(400,'一括編集する機材を確認してください。');
    const photo=body.photoJpeg?db.collection('equipmentSharedPhotos').doc():null;
    const manual=chunks.length?db.collection('equipmentSharedManuals').doc():null;
    const records=await db.runTransaction(async transaction=>{
     const units=db.collection('equipmentUnits');
     const [listing,snapshots]=await Promise.all([
      transaction.get(units.select('name','maker','genre','rentalItemId','archivedAt')),
      transaction.getAll(...members.map(member=>units.doc(member.id))),
     ]);
     if(snapshots.some((snapshot,index)=>!snapshot.exists||snapshot.get('archivedAt')||(snapshot.get('version')??0)!==members[index].version))
      fail(409,'機材が更新されました。一覧を更新してからやり直してください。');
     const anchor=snapshots.find(snapshot=>snapshot.id===body.id);
     const name=modelKey(anchor.get('name')||'');
     const maker=modelKey(anchor.get('maker')||'');
     const candidates=listing.docs.filter(snapshot=>!snapshot.get('archivedAt')&&modelKey(snapshot.get('name')||'')===name&&
      modelKey(snapshot.get('maker')||'')===maker&&(name||snapshot.id===anchor.id));
     const mappingIds=[...new Set([...candidates,anchor].map(snapshot=>snapshot.get('rentalItemId')).filter(validId))];
     const mappings=mappingIds.length?await transaction.getAll(...mappingIds.map(id=>db.doc('equipmentRentalMappings/'+id))):[];
     const categories=new Map(mappings.map(mapping=>[mapping.id,mapping.get('rentalCategory')]));
     const genre=snapshot=>(snapshot.get('genre')||categories.get(snapshot.get('rentalItemId')))?.trim()||'未分類';
     const expected=new Set(candidates.filter(snapshot=>genre(snapshot)===genre(anchor)).map(snapshot=>snapshot.id));
     if(expected.size!==members.length||members.some(member=>!expected.has(member.id)))
      fail(409,'機材のグループが変わりました。一覧を更新してからやり直してください。');
     const changes={updatedBy:profile.id,updatedAt:Timestamp.now()};
     for(const key of ['name','maker','genre'])if(body[key]!==undefined)changes[key]=body[key].trim()||(key==='genre'?null:'');
     for(const key of ['priceYen','rentalPriceYen','powerWatts'])if(body[key]!==undefined)changes[key]=body[key];
     if(manualUrl!==undefined)changes.manualUrl=manualUrl||null;
     if(pdf!==undefined)Object.assign(changes,{manualPdfName:pdf?.name.trim()??null,manualPdfParts:chunks.length,manualPdfSharedId:manual?.id??null});
     if(body.photoJpeg!==undefined){
      Object.assign(changes,{photoJpeg:null,photoSharedId:photo?.id??null,hasPhoto:!!photo});
      if(photo)transaction.create(photo,{photoJpeg:body.photoJpeg,createdAt:changes.updatedAt});
     }
     if(manual){
      transaction.create(manual,{createdAt:changes.updatedAt,createdBy:profile.id});
      for(const [index,base64] of chunks.entries())transaction.create(manual.collection('parts').doc(String(index)),{base64});
     }
     return snapshots.map((snapshot,index)=>{
      const version=members[index].version+1;
      const unitChanges={...changes,version};
      if(tagPatch)unitChanges.tags=applyTags(snapshot.get('tags'),tagPatch);
      transaction.update(snapshot.ref,unitChanges);
      const record=view(snapshot,unitKeys);
      for(const key of unitKeys)if(unitChanges[key]!==undefined)record[key]=unitChanges[key];
      if(body.photoJpeg!==undefined)Object.assign(record,{hasPhoto:!!photo,hasSharedPhoto:!!photo});
      return {...record,version};
     });
    });
    res.json({records});return;
   }
   const ref=db.doc((unit?'equipmentUnits/':'equipmentRentalMappings/')+body.id);
   const record=await db.runTransaction(async transaction=>{
    const snapshot=await transaction.get(ref);
    if(unit&&snapshot.get('archivedAt'))fail(404,'台帳の記録が見つかりません。');
    if(creating&&snapshot.exists){
     if(snapshot.get('createdBy')!==profile.id)fail(409,'登録をやり直してください。');
     return view(snapshot,unitKeys);
    }
    if(!creating&&!snapshot.exists)fail(404,'台帳の記録が見つかりません。');
    if(!creating&&(snapshot.get('version')??0)!==body.version)fail(409,'別の画面で更新されました。一覧を更新してからやり直してください。');
    const changes={reviewStatus:body.reviewStatus,version:body.version+1,updatedBy:profile.id,updatedAt:Timestamp.now()};
    let serial;
    if(creating){
     const counter=db.doc('equipmentUnitSequences/'+body.prefix);
     const [sequence,existing]=await Promise.all([transaction.get(counter),
      transaction.get(db.collection('equipmentUnits').orderBy('managementNumber')
       .startAt(body.prefix+'-').endAt(body.prefix+'-\uf8ff').select('managementNumber','name','maker'))]);
     const assigned=existing.docs.map(doc=>{
      const [,group,index]=doc.get('managementNumber').split('-').map(Number);
      return {group,index,doc};
     }).filter(item=>Number.isSafeInteger(item.group)&&Number.isSafeInteger(item.index));
     const matching=assigned.filter(({doc})=>modelKey(doc.get('name')||'')===modelKey(body.name)&&
      modelKey(doc.get('maker')||'')===modelKey(body.maker));
     const existingGroup=matching[0]?.group;
     const group=existingGroup??Math.max(sequence.get('lastGroup')||0,...assigned.map(item=>item.group))+1;
     const index=Math.max(0,...assigned.filter(item=>item.group===group).map(item=>item.index))+1;
     serial={counter,lastGroup:Math.max(group,sequence.get('lastGroup')||0)};
     Object.assign(changes,{managementNumber:`${body.prefix}-${String(group).padStart(3,'0')}-${index}`,
      name:body.name.trim(),maker:body.maker.trim(),createdBy:profile.id,createdAt:changes.updatedAt});
    }
    if(unit){
     if(body.rentalItemId&&!(await transaction.get(db.doc('equipmentRentalMappings/'+body.rentalItemId))).exists)
      fail(400,'レンタル品目が見つかりません。');
     Object.assign(changes,{condition:body.condition,notes:body.notes.trim(),rentalItemId:body.rentalItemId});
     if(body.name!==undefined)changes.name=body.name.trim();
     if(body.maker!==undefined)changes.maker=body.maker.trim();
     if(body.genre!==undefined)changes.genre=body.genre.trim()||null;
     if(tagPatch)changes.tags=applyTags(snapshot.get('tags'),tagPatch);
     if(body.priceYen!==undefined)changes.priceYen=body.priceYen;
     if(body.rentalPriceYen!==undefined)changes.rentalPriceYen=body.rentalPriceYen;
     if(body.powerWatts!==undefined)changes.powerWatts=body.powerWatts;
     if(body.ipAddress!==undefined)changes.ipAddress=body.ipAddress.trim()||null;
     if(body.serialNumber!==undefined)changes.serialNumber=body.serialNumber.trim()||null;
     if(body.photoJpeg!==undefined)Object.assign(changes,{photoJpeg:body.photoJpeg,photoSharedId:null,hasPhoto:body.photoJpeg!==null});
    }else{
     const ids=[...new Set(body.legacyEquipmentIds)];
     const rows=ids.length?await transaction.getAll(...ids.map(id=>db.doc('equipments/'+id))):[];
     if(rows.some(row=>!row.exists))fail(400,'旧台帳の機材が見つかりません。');
     const quantities=rows.map(row=>row.get('quantity'));
     Object.assign(changes,{legacyEquipmentIds:ids,reviewNote:body.notes.trim(),
      legacyQuantity:rows.length&&quantities.every(Number.isSafeInteger)?quantities.reduce((sum,count)=>sum+count,0):null});
    }
    if(manualUrl!==undefined)changes.manualUrl=manualUrl||null;
    if(pdf!==undefined){
     const parts=ref.collection('manualPdf');
     for(let index=0;index<chunks.length;index++)transaction.set(parts.doc(String(index)),{base64:chunks[index]});
     for(let index=chunks.length;index<(snapshot.get('manualPdfParts')||0);index++)transaction.delete(parts.doc(String(index)));
     Object.assign(changes,{manualPdfName:pdf?.name.trim()??null,manualPdfParts:chunks.length,manualPdfSharedId:null});
    }
    if(creating){
     transaction.set(serial.counter,{lastGroup:serial.lastGroup});
     transaction.create(ref,changes);
    }else transaction.update(ref,changes);
    const keys=unit?unitKeys:mappingKeys;
    const response=view(snapshot,keys);
    for(const key of ['version',...keys])if(changes[key]!==undefined)response[key]=changes[key];
    if(unit&&body.photoJpeg!==undefined)Object.assign(response,{hasPhoto:changes.hasPhoto,hasSharedPhoto:false});
    return response;
   });
   res.json({record});
  }catch(error){
   if(!error.status)console.error('Inventory API failed',{code:error.code});
   res.status(error.status||503).json({error:error.status?error.message:'サーバーに接続できませんでした。'});
  }
 };
}
module.exports={createInventoryHandler};
