'use strict';
function pastDocument(value,now,label){
 const fail=message=>{throw Object.assign(new Error(message),{status:400})};
 if(!value||typeof value!=='object')fail(label+'の内容を入力してください。');
 const text=(key,max,required=true)=>{
  const v=value[key];
  if(typeof v!=='string'||v.trim().length>max||(required&&!v.trim()))fail(label+'の入力内容を確認してください。');
  return v.trim();
 };
 const date=text('date',10);
 const today=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Tokyo'}).format(now);
 if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||!Number.isFinite(Date.parse(date+'T00:00:00Z'))||new Date(date+'T00:00:00Z').toISOString().slice(0,10)!==date||date>today)fail('発行日は今日以前の実在する日付を指定してください。');
 if(!Number.isSafeInteger(value.total)||value.total<1||value.total>999999999999)fail('税込金額を正の整数で入力してください。');
 return {number:text('number',40),date,recipient:text('recipient',100),issuer:text('issuer',100),subject:text('subject',label==='領収書'?250:150),note:text('note',400,false),total:value.total};
}
function pastInvoice(value,now){return pastDocument(value,now,'請求書');}
function pastReceipt(value,now){
 const data=pastDocument(value&&{...value,subject:value.purpose,total:value.amount},now,'領収書');
 const permanent=value.permanent??'';
 if(typeof permanent!=='string'||permanent.trim().length>40)throw Object.assign(new Error('永久伝票番号は40文字以内で入力してください。'),{status:400});
 const {subject,total,...common}=data;
 const extra={};
 for(const [key,max] of [['address',250],['phone',40],['detail',150],['honorific',4]]){
  if(value[key]===undefined)continue;
  if(typeof value[key]!=='string'||value[key].length>max)throw Object.assign(new Error('領収書の入力内容を確認してください。'),{status:400});
  extra[key]=value[key].trim();
 }
 const discount=Number(value.discount??0);
 if(!Number.isSafeInteger(discount)||discount<0)throw Object.assign(new Error('割引を確認してください。'),{status:400});
 if(discount){
  if(!Number.isSafeInteger(value.grossAmount)||value.grossAmount>999999999999||value.grossAmount-discount!==total)throw Object.assign(new Error('割引後の金額を確認してください。'),{status:400});
  Object.assign(extra,{discount,grossAmount:value.grossAmount});
 }
 return {...common,...extra,permanent:permanent.trim(),purpose:subject,amount:total};
}
module.exports={pastInvoice,pastReceipt};
