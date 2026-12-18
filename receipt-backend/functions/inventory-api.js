'use strict';
const {hasAdminRole}=require('./receipt-api');
const origin='https://app.urakatabu.com';
const statuses=new Set(['unverified','available','loaned','inspection','repair','retired','missing']);
const validId=value=>typeof value==='string'&&/^[A-Za-z0-9_-]{1,100}$/.test(value);
const cleanText=(value,max)=>typeof value==='string'&&value.trim().length<=max;
function fail(status,message){throw Object.assign(new Error(message),{status});}

function view(snapshot,keys){
 const data=snapshot.data();
 const record={id:snapshot.id,version:data.version??0};
 for(const key of keys)if(data[key]!==undefined)record[key]=data[key];
 return record;
}
const unitKeys=['managementNumber','legacyNumber','legacyEquipmentId','legacyUnitIndex','name','maker','legacyStatus',
 'condition','notes','reviewStatus','reviewReason','rentalItemId','physicalVerificationStatus'];
const mappingKeys=['rentalItemId','rentalModel','rentalCategory','rentalQuantityAtImport','legacyQuantityAtImport',
 'legacyEquipmentIds','legacyQuantity','reviewStatus','reviewReason','reviewNote'];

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
   if(req.method==='GET'&&req.path==='/records'){
    const [units,mappings]=await Promise.all([
     db.collection('equipmentUnits').limit(1001).get(),
     db.collection('equipmentRentalMappings').limit(1001).get(),
    ]);
    if(units.size>1000||mappings.size>1000)fail(503,'一覧の件数が上限を超えています。');
    res.json({units:units.docs.map(s=>view(s,unitKeys)),mappings:mappings.docs.map(s=>view(s,mappingKeys))});
    return;
   }
   const unit=req.path==='/units/update';
   if(req.method!=='POST'||(!unit&&req.path!=='/mappings/update'))fail(404,'操作が見つかりません。');
   const body=req.body;
   if(!body||!validId(body.id)||!Number.isSafeInteger(body.version)||body.version<0||
     !['pending_review','matched'].includes(body.reviewStatus)||!cleanText(body.notes,1000))fail(400,'入力内容を確認してください。');
   if(unit&&(!statuses.has(body.condition)||(body.rentalItemId!==null&&!validId(body.rentalItemId))))
    fail(400,'機材の状態とレンタル品目を確認してください。');
   if(!unit&&(!Array.isArray(body.legacyEquipmentIds)||body.legacyEquipmentIds.length>30||
     !body.legacyEquipmentIds.every(validId)))fail(400,'旧台帳の機材を確認してください。');
   const ref=db.doc((unit?'equipmentUnits/':'equipmentRentalMappings/')+body.id);
   const record=await db.runTransaction(async transaction=>{
    const snapshot=await transaction.get(ref);
    if(!snapshot.exists)fail(404,'台帳の記録が見つかりません。');
    if((snapshot.get('version')??0)!==body.version)fail(409,'別の画面で更新されました。一覧を更新してからやり直してください。');
    const changes={reviewStatus:body.reviewStatus,version:body.version+1,updatedBy:profile.id,updatedAt:Timestamp.now()};
    if(unit){
     if(body.rentalItemId&&!(await transaction.get(db.doc('equipmentRentalMappings/'+body.rentalItemId))).exists)
      fail(400,'レンタル品目が見つかりません。');
     Object.assign(changes,{condition:body.condition,notes:body.notes.trim(),rentalItemId:body.rentalItemId});
    }else{
     const ids=[...new Set(body.legacyEquipmentIds)];
     const rows=ids.length?await transaction.getAll(...ids.map(id=>db.doc('equipments/'+id))):[];
     if(rows.some(row=>!row.exists))fail(400,'旧台帳の機材が見つかりません。');
     const quantities=rows.map(row=>row.get('quantity'));
     Object.assign(changes,{legacyEquipmentIds:ids,reviewNote:body.notes.trim(),
      legacyQuantity:rows.length&&quantities.every(Number.isSafeInteger)?quantities.reduce((sum,count)=>sum+count,0):null});
    }
    transaction.update(ref,changes);
    const keys=unit?unitKeys:mappingKeys;
    const response=view(snapshot,keys);
    for(const key of ['version',...keys])if(changes[key]!==undefined)response[key]=changes[key];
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
