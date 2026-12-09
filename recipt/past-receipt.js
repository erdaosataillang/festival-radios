const el=id=>document.getElementById(id);
const dialog=el('past-receipt-dialog'),form=el('past-receipt-form');
el('add-past-receipt').onclick=()=>{
 if(!window.receiptSession?.profile?.admin)return;
 window.documentEditor.addPast();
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
