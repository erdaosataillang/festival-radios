'use strict';
function pastInvoice(value,now){
 const fail=message=>{throw Object.assign(new Error(message),{status:400})};
 if(!value||typeof value!=='object')fail('請求書の内容を入力してください。');
 const text=(key,max,required=true)=>{
  const v=value[key];
  if(typeof v!=='string'||v.trim().length>max||(required&&!v.trim()))fail('請求書の入力内容を確認してください。');
  return v.trim();
 };
 const date=text('date',10);
 const today=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Tokyo'}).format(now);
 if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||!Number.isFinite(Date.parse(date+'T00:00:00Z'))||new Date(date+'T00:00:00Z').toISOString().slice(0,10)!==date||date>today)fail('発行日は今日以前の実在する日付を指定してください。');
 if(!Number.isSafeInteger(value.total)||value.total<1||value.total>999999999999)fail('税込金額を正の整数で入力してください。');
 return {number:text('number',40),date,recipient:text('recipient',100),issuer:text('issuer',100),subject:text('subject',150),note:text('note',400,false),total:value.total};
}
module.exports={pastInvoice};
