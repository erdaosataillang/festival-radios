import {api,setupSession} from './session.js?v=1';
const el=id=>document.getElementById(id);
const fields=['site','labelDate','title','date','recipient','postal','address','phone','sender','senderAddress','tracking','note'];
const statuses={preparing:'準備中',ready:'梱包済み',shipped:'出荷済み',delivered:'配達済み'};
const papers={
 '80322':{columns:4,rows:10,width:52.5,height:29.7,left:0,top:0},
 '28387':{columns:2,rows:5,width:86.4,height:50.8,left:18.6,top:21.2},
};
let boxes=[{id:1,name:'箱 1'}],saveTimer,savePromise=null;
let shipments=[],items=[],id=null,version=null,baseline='',saving=false;
const status=message=>{el('status').textContent=message;};
const read=()=>({...Object.fromEntries(fields.map(key=>[key,el(key).value])),recordType:el('record-type').value,status:el('shipment-status').value,boxes:boxes.map(box=>({...box})),items:items.map(item=>({...item}))});
const changed=()=>JSON.stringify(read())!==baseline;
function openShipment(record={recordType:'contents'}){
 clearTimeout(saveTimer);
 id=record.id??null;
 const contents=record.recordType==='contents';
 el('record-type').value=contents?'contents':'shipment';
 el('workspace').classList.toggle('contents-mode',contents);
 el('recipient').required=el('address').required=!contents;
 el('title-caption').textContent=contents?'リスト名':'出荷名';
 el('date-caption').textContent=contents?'作成日':'出荷日';version=record.version??null;
 for(const key of fields)el(key).value=record[key]??'';
 if(!record.labelDate)el('labelDate').value=record.date||new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Tokyo'}).format(new Date());
 if(!record.date)el('date').value=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Tokyo'}).format(new Date());
 el('shipment-status').value=record.status??'preparing';
 items=(record.items??[{name:'',quantity:1,box:1,note:'',packed:false}]).map(item=>({...item}));
 boxes=(record.boxes??[...new Set(items.map(item=>item.box))].map(id=>({id,name:'箱 '+id}))).map(box=>({...box}));
 renderBoxes();renderItems();baseline=JSON.stringify(read());
 el('editor-kind').textContent=contents?(id?'保存済みの機材リスト':'新規機材リスト'):id?'保存済みの出荷':'新規出荷';
 el('editor-title').textContent=record.title||(contents?'機材リスト':'出荷情報');
 renderList();
 status(id?'保存したデータを開きました。':contents?'品名・数量・箱番号を入力してください。':'新しい出荷です。');
}
async function replaceEditor(action){
 clearTimeout(saveTimer);
 if(savePromise)await savePromise;
 if(changed()){
  await saveShipment();
  if(changed()&&!confirm('未保存の変更があります。破棄して開きますか？'))return;
 }
 action();
}
const boxName=id=>boxes.find(box=>box.id===id)?.name??'箱 '+id;
function renderBoxes(){
 el('box-list').replaceChildren(...boxes.map(box=>{
  const row=document.createElement('div');row.className='box-create';
  const input=document.createElement('input');input.value=box.name;input.maxLength=60;input.required=true;input.setAttribute('form','shipment-form');
  input.setAttribute('aria-label','箱の名前 '+box.id);
  input.oninput=()=>{box.name=input.value;updateBoxes();scheduleSave();};
  input.onchange=()=>renderItems();
  const remove=document.createElement('button');remove.type='button';remove.textContent='削除';
  remove.disabled=boxes.length===1||items.some(item=>item.box===box.id);
  remove.title=remove.disabled?'使用中の箱は削除できません':'箱を削除';
  remove.onclick=()=>{boxes=boxes.filter(entry=>entry!==box);renderBoxes();renderItems();scheduleSave();};
  row.append(input,remove);return row;
 }));
}
el('add-box').onclick=()=>{
 const field=el('box-name'),name=field.value.trim();
 if(!name||boxes.length>=100){field.focus();return;}
 const id=Array.from({length:100},(_,i)=>i+1).find(id=>!boxes.some(box=>box.id===id));
 boxes.push({id,name});field.value='';renderBoxes();renderItems();scheduleSave();
};
function renderItems(){
 el('items').replaceChildren(...items.map((item,index)=>{
  const row=document.createElement('tr');row.className='equipment-row';
  const packed=document.createElement('input');packed.type='checkbox';packed.checked=item.packed;packed.setAttribute('aria-label','機材'+(index+1)+'の出荷確認');
  packed.onchange=()=>{item.packed=packed.checked;};
  const checkCell=document.createElement('td');checkCell.append(packed);row.append(checkCell);
  for(const [key,label,type] of [['name','機材名・型番','text'],['quantity','数量','number'],['box','箱番号','number'],['note','備考','text']]){
   const cell=document.createElement('td'),input=document.createElement(key==='box'?'select':'input');
   if(key==='box'){
    input.replaceChildren(...boxes.map(box=>new Option(box.name,String(box.id))));
    input.value=String(item.box);
   }else{
    input.type=type;input.value=item[key];
    if(type==='number'){input.min=1;input.max=99999;input.step=1;}
    else input.maxLength=key==='name'?100:200;
    if(key==='name')input.placeholder='例：SHURE SM58';
   }
   input.setAttribute('aria-label',label+' '+(index+1));input.required=key==='name'||type==='number';
   input.oninput=()=>{item[key]=key==='box'?Number(input.value):type==='number'?input.valueAsNumber:input.value;};
   input.onchange=()=>{updateBoxes();if(key==='box')renderBoxes();};
   cell.append(input);row.append(cell);
  }
  const remove=document.createElement('button');remove.type='button';remove.textContent='×';remove.setAttribute('aria-label','機材'+(index+1)+'を削除');
  remove.onclick=()=>{items.splice(index,1);renderItems();renderBoxes();scheduleSave();};
  const action=document.createElement('td');action.append(remove);row.append(action);return row;
 }));
 updateBoxes();
}
function updateBoxes(){
 const current=el('print-box').value;
 const used=[...new Set(items.map(item=>item.box))].sort((a,b)=>a-b);
 el('print-box').replaceChildren(new Option('すべての箱','all'),...used.map(box=>new Option(boxName(box),String(box))));
 if([...el('print-box').options].some(option=>option.value===current))el('print-box').value=current;
}
function renderList(){
 const query=el('search').value.trim().toLowerCase();
 const rows=shipments.filter(record=>[record.title,record.recipient,record.tracking].some(value=>value.toLowerCase().includes(query)));
 el('shipments').replaceChildren(...rows.map(record=>{
  const button=document.createElement('button');button.className='shipment';
  button.setAttribute('aria-current',String(record.id===id));
  const title=document.createElement('strong');title.textContent=record.title;
  const detail=document.createElement('small');detail.textContent=record.recordType==='contents'?'機材リスト':record.recipient;
  const meta=document.createElement('span');meta.className='shipment-meta';
  const date=document.createElement('small');date.textContent=record.date||'日付未設定';
  const badge=document.createElement('span');badge.className='state-badge '+record.status;badge.textContent=statuses[record.status];meta.append(date,badge);
  button.append(title,detail,meta);button.onclick=()=>replaceEditor(()=>openShipment(record));return button;
 }));
 if(!rows.length){const empty=document.createElement('p');empty.className='empty-list';empty.textContent=shipments.length?'一致する出荷がありません。':'出荷データはまだありません。';el('shipments').append(empty);}
}
async function reload(){
 try{shipments=(await api('/shipping/shipments')).shipments;renderList();}
 catch(error){status(error.message);}
}
function scheduleSave(){
 clearTimeout(saveTimer);
 if(changed()&&document.body.classList.contains('authenticated'))saveTimer=setTimeout(()=>saveShipment(),1400);
}
async function saveShipment(manual=false){
 clearTimeout(saveTimer);
 if(savePromise)return savePromise;
 if(!changed()){if(manual)status('保存済みです。');return true;}
 if(!el('shipment-form').checkValidity()){
  status('入力途中です。必須項目の入力後に自動保存します。');
  if(manual)el('shipment-form').reportValidity();
  return false;
 }
 saving=true;el('save').disabled=true;
 const shipment=read(),snapshot=JSON.stringify(shipment);
 status('保存しています…');
 savePromise=(async()=>{
  let success=false;
  try{
   const saved=await api('/shipping/shipments'+(id?'/'+id:''),{shipment,version});
   id=saved.id;version=saved.version;baseline=snapshot;success=true;
   el('editor-kind').textContent=shipment.recordType==='contents'?'保存済みの機材リスト':'保存済みの出荷';
   el('editor-title').textContent=shipment.title;
   shipments=[{...shipment,id,version,updatedAt:Date.now()},...shipments.filter(record=>record.id!==id)];renderList();
   status(changed()?'変更を保存します…':'自動保存しました。');
   return true;
  }catch(error){status(error.message);return false;}
  finally{
   saving=false;savePromise=null;el('save').disabled=false;
   if(success&&changed())scheduleSave();
  }
 })();
 return savePromise;
}
el('shipment-form').onsubmit=event=>{event.preventDefault();saveShipment(true);};
el('shipment-form').addEventListener('input',scheduleSave);
el('shipment-form').addEventListener('change',scheduleSave);
for(const key of ['site','labelDate'])el(key).addEventListener('input',scheduleSave);
window.addEventListener('online',scheduleSave);
el('toggle-saved').onclick=()=>{
 const open=el('workspace').classList.toggle('saved-open');
 el('toggle-saved').setAttribute('aria-expanded',String(open));
};
for(const [id,version] of [['print-check','check'],['print-enclosed','enclosed']])
 el(id).onclick=()=>{el('list-version').value=version;el('preview-list').click();};
el('new-contents').onclick=()=>replaceEditor(()=>openShipment({recordType:'contents'}));
el('new-shipment').onclick=()=>replaceEditor(()=>openShipment());
el('reload-list').onclick=reload;el('search').oninput=renderList;
el('add-item').onclick=()=>{
 if(items.length>=100){status('内容物は100行まで登録できます。');return;}
 items.push({name:'',quantity:1,box:boxes[0].id,note:'',packed:false});renderItems();renderBoxes();scheduleSave();
};
function updatePaper(){
 const paper=papers[el('paper').value];
 el('start-cell').replaceChildren(...Array.from({length:paper.rows*paper.columns},(_,index)=>new Option((index+1)+'（'+(Math.floor(index/paper.columns)+1)+'行 '+(index%paper.columns+1)+'列）',String(index))));
}
el('paper').onchange=updatePaper;updatePaper();
const node=(tag,text,className)=>{
 const element=document.createElement(tag);if(text!==undefined)element.textContent=text;if(className)element.className=className;return element;
};
function selectedBoxes(){
 updateBoxes();
 return [...new Set(items.map(item=>item.box))].sort((a,b)=>a-b).filter(box=>el('print-box').value==='all'||box===Number(el('print-box').value));
}
function showPrint(nodes){
 const preview=el('print-preview');preview.replaceChildren(...nodes);
 el('print-warning').textContent='';el('print').disabled=false;
 el('print-dialog').showModal();
 requestAnimationFrame(()=>{
  const overflow=[...preview.querySelectorAll('.label')].some(label=>label.scrollHeight>label.clientHeight+1||label.scrollWidth>label.clientWidth+1);
  if(overflow){el('print-warning').textContent='ラベルに収まらない内容があります。大きい用紙を選ぶか、内容を短くしてください。';el('print').disabled=true;}
 });
}
function validPrint(){
 if(!el('shipment-form').reportValidity())return false;
 if(!items.length){status('内容物を追加してください。');return false;}
 updateBoxes();return true;
}
el('preview-labels').onclick=()=>{
 if(el('label-kind').value==='bamiri'&&(!el('site').value.trim()||!el('labelDate').value)){
  status('バミリラベルの現場名と使用日を入力してください。');
  el(!el('site').value.trim()?'site':'labelDate').focus();return;
 }

 if(!validPrint())return;
 const paper=papers[el('paper').value],capacity=paper.rows*paper.columns;
 const offsetX=Number(el('offset-x').value),offsetY=Number(el('offset-y').value);
 if(!el('offset-x').checkValidity()||!el('offset-y').checkValidity())return;
 const boxes=selectedBoxes(),sheets=[];
 let position=Number(el('start-cell').value),sheet;
 for(const box of boxes){
  if(!sheet||position>=capacity){sheet=node('div',undefined,'sheet');sheets.push(sheet);position=position>=capacity?0:position;}
  const label=node('div',undefined,'label'+(paper.columns===4?' small':''));
  Object.assign(label.style,{left:(paper.left+(position%paper.columns)*paper.width+offsetX)+'mm',top:(paper.top+Math.floor(position/paper.columns)*paper.height+offsetY)+'mm',width:paper.width+'mm',height:paper.height+'mm'});
  if(el('label-kind').value==='bamiri'){
   label.classList.add('bamiri-label');
   label.append(node('div',el('site').value,'bamiri-site'),node('strong',boxName(box),'bamiri-box'));
   const contents=node('div',undefined,'bamiri-contents');
   for(const item of items.filter(item=>item.box===box))contents.append(node('div',item.name+' × '+item.quantity));
   label.append(contents,node('div',el('labelDate').value,'bamiri-date'));
  }else if(el('label-kind').value==='address'){
   label.append(node('div',el('postal').value?'〒'+el('postal').value:''),node('div',el('address').value),node('strong',el('recipient').value),node('div',[el('phone').value?'TEL '+el('phone').value:'',boxName(box)+' / '+items.reduce((max,item)=>Math.max(max,item.box),1)].filter(Boolean).join('  ')));
   if(el('sender').value)label.append(node('div','差出人 '+el('sender').value));
  }else{
   label.append(node('strong',el('title').value+' / '+boxName(box)));
   for(const item of items.filter(item=>item.box===box))label.append(node('div',item.name+' × '+item.quantity));
  }
  sheet.append(label);position++;
 }
 showPrint(sheets);
};
el('print-bamiri').onclick=()=>{el('label-kind').value='bamiri';el('preview-labels').click();};
el('preview-list').onclick=()=>{
 if(!validPrint())return;
 const shipment=read(),boxes=selectedBoxes(),pages=[];
 const check=el('list-version').value==='check';
 const groups=el('list-layout').value==='boxes'?boxes.map(box=>[box]):[boxes];
 for(const group of groups){
  const entries=items.filter(item=>group.includes(item.box));
  const page=node('section',undefined,'packing '+(check?'check-list':'enclosed-list'));
  const heading=node('div',undefined,'packing-heading');
  heading.append(node('div','裏方部'),node('div',shipment.date));
  page.append(heading,node('h1',check?'出荷チェックリスト':'同梱機材リスト'),node('h2',shipment.title+(groups.length>1?' / '+boxName(group[0]):'')));
  if(shipment.recipient)page.append(node('p',shipment.recipient+'\n'+shipment.address));
  const summary=node('p',group.length+'箱 / '+entries.length+'品目 / 合計 '+entries.reduce((total,item)=>total+item.quantity,0)+'点','packing-summary');
  page.append(summary);
  const table=node('table'),head=node('tr');
  for(const name of (check?['出荷','返却','箱','機材名・型番','数量','備考']:['No.','箱','機材名・型番','数量','備考']))head.append(node('th',name));
  const thead=node('thead');thead.append(head);table.append(thead);
  const tbody=node('tbody');
  for(const [index,item] of entries.entries()){
   const row=node('tr');
   const values=check?[item.packed?'✓':'□','□',boxName(item.box),item.name,String(item.quantity),item.note]:[String(index+1),boxName(item.box),item.name,String(item.quantity),item.note];
   for(const value of values)row.append(node('td',value));
   tbody.append(row);
  }
  table.append(tbody);page.append(table);
  if(check)page.append(node('p','出荷確認者：________________　確認日：________________','check-signature'));
  if(shipment.sender)page.append(node('p','差出人 '+shipment.sender+'\n'+shipment.senderAddress));
  if(shipment.note)page.append(node('p','備考\n'+shipment.note));
  pages.push(page);
 }
 showPrint(pages);
};
el('close-print').onclick=()=>el('print-dialog').close();
el('print').onclick=()=>{
 const preview=el('print-preview');
 el('print-area').replaceChildren(...[...preview.children].map(child=>child.cloneNode(true)));
 // An open modal is promoted above the printable page in some browsers.
 el('print-dialog').close();window.print();
};
const menubar=el('app-menubar');
const menuActions=[
 ['ファイル',[
  ['新規リスト',()=>el('new-contents').click(),''],
  ['保存したリストを開く…',async()=>{
   el('workspace').classList.add('saved-open');el('toggle-saved').setAttribute('aria-expanded','true');
   await reload();el('search').focus();
  },''],
  ['保存',()=>saveShipment(true),'⌘S'],
  ['リストを複製',()=>replaceEditor(()=>{
   const copy=read();copy.title=(copy.title||'機材リスト')+' のコピー';
   openShipment(copy);baseline='';scheduleSave();
  }),''],
  ['出荷チェック用を印刷…',()=>el('print-check').click(),''],
  ['同梱用を印刷…',()=>el('print-enclosed').click(),''],
  ['バミリラベルを印刷…',()=>el('print-bamiri').click(),''],
 ]],
 ['編集',[
  ['機材を追加',()=>{
   el('add-item').click();el('items').lastElementChild?.querySelector('input[type=text]')?.focus();
  },''],
  ['箱を追加…',()=>{
   el('workspace').classList.remove('hide-boxes');el('box-name').focus();
  },''],
  ['リスト名を変更…',()=>{el('title').focus();el('title').select();},''],
 ]],
 ['表示',[
  ['保存したリスト',()=>el('toggle-saved').click(),'',()=>el('workspace').classList.contains('saved-open')],
  ['箱の管理',()=>el('workspace').classList.toggle('hide-boxes'),'',()=>!el('workspace').classList.contains('hide-boxes')],
  ['印刷パネル',()=>el('workspace').classList.toggle('hide-printing'),'',()=>!el('workspace').classList.contains('hide-printing')],
 ]],
];
let currentMenu=null;
function closeMenu(focus=false){
 if(!currentMenu)return;
 const {button,panel}=currentMenu;
 panel.hidden=true;button.setAttribute('aria-expanded','false');currentMenu=null;
 if(focus)button.focus();
}
const menuButtons=[];
for(const [title,actions] of menuActions){
 const container=document.createElement('div');container.className='desktop-menu';
 const button=document.createElement('button');button.type='button';button.textContent=title;
 button.setAttribute('role','menuitem');button.setAttribute('aria-haspopup','menu');button.setAttribute('aria-expanded','false');
 const panel=document.createElement('div');panel.className='desktop-menu-panel';panel.hidden=true;
 panel.id='menu-'+menuButtons.length;button.setAttribute('aria-controls',panel.id);
 panel.setAttribute('role','menu');panel.setAttribute('aria-label',title);
 const entries=actions.map(([label,action,shortcut,checked])=>{
  const item=document.createElement('button');item.type='button';
  item.setAttribute('role',checked?'menuitemcheckbox':'menuitem');
  const check=document.createElement('span');check.className='menu-check';check.setAttribute('aria-hidden','true');
  const name=document.createElement('span');name.textContent=label;
  const key=document.createElement('span');key.className='menu-shortcut';key.textContent=shortcut;
  item.append(check,name,key);
  item.onclick=()=>{closeMenu();Promise.resolve(action()).catch(error=>status(error.message));};
  panel.append(item);
  return {item,checked,check};
 });
 function openMenu(focus=false){
  closeMenu();
  for(const {item,checked,check} of entries)if(checked){
   item.setAttribute('aria-checked',String(checked()));check.textContent=checked()?'✓':'';
  }
  panel.hidden=false;button.setAttribute('aria-expanded','true');currentMenu={button,panel};
  if(focus)entries[0].item.focus();
 }
 button.onclick=()=>currentMenu?.button===button?closeMenu():openMenu();
 button.onpointerenter=()=>{if(currentMenu&&currentMenu.button!==button)openMenu();};
 button.onkeydown=event=>{
  if(['ArrowDown','ArrowUp'].includes(event.key)){event.preventDefault();openMenu(true);}
 };
 panel.onkeydown=event=>{
  const index=entries.findIndex(entry=>entry.item===document.activeElement);
  if(['ArrowDown','ArrowUp','Home','End'].includes(event.key)){
   event.preventDefault();
   const next=event.key==='Home'?0:event.key==='End'?entries.length-1:(index+(event.key==='ArrowDown'?1:-1)+entries.length)%entries.length;
   entries[next].item.focus();
  }
 };
 container.append(button,panel);menubar.append(container);
 menuButtons.push({button,openMenu});
}
menubar.addEventListener('keydown',event=>{
 if(event.key==='Escape'){event.preventDefault();closeMenu(true);}
 if(event.key==='Tab')closeMenu();
 if(['ArrowLeft','ArrowRight'].includes(event.key)){
  event.preventDefault();
  const current=menuButtons.findIndex(entry=>entry.button===currentMenu?.button||entry.button===document.activeElement);
  const next=menuButtons[(current+(event.key==='ArrowRight'?1:-1)+menuButtons.length)%menuButtons.length];
  next.button.focus();if(currentMenu)next.openMenu(true);
 }
});
document.addEventListener('pointerdown',event=>{if(!menubar.contains(event.target))closeMenu();});
window.addEventListener('blur',()=>closeMenu());
document.addEventListener('keydown',event=>{
 if(event.key==='Escape'&&currentMenu){event.preventDefault();closeMenu(true);return;}
 if(!(event.metaKey||event.ctrlKey)||event.altKey||el('workspace').hidden||document.querySelector('dialog[open]'))return;
 if(event.key.toLowerCase()==='s'){event.preventDefault();saveShipment(true);}
});
window.addEventListener('beforeunload',event=>{if(changed()){event.preventDefault();event.returnValue='';}});
openShipment();
setupSession(async()=>{el('workspace').hidden=false;openShipment();await reload();},changed);
