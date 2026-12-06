'use strict';
const math=require('./invoice-math');
// Drafts may be incomplete; issued documents still use the strict validators.
function draftData(value,registered,version,invoice){
 const fail=message=>{throw Object.assign(new Error(message),{status:400})};
 if(!value||typeof value!=='object'||Array.isArray(value))fail('下書きの内容を確認してください。');
 if(version!==(registered?.version??null))throw Object.assign(new Error('発行者情報が更新されています。再読み込みしてください。'),{status:409});
 const text=(key,max,fallback='')=>{const v=value[key]??fallback;if(typeof v!=='string'||v.length>max)fail('下書きの入力内容を確認してください。');return v;};
 const choice=(key,values,fallback)=>{const v=value[key]??fallback;if(!values.includes(v))fail('下書きの設定を確認してください。');return v;};
 const date=key=>{const v=text(key,10);if(v&&(!/^\d{4}-\d{2}-\d{2}$/.test(v)||!Number.isFinite(Date.parse(v+'T00:00:00Z'))||new Date(v+'T00:00:00Z').toISOString().slice(0,10)!==v))fail('日付を確認してください。');return v;};
 const data={recipient:text('recipient',100),honorific:choice('honorific',['御中','様'],'御中'),date:date('date'),number:'',permanent:'',note:text('note',400),issuer:registered?.name||'',address:registered?.address||'',phone:registered?.phone||'',issuerVersion:registered?.version??null,seal:choice('seal',['hide','generated'],'hide'),sealName:text('sealName',8),sealShape:choice('sealShape',['round','square'],'round'),sealFont:choice('sealFont',['mincho','gothic'],'mincho'),signatureMode:choice('signatureMode',['unsigned','signed'],'unsigned')};
 const discount=Number(value.discount??0),totalDiscount=Number(value.totalDiscount??0);
 for(const n of [discount,totalDiscount])if(!Number.isSafeInteger(n)||n<0||n>999999999999)fail('割引を確認してください。');
 if(!invoice){
  const amount=String(value.amount??'');
  if(!/^\d{0,12}$/.test(amount))fail('金額は12桁以内の整数で入力してください。');
  if(discount&&(!Number.isSafeInteger(value.grossAmount)||value.grossAmount-discount!==Number(amount)))fail('割引後の金額を確認してください。');
  return {...data,amount,...(discount?{discount,grossAmount:value.grossAmount}:{}),purpose:text('purpose',250),detail:text('detail',150)};
 }
 const items=value.items??[{name:'',quantity:'1',unitPrice:'0'}];
 if(!Array.isArray(items)||!items.length||items.length>25)fail('明細は1〜25行で入力してください。');
 const lines=items.map(item=>{
  if(!item||typeof item.name!=='string'||item.name.length>80)fail('明細の入力内容を確認してください。');
  const quantity=String(item.quantity??''),unitPrice=String(item.unitPrice??'');
  if(!/^\d{0,6}(?:\.\d{0,3})?$/.test(quantity)||!/^\d{0,9}$/.test(unitPrice))fail('明細の数量・単価を確認してください。');
  return {name:item.name,quantity,unitPrice};
 });
 const taxRate=Number(value.taxRate??10);if(![0,8,10].includes(taxRate))fail('税率を確認してください。');
 let totals={subtotal:0,tax:0,total:0};
 try{totals=math.calculate(lines,taxRate,discount,totalDiscount);}catch{ /* Incomplete lines have no confirmed total. */ }
 return {...data,...(discount?{discount}:{}),...(totalDiscount?{totalDiscount}:{}),documentType:'invoice',documentVariant:choice('documentVariant',['invoice','invoiceEstimate','estimate'],'invoice'),subject:text('subject',150),deliveryDate:date('deliveryDate'),dueDate:date('dueDate'),bank:registered?.bank??null,items:lines,taxRate,subtotal:totals.subtotal,tax:totals.tax,total:totals.total};
}
module.exports={draftData};
