'use strict';
(function(root){
const devices=[
 {id:'sm58',name:'Shure SM58',detail:'ダイナミック / XLR',outputs:[{id:'sm58-out',label:'XLR OUT',connector:'xlr',signal:'mic'}]},
 {id:'sm57',name:'Shure SM57',detail:'ダイナミック / XLR',outputs:[{id:'sm57-out',label:'XLR OUT',connector:'xlr',signal:'mic'}]},
 {id:'condenser',name:'コンデンサーマイク',detail:'XLR / 48Vファンタム電源が必要なタイプ',outputs:[{id:'condenser-out',label:'XLR OUT',connector:'xlr',signal:'mic',phantom:true}]},
 {id:'cd',name:'TASCAM SS-CDR250N',detail:'アナログ出力 L / R',outputs:[
  {id:'cd-xlr-l',label:'ANALOG OUT · XLR L',connector:'xlr',signal:'line'}, {id:'cd-xlr-r',label:'ANALOG OUT · XLR R',connector:'xlr',signal:'line'},
  {id:'cd-rca-l',label:'ANALOG OUT · RCA L',connector:'rca',signal:'line'}, {id:'cd-rca-r',label:'ANALOG OUT · RCA R',connector:'rca',signal:'line'},
  {id:'cd-aes',label:'DIGITAL OUT · AES/EBU',connector:'xlr',signal:'digital'}, {id:'cd-spdif',label:'DIGITAL OUT · S/PDIF',connector:'rca',signal:'digital'}]}
];
const outputs=devices.flatMap(d=>d.outputs.map(o=>({...o,device:d.id,deviceName:d.name}))),ports=[];
for(let i=1;i<=4;i++){ports.push({id:`ch${i}-xlr`,ch:`CH ${i}`,label:'MIC/LINE · XLR',connector:'xlr',group:`combo${i}`,x:[214,307,399,491][i-1],y:255});ports.push({id:`ch${i}-trs`,ch:`CH ${i}`,label:'MIC/LINE · TRS',connector:'trs',group:`combo${i}`,x:[214,307,399,491][i-1],y:255})}
for(const [n,x]of [[5,583],[7,675]]){const ch=`CH ${n}/${n+1}`;ports.push({id:`ch${n}-xlr`,ch,label:'MIC · XLR',connector:'xlr',group:`mic${n}`,x,y:255});for(const [side,y]of [['l',349],['r',417]])ports.push({id:`ch${n}-${side}-trs`,ch,label:`LINE ${side.toUpperCase()} · TRS`,connector:'trs',group:`line${n}${side}`,x,y})}
for(const [n,x,rcaX]of [[9,785,803],[11,876,855]]){const ch=`CH ${n}/${n+1}`;for(const [side,y,rcaY]of [['l',349,563],['r',417,618]])for(const connector of ['trs','rca'])ports.push({id:`ch${n}-${side}-${connector}`,ch,label:`LINE ${side.toUpperCase()} · ${connector.toUpperCase()}`,connector,group:`line${n}${side}`,x:connector==='rca'?rcaX:x,y:connector==='rca'?rcaY:y})}
const cables=[{id:'xlr',name:'XLR（メス → オス）',from:'xlr',to:'xlr'},{id:'rca',name:'RCA（ピン → ピン）',from:'rca',to:'rca'},{id:'xlr-trs',name:'XLRメス → TRSフォーン',from:'xlr',to:'trs'},{id:'rca-ts',name:'RCAピン → TSフォーン',from:'rca',to:'trs'},{id:'trs',name:'TRSフォーン → TRSフォーン',from:'trs',to:'trs'}];
function validate(sourceId,cableId,targetId,patches=[]){const source=outputs.find(o=>o.id===sourceId),cable=cables.find(c=>c.id===cableId),target=ports.find(p=>p.id===targetId);
 if(!source||!cable||!target)return '機材の出力・ケーブル・MG12の入力を選択してください。';
 if(source.signal==='digital')return 'これはデジタル出力です。MG12のアナログ入力には直接接続できません。ANALOG OUTを選んでください。';
 if(cable.from!==source.connector)return '機材側の端子とケーブルが合いません。';if(cable.to!==target.connector)return 'MG12側の端子とケーブルが合いません。';
 if(patches.some(p=>p.source===sourceId))return 'その出力は接続済みです。先に接続を外してください。';
 if(patches.some(p=>ports.find(t=>t.id===p.target)?.group===target.group))return 'その入力は使用中です。コンボ端子や同じL/R入力には重ねて接続できません。';return '';
}
function describe(p){const s=outputs.find(s=>s.id===p.source),t=ports.find(t=>t.id===p.target);return s&&t?`${s.deviceName} ${s.label} → ${t.ch} ${t.label}`:''}
const questions=[
 {id:'sm58',title:'SM58をCH1へ',text:'SM58をXLRケーブルでCH1のMIC/LINE入力へ接続してください。',expected:[['sm58-out','xlr','ch1-xlr']],settings:[],hint:'SM58のXLR出力 → XLRケーブル → CH1のXLR入力。SM58にファンタム電源は不要です。'},
 {id:'sm57',title:'SM57をCH2へ',text:'SM57をXLRケーブルでCH2のMIC/LINE入力へ接続してください。',expected:[['sm57-out','xlr','ch2-xlr']],settings:[],hint:'SM57もダイナミックマイクです。XLRメスをマイク側、XLRオスをCH2側につなぎます。'},
 {id:'condenser',title:'コンデンサーマイクを使う',text:'48Vが必要なコンデンサーマイクをCH3へ接続し、ファンタム電源を入れてください。',expected:[['condenser-out','xlr','ch3-xlr']],settings:[['MASTER_+48V',1,'+48VをONにしてください。']],hint:'XLRでCH3へ接続後、卓のPHANTOM +48VをONにします。TRS接続ではファンタム電源を供給できません。'},
 {id:'cd-rca',title:'CDをステレオでつなぐ',text:'SS-CDR250NのアナログRCA出力L/Rを、CH9/10のRCA入力L/Rへ接続してください。',expected:[['cd-rca-l','rca','ch9-l-rca'],['cd-rca-r','rca','ch9-r-rca']],settings:[],hint:'ANALOG OUTのRCA L → CH9/10 L、R → R。RCAケーブルは2本です。S/PDIFもRCA形状ですがデジタル信号です。'},
 {id:'cd-xlr',title:'CDのバランス出力を使う',text:'SS-CDR250NのアナログXLR LをCH1、RをCH2へ。両CHのPADをON、PANをそれぞれ左端・右端にしてください。+48VはOFFにします。',expected:[['cd-xlr-l','xlr','ch1-xlr'],['cd-xlr-r','xlr','ch2-xlr']],settings:[['CH 1_PAD',1,'CH1のPADをONにしてください。'],['CH 2_PAD',1,'CH2のPADをONにしてください。'],['CH 1_PAN',-50,'CH1のPANを左端にしてください。'],['CH 2_PAN',50,'CH2のPANを右端にしてください。'],['MASTER_+48V',0,'ライン機器の接続では+48VをOFFにしてください。']],hint:'XLRケーブル2本でANALOG OUT L/Rを接続します。MIC/LINE入力なのでPADを入れ、左右の定位を分けます。'},
 {id:'route',title:'マイクをSTEREOへ送る',text:'SM58をCH1に接続。CH1のON・ST、STEREOのONを入れ、CH1とSTEREOのフェーダーを0 dBにしてください。',expected:[['sm58-out','xlr','ch1-xlr']],settings:[['CH 1_ON',1,'CH1のONを入れてください。'],['CH 1_ST',1,'CH1のSTを入れてください。'],['STEREO_ON',1,'STEREOのONを入れてください。'],['CH 1_FADER',80,'CH1のフェーダーを0 dBにしてください。'],['STEREO_FADER',80,'STEREOのフェーダーを0 dBにしてください。']],hint:'XLR接続だけでは出力されません。ON・STの割り当てと、チャンネル／マスターフェーダーを確認します。'}
];
function grade(q,patches,state){const issues=[];for(const [source,cable,target]of q.expected){if(!patches.some(p=>p.source===source&&p.cable===cable&&p.target===target)){const s=outputs.find(o=>o.id===source),t=ports.find(o=>o.id===target);issues.push(`${s.deviceName} ${s.label}を、${t.ch} ${t.label}へ接続してください。`)}}
 if(patches.length>q.expected.length)issues.push('問題で指定していない接続を外してください。');for(const p of patches){const error=validate(p.source,p.cable,p.target,patches.filter(n=>n!==p));if(error)issues.push(error)}
 for(const [key,value,message]of q.settings){const actual=Number(state[key]??0);if(Math.abs(actual-value)>(key.endsWith('FADER')?0.5:0.05))issues.push(message)}return [...new Set(issues)];}
const api={devices,outputs,ports,cables,questions,validate,describe,grade};if(typeof module!=='undefined'&&module.exports)module.exports=api;root.MG12Patch=api;
})(typeof window!=='undefined'?window:globalThis);
