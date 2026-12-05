const dialog=document.createElement('dialog');
dialog.id='document-start';dialog.setAttribute('aria-labelledby','document-start-title');
dialog.innerHTML=`<h2 id="document-start-title">作成をはじめる</h2>
<p class="hint">新しく作成するか、保存した下書きの続きを編集できます。</p>
<div class="start-choices"><button type="button" id="document-new" class="primary">新規作成</button><button type="button" id="document-drafts">下書きから編集</button></div>
<section id="start-drafts" hidden><h3>自分の下書き</h3><p id="start-draft-status" class="hint" role="status"></p><div id="start-draft-list"></div><button type="button" id="start-draft-retry" hidden>再読み込み</button></section>`;
document.body.append(dialog);
const find=id=>dialog.querySelector('#'+id);
dialog.addEventListener('cancel',event=>event.preventDefault());
find('document-new').onclick=()=>{dialog.close();window.documentEditor.newDocument();};
async function loadDrafts(){
 find('start-drafts').hidden=false;find('start-draft-list').replaceChildren();
 find('start-draft-status').textContent='下書きを読み込んでいます…';find('start-draft-retry').hidden=true;
 find('document-drafts').disabled=true;
 try{
  const rows=(await window.receiptSession.refreshHistory()).filter(record=>record.kind==='draft');
  find('start-draft-status').textContent=rows.length?'編集する下書きを選んでください。':'保存した下書きはありません。「新規作成」から始められます。';
  for(const record of rows){
   const button=document.createElement('button');button.type='button';button.className='start-draft';
   const name=document.createElement('strong');name.textContent=record.data.recipient||'宛先未入力';
   const subject=document.createElement('span');subject.textContent=record.data.subject||record.data.purpose||'内容未入力';
   const saved=document.createElement('small');saved.textContent='保存：'+new Date(record.at).toLocaleString('ja-JP',{timeZone:'Asia/Tokyo'});
   button.append(name,subject,saved);button.onclick=()=>{dialog.close();window.documentEditor.openDraft(record);};
   find('start-draft-list').append(button);
  }
 }catch(error){find('start-draft-status').textContent=error.message||'下書きを読み込めませんでした。';find('start-draft-retry').hidden=false;}
 finally{find('document-drafts').disabled=false;}
}
find('document-drafts').onclick=loadDrafts;find('start-draft-retry').onclick=loadDrafts;
window.addEventListener('receipt-auth-ready',()=>{
 if(new URLSearchParams(location.search).has('issued'))return;
 find('start-drafts').hidden=true;if(!dialog.open)dialog.showModal();
});
// Account lock is shared by both editors; do not keep private draft titles visible.
new MutationObserver(()=>{
 if(!document.body.classList.contains('authenticated')){dialog.close();find('start-draft-list').replaceChildren();}
}).observe(document.body,{attributes:true,attributeFilter:['class']});
