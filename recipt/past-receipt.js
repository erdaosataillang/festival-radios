const el=id=>document.getElementById(id);
const dialog=el('past-receipt-dialog'),form=el('past-receipt-form');
el('add-past-receipt').onclick=()=>{
 if(!window.receiptSession?.profile?.admin)return;
 form.reset();el('past-receipt-status').textContent='';dialog.showModal();
};
el('past-receipt-close').onclick=()=>dialog.close();
form.onsubmit=async event=>{
 event.preventDefault();
 const button=el('past-receipt-save');button.disabled=true;el('past-receipt-status').textContent='追加しています…';
 try{
  const document=Object.fromEntries(new FormData(form));document.amount=Number(document.amount);
  await window.receiptSession.addPastReceipt(document);
  dialog.close();
  try{await window.receiptSession.refreshHistory();el('cloud-history-status').textContent='過去の領収書を追加しました。';}
  catch{el('cloud-history-status').textContent='追加済みです。「再読み込み」で記録を更新してください。';}
 }catch(error){el('past-receipt-status').textContent=error.message;}
 finally{button.disabled=false;}
};
window.addEventListener('receipt-past-detail',event=>{
 const root=el('past-detail');root.replaceChildren();
 for(const [key,label] of Object.entries({number:'領収書番号',date:'発行日',recipient:'宛先',issuer:'発行者',permanent:'永久伝票番号',purpose:'但し書き',amount:'税込金額',note:'備考'})){
  const dt=document.createElement('dt'),dd=document.createElement('dd');dt.textContent=label;
  dd.textContent=key==='amount'?Number(event.detail[key]).toLocaleString('ja-JP')+'円':event.detail[key]||'—';root.append(dt,dd);
 }
 el('past-detail-dialog').showModal();
});
el('past-detail-close').onclick=()=>el('past-detail-dialog').close();
