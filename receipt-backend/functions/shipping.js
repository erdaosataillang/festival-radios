'use strict';
function validateShipment(value,fail){
 const text=(key,max,required=false)=>{
  const v=value?.[key];
  if(typeof v!=='string'||v.length>max||(required&&!v.trim()))fail(400,'出荷情報を確認してください。');
  return v.trim();
 };
 const recordType=value?.recordType??'shipment';
 if(!['shipment','contents'].includes(recordType))fail(400,'データの種類を確認してください。');
 const data={recordType};
 for(const [key,max] of [['site',100],['labelDate',10]]){
  const v=value[key]??'';
  if(typeof v!=='string'||v.length>max)fail(400,'現場名・使用日を確認してください。');
  data[key]=v.trim();
 }
 if(data.labelDate&&!/^\d{4}-\d{2}-\d{2}$/.test(data.labelDate))fail(400,'使用日を確認してください。');
 for(const [key,max,required] of [['title',100,true],['recipient',120,true],['postal',12],['address',400,true],['phone',30],['sender',200],['senderAddress',400],['date',10],['tracking',100],['note',500]])
  data[key]=text(key,max,required&&!(recordType==='contents'&&['recipient','address'].includes(key)));
 if(data.date&&!/^\d{4}-\d{2}-\d{2}$/.test(data.date))fail(400,'出荷日を確認してください。');
 if(!['preparing','ready','shipped','delivered'].includes(value.status))fail(400,'出荷状況を確認してください。');
 data.status=value.status;
 if(!Array.isArray(value.items)||!value.items.length||value.items.length>100)fail(400,'内容物を1〜100行で登録してください。');
 const boxes=value.boxes??[...new Set(value.items.map(item=>item?.box))].map(id=>({id,name:'箱 '+id}));
 if(!Array.isArray(boxes)||!boxes.length||boxes.length>100)fail(400,'箱は1〜100個で登録してください。');
 const boxIds=new Set();
 data.boxes=boxes.map(box=>{
  if(!box||!Number.isInteger(box.id)||box.id<1||box.id>100||boxIds.has(box.id)||typeof box.name!=='string'||!box.name.trim()||box.name.length>60)fail(400,'箱の名前を確認してください。');
  boxIds.add(box.id);return {id:box.id,name:box.name.trim()};
 });
 data.items=value.items.map(item=>{
  if(!item||typeof item.name!=='string'||!item.name.trim()||item.name.length>100||
   typeof item.note!=='string'||item.note.length>200||
   !Number.isInteger(item.quantity)||item.quantity<1||item.quantity>99999||
   !Number.isInteger(item.box)||!boxIds.has(item.box))fail(400,'内容物の名前・数量・箱番号を確認してください。');
  return {name:item.name.trim(),quantity:item.quantity,box:item.box,note:item.note.trim(),packed:item.packed===true};
 });
 return data;
}
async function handleShipping({req,res,body,db,user,Timestamp,now,fail}){
 const records=db.collection('shippingUsers').doc(user.uid).collection('shipments');
 if(req.path==='/shipping/shipments'&&req.method==='GET'){
  const result=await records.orderBy('updatedAt','desc').limit(100).get();
  res.json({shipments:result.docs.map(doc=>({id:doc.id,...doc.data(),updatedAt:doc.get('updatedAt').toMillis()}))});return true;
 }
 const match=req.path.match(/^\/shipping\/shipments\/([A-Za-z0-9]{20})$/);
 if(req.method==='POST'&&(match||req.path==='/shipping/shipments')){
  const shipment=validateShipment(body.shipment,fail),ref=match?records.doc(match[1]):records.doc();
  const version=await db.runTransaction(async transaction=>{
   const current=await transaction.get(ref);
   if(match&&!current.exists)fail(404,'出荷データが見つかりません。');
   if(match&&current.get('version')!==body.version)fail(409,'別の画面で更新されています。一覧から開き直してください。');
   const version=match?body.version+1:1;
   const value={...shipment,version,updatedAt:Timestamp.fromMillis(now())};
   if(match)transaction.update(ref,value);else transaction.create(ref,value);
   return version;
  });
  res.json({id:ref.id,version});return true;
 }
 return false;
}
module.exports={handleShipping,validateShipment};
