const {test}=require('node:test');
const assert=require('node:assert/strict');
const {notifyIssuance}=require('./discord-issuance');
const webhook='https://discord.com/api/webhooks/123456/test_only';
test('帳票4種類の発行通知は指定色・帳票リンクを持つ埋め込みで送信',async()=>{
 for(const [type,variant,title,color,app] of [
  ['receipt',undefined,'領収書',0x3498db,'recipt'],
  ['invoice',undefined,'請求書',0xe74c3c,'invoice'],
  ['invoice','estimate','見積書',0x2ecc71,'invoice'],
  ['invoice','invoiceEstimate','請求書兼見積書',0xe67e22,'invoice'],
 ]){
  let sent;
  await notifyIssuance(webhook,{documentType:type,documentVariant:variant,actorName:'確認用',issuedAt:{toMillis:()=>0}},'a'.repeat(20),async(url,options)=>{
   assert.equal(String(url),webhook);assert.equal(options.method,'POST');assert.equal(options.redirect,'error');sent=JSON.parse(options.body);return {ok:true};
  });
  assert.equal(sent.embeds.length,1);assert.equal(sent.embeds[0].color,color);
  assert.equal(sent.embeds[0].title,title+'を発行しました');
  assert.equal(sent.embeds[0].url,'https://app.urakatabu.com/'+app+'/?issued='+'a'.repeat(20));
  assert.match(sent.embeds[0].description,/確認用さん/);
  assert.match(sent.embeds[0].description,/1970\/01\/01 09:00 JST/);
  assert.equal((sent.flags||0)&4,0);assert.deepEqual(sent.allowed_mentions,{parse:[]});
 }
});
test('不正な通知先は送信せず、送信失敗も検知する',async()=>{
 let calls=0;const send=async()=>{calls++;return {ok:false,status:500}};
 const issuance={documentType:'receipt',issuedAt:{toMillis:()=>0}};
 await assert.rejects(notifyIssuance('https://example.com/api/webhooks/123/test',issuance,'a',send));assert.equal(calls,0);
 await assert.rejects(notifyIssuance(webhook,issuance,'a',send),/HTTP 500/);assert.equal(calls,1);
});
