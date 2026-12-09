function documentAutosave({read,getId,setId,status,enabled=()=>true}){
 let saved='',generation=0,timer,pending=null;
 const snapshot=()=>{const data={...read()};delete data.number;delete data.permanent;return JSON.stringify(data);};
 const reset=(existing=false)=>{
  generation++;clearTimeout(timer);saved=existing?snapshot():'';
 };
 const schedule=()=>{
  clearTimeout(timer);
  if(!enabled()||!window.receiptSession?.profile||document.querySelector('dialog[open]')||document.querySelector('#print-preview')?.disabled)return;
  timer=setTimeout(()=>save(),1400);
 };
 async function save(){
  clearTimeout(timer);
  if(pending){await pending;return save();}
  if(!enabled()||!window.receiptSession?.profile)return false;
  const serial=snapshot();
  if(serial===saved)return true;
  const epoch=generation,id=getId();
  status('下書きを保存しています…');
  pending=(async()=>{
   try{
    const result=await window.receiptSession.saveDraft(JSON.parse(serial),id);
    if(epoch===generation){setId(result.id);saved=serial;status('下書きを保存しました。');}
    return true;
   }catch(error){if(epoch===generation)status(error.message||'保存できませんでした。');return false;}
   finally{pending=null;}
  })();
  const ok=await pending;
  if(ok&&epoch===generation&&snapshot()!==saved)schedule();
  return ok;
 }
 document.addEventListener('input',event=>{
  if(event.target.closest('#form'))schedule();
 });
 window.addEventListener('online',schedule);
 return {save,reset,schedule};
}
