'use strict';
class MG12PatchBoard {
  constructor(root,options){
    this.root=root;this.options=options;this.model=options.model;this.zoom=1;this.width=1080;this.height=750;this.selected=-1;this.drag=null;this.frame=0;this.positions={};this.defaults={};this.tapSource='';
    try{this.positions=JSON.parse(localStorage.getItem('mg12-patch-layout-v1')||'{}')}catch{}
    root.innerHTML='<div class="patch-world"><svg class="patch-wires" xmlns="http://www.w3.org/2000/svg" aria-label="接続したケーブル"></svg><div class="patch-nodes"></div></div>';
    this.world=root.querySelector('.patch-world');this.svg=root.querySelector('svg');this.nodes=root.querySelector('.patch-nodes');this.terminals=new Map();
    this.build();this.resize();new ResizeObserver(()=>this.resize()).observe(root);root.addEventListener('scroll',()=>this.schedule());
    root.addEventListener('keydown',e=>{if((e.key==='Delete'||e.key==='Backspace')&&this.selected>=0){e.preventDefault();this.options.remove(this.selected);this.select(-1)}});
    root.addEventListener('pointerdown',e=>{if(e.target===this.world||e.target===root||e.target===this.nodes||e.target===this.svg){this.select(-1);this.tapSource='';this.markTargets()}});
    document.addEventListener('keydown',e=>{if(e.key==='Escape')this.cancel()});
  }
  build(){
    this.model.devices.forEach((d,i)=>this.node(d.id,d.name,d.outputs.map(o=>({...o,deviceName:d.name})),true,{x:24,y:[24,140,256,380][i]},d.detail));
    [...new Set(this.model.ports.map(p=>p.ch))].forEach((ch,i)=>this.node(ch,ch,this.model.ports.filter(p=>p.ch===ch),false,{x:i%2?790:510,y:[24,24,162,162,300,300,490,490][i]}));
  }
  node(id,name,ports,output,fallback,detail=''){
    this.defaults[id]=fallback;const saved=this.positions[id];const pos=saved&&Number.isFinite(saved.x)&&Number.isFinite(saved.y)?{x:Math.max(0,Math.min(810,saved.x)),y:Math.max(0,Math.min(580,saved.y))}:fallback;
    const n=document.createElement('section');n.className='patch-node '+(output?'source-node':'input-node');n.dataset.node=id;n.style.left=pos.x+'px';n.style.top=pos.y+'px';
    const head=document.createElement('div');head.className='node-heading';head.tabIndex=0;head.setAttribute('role','button');head.setAttribute('aria-label',name+'を移動');head.textContent=name;
    head.addEventListener('pointerdown',e=>this.beginNode(e,n,id));head.addEventListener('keydown',e=>{const delta={ArrowLeft:[-10,0],ArrowRight:[10,0],ArrowUp:[0,-10],ArrowDown:[0,10]}[e.key];if(delta){e.preventDefault();this.moveNode(n,id,parseFloat(n.style.left)+delta[0],parseFloat(n.style.top)+delta[1]);this.saveLayout()}});n.append(head);
    if(detail){const text=document.createElement('p');text.className='node-detail';text.textContent=detail;n.append(text)}
    for(const p of ports){const row=document.createElement('div');row.className='node-terminal '+(output?'output':'input');row.tabIndex=0;row.dataset.endpoint=p.id;row.dataset.direction=output?'output':'input';row.setAttribute('role','button');row.setAttribute('aria-label',(output?name: p.ch)+' '+p.label+' 端子');
      const pin=document.createElement('span');pin.className='node-pin '+p.connector;const label=document.createElement('span');label.className='node-port-name';label.textContent=p.label;row.append(pin,label);row.addEventListener('pointerdown',e=>this.beginWire(e,row));
      row.addEventListener('click',e=>{if(this.skipClick){this.skipClick=false;return}this.tap(row)});row.addEventListener('keydown',e=>{if(['Enter',' '].includes(e.key)){e.preventDefault();this.tap(row)}});n.append(row);this.terminals.set(p.id,row);
    }this.nodes.append(n);
  }
  setZoom(z){this.zoom=Math.max(.25,Math.min(1.5,z));this.resize()}
  fit(){this.setZoom(Math.min((this.root.clientWidth-20)/this.width,(this.root.clientHeight-20)/this.height));this.root.scrollTo(0,0)}
  resize(){this.world.style.width=this.width*this.zoom+'px';this.world.style.height=this.height*this.zoom+'px';this.nodes.style.width=this.width+'px';this.nodes.style.height=this.height+'px';this.nodes.style.transform=`scale(${this.zoom})`;this.svg.setAttribute('viewBox',`0 0 ${this.width} ${this.height}`);this.svg.style.width=this.width*this.zoom+'px';this.svg.style.height=this.height*this.zoom+'px';this.schedule();document.getElementById('patch-zoom-value').textContent=Math.round(this.zoom*100)+'%'}
  point(clientX,clientY){const r=this.world.getBoundingClientRect();return{x:(clientX-r.left)/this.zoom,y:(clientY-r.top)/this.zoom}}
  endpoint(id){const node=this.terminals.get(id);if(!node)return null;const pin=node.querySelector('.node-pin'),r=pin.getBoundingClientRect();return this.point(r.left+r.width/2,r.top+r.height/2)}
  curve(a,b){const bend=Math.max(65,Math.min(220,Math.abs(b.x-a.x)*.5));return `M ${a.x} ${a.y} C ${a.x+bend} ${a.y}, ${b.x-bend} ${b.y}, ${b.x} ${b.y}`}
  color(source){if(source.endsWith('-r'))return '#ed827a';if(source.endsWith('-l'))return '#e7e2c9';if(source.startsWith('sm57'))return '#83baf2';if(source.startsWith('condenser'))return '#e1c96d';return '#75d2ac'}
  svgEl(tag,attributes={}){const n=document.createElementNS('http://www.w3.org/2000/svg',tag);for(const[k,v]of Object.entries(attributes))n.setAttribute(k,v);return n}
  schedule(){if(!this.frame)this.frame=requestAnimationFrame(()=>{this.frame=0;this.draw()})}
  draw(){this.svg.replaceChildren();const patches=this.options.patches();patches.forEach((p,i)=>{const a=this.endpoint(p.source),b=this.endpoint(p.target);if(!a||!b)return;const d=this.curve(a,b),group=this.svgEl('g',{'data-wire-index':i,class:'wire-group'+(i===this.selected?' selected':'')});
      const hit=this.svgEl('path',{d,class:'wire-hit',tabindex:'0',role:'button','aria-label':this.model.describe(p)+' ケーブルを選択'});hit.addEventListener('pointerdown',e=>e.stopPropagation());hit.addEventListener('click',()=>this.select(i));hit.addEventListener('keydown',e=>{if(['Enter',' '].includes(e.key)){e.preventDefault();this.select(i)}if(['Delete','Backspace'].includes(e.key)){e.preventDefault();this.options.remove(i);this.select(-1)}});
      const line=this.svgEl('path',{d,class:'wire-line',stroke:this.color(p.source)});if(this.drag?.replace===i)group.style.opacity='.25';group.append(hit,line);
      const label=this.svgEl('text',{x:(a.x+b.x)/2,y:(a.y+b.y)/2-7,class:'wire-label'});label.textContent={xlr:'XLR',rca:'RCA','xlr-trs':'XLR → TRS','rca-ts':'RCA → TS',trs:'TRS'}[p.cable];group.append(label);this.svg.append(group);
    });
    if(this.drag?.kind==='wire'&&this.drag.moved){const p=this.point(this.drag.clientX,this.drag.clientY),fixed=this.endpoint(this.drag.fixed);if(fixed){const a=this.drag.output?fixed:p,b=this.drag.output?p:fixed;this.svg.append(this.svgEl('path',{d:this.curve(a,b),class:'wire-preview',stroke:this.color(this.drag.source||'')}))}}
    this.markTargets();
  }
  sync(){if(this.selected>=this.options.patches().length)this.select(-1);this.terminals.forEach((row,id)=>{const p=this.options.patches().find(p=>p.source===id||p.target===id);row.classList.toggle('occupied',!!p);row.classList.toggle('needs-power',!!p&&!!this.options.warning(p));row.setAttribute('aria-pressed',String(this.tapSource===id))});this.schedule()}
  markTargets(){const drag=this.drag?.kind==='wire'&&this.drag.moved?this.drag:null;this.terminals.forEach((row,id)=>{let source=drag?.source||this.tapSource,target=id,candidate=false;if(drag&&!drag.output){source=id;target=drag.target;candidate=row.dataset.direction==='output'}else candidate=!!source&&row.dataset.direction==='input';const src=this.model.outputs.find(o=>o.id===source),dest=this.model.ports.find(p=>p.id===target),cable=this.model.cables.find(c=>c.from===src?.connector&&c.to===dest?.connector),others=this.options.patches().filter((_,i)=>i!==drag?.replace);const valid=candidate&&!!cable&&!this.model.validate(source,cable.id,target,others);row.classList.toggle('drop-ok',valid);row.classList.toggle('drop-no',candidate&&!valid)})}
  select(index){this.selected=index;this.options.select(index);this.schedule()}
  tap(row){if(row.dataset.direction==='output'){this.tapSource=row.dataset.endpoint;this.options.message('接続先の端子へドラッグするか、入力端子をタップしてください。');this.sync()}else if(this.tapSource){this.options.connect(this.tapSource,row.dataset.endpoint);this.tapSource='';this.sync()}}
  beginWire(e,row){if(e.button!==0||this.drag)return;e.preventDefault();row.focus({preventScroll:true});row.setPointerCapture(e.pointerId);const id=row.dataset.endpoint,output=row.dataset.direction==='output',existing=this.options.patches().findIndex(p=>output?p.source===id:p.target===id),old=this.options.patches()[existing];
    this.drag={kind:'wire',output:output||existing>=0,fixed:output?id:existing>=0?old.source:id,source:output?id:existing>=0?old.source:null,target:output?null:id,replace:existing,moved:false,startX:e.clientX,startY:e.clientY,clientX:e.clientX,clientY:e.clientY,row,pointer:e.pointerId};
    const move=v=>{if(v.pointerId!==e.pointerId)return;this.drag.clientX=v.clientX;this.drag.clientY=v.clientY;if(Math.hypot(v.clientX-e.clientX,v.clientY-e.clientY)>4){this.drag.moved=true;this.tapSource=''}this.schedule()};
    const end=v=>{if(!this.drag||v.pointerId!==e.pointerId)return;const drag=this.drag;this.cleanupDrag(row,move,end);if(drag.moved){this.skipClick=true;const endRow=document.elementsFromPoint(v.clientX,v.clientY).map(n=>n.closest?.('.node-terminal')).find(n=>n&&this.root.contains(n));if(endRow){const direction=endRow.dataset.direction,endId=endRow.dataset.endpoint;if(drag.output&&direction==='input')this.options.connect(drag.source,endId,drag.replace);else if(!drag.output&&direction==='output')this.options.connect(endId,drag.target,drag.replace);else this.options.message('機材の出力とMG12の入力をつないでください。','incorrect')}else this.options.message('接続先の端子で指を離してください。')}this.schedule()};
    this.drag.cleanup=()=>{row.removeEventListener('pointermove',move);row.removeEventListener('pointerup',end);row.removeEventListener('pointercancel',cancel)};const cancel=()=>this.cancel();row.addEventListener('pointermove',move);row.addEventListener('pointerup',end);row.addEventListener('pointercancel',cancel);this.autoScroll();
  }
  cleanupDrag(row,move,end){const d=this.drag;d?.cleanup?.();this.drag=null;cancelAnimationFrame(this.scrollFrame);if(d&&row.hasPointerCapture(d.pointer))row.releasePointerCapture(d.pointer)}
  cancel(){if(this.drag){const d=this.drag;d.cleanup?.();this.drag=null;cancelAnimationFrame(this.scrollFrame);if(d.row.hasPointerCapture(d.pointer))d.row.releasePointerCapture(d.pointer);this.schedule()}}
  autoScroll(){if(this.drag?.kind!=='wire')return;const r=this.root.getBoundingClientRect(),d=this.drag;let dx=0,dy=0;if(d.clientX<r.left+35)dx=-10;if(d.clientX>r.right-35)dx=10;if(d.clientY<r.top+35)dy=-10;if(d.clientY>r.bottom-35)dy=10;if(d.moved&&(dx||dy)){this.root.scrollBy(dx,dy);this.schedule()}this.scrollFrame=requestAnimationFrame(()=>this.autoScroll())}
  beginNode(e,node,id){if(e.button!==0||this.drag)return;e.preventDefault();const row=e.currentTarget;row.focus({preventScroll:true});row.setPointerCapture(e.pointerId);const start={x:parseFloat(node.style.left),y:parseFloat(node.style.top)},zoom=this.zoom;this.drag={kind:'node',row,pointer:e.pointerId};
    const move=v=>{this.moveNode(node,id,start.x+(v.clientX-e.clientX)/zoom,start.y+(v.clientY-e.clientY)/zoom)};const end=()=>{this.drag?.cleanup?.();this.drag=null;if(row.hasPointerCapture(e.pointerId))row.releasePointerCapture(e.pointerId);this.saveLayout()};this.drag.cleanup=()=>{row.removeEventListener('pointermove',move);row.removeEventListener('pointerup',end);row.removeEventListener('pointercancel',end)};row.addEventListener('pointermove',move);row.addEventListener('pointerup',end);row.addEventListener('pointercancel',end);
  }
  moveNode(node,id,x,y){const pos={x:Math.max(0,Math.min(this.width-node.offsetWidth,x)),y:Math.max(0,Math.min(this.height-node.offsetHeight,y))};node.style.left=pos.x+'px';node.style.top=pos.y+'px';this.positions[id]=pos;this.schedule()}
  saveLayout(){try{localStorage.setItem('mg12-patch-layout-v1',JSON.stringify(this.positions))}catch{}}
  resetLayout(){this.positions={};this.nodes.querySelectorAll('[data-node]').forEach(n=>{const p=this.defaults[n.dataset.node];this.moveNode(n,n.dataset.node,p.x,p.y)});this.saveLayout()}
  focusTarget(id){this.schedule();const row=this.terminals.get(id);if(row)row.scrollIntoView({block:'nearest',inline:'nearest'})}
}
window.MG12PatchBoard=MG12PatchBoard;
