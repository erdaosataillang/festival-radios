const el=id=>document.getElementById(id);
const dialog=el('past-invoice-dialog'),form=el('past-invoice-form');
el('add-past-invoice').onclick=()=>{
 if(!window.receiptSession?.profile?.admin)return;
 form.reset();el('past-invoice-status').textContent='';dialog.showModal();
};
el('past-invoice-close').onclick=()=>dialog.close();
form.onsubmit=async event=>{
 event.preventDefault();
 const button=el('past-invoice-save');button.disabled=true;el('past-invoice-status').textContent='追加しています…';
 try{
  const document=Object.fromEntries(new FormData(form));document.total=Number(document.total);
  await window.receiptSession.addPastInvoice(document);
  dialog.close();
  try{await window.receiptSession.refreshHistory();el('cloud-history-status').textContent='過去の請求書を追加しました。';}
  catch{el('cloud-history-status').textContent='追加済みです。「再読み込み」で記録を更新してください。';}
 }catch(error){el('past-invoice-status').textContent=error.message;}
 finally{button.disabled=false;}
};
window.addEventListener('invoice-past-detail',event=>{
 const root=el('past-detail');root.replaceChildren();
 for(const [key,label] of Object.entries({number:'請求書番号',date:'発行日',recipient:'宛先',issuer:'発行者',subject:'件名',total:'税込金額',note:'備考'})){
  const dt=document.createElement('dt'),dd=document.createElement('dd');dt.textContent=label;
  dd.textContent=key==='total'?Number(event.detail[key]).toLocaleString('ja-JP')+'円':event.detail[key]||'—';root.append(dt,dd);
 }
 el('past-detail-dialog').showModal();
});
el('past-detail-close').onclick=()=>el('past-detail-dialog').close();
