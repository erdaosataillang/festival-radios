'use strict';
(function(root){
  class MeterEnvelope {
    constructor(){this.level=-80;this.held=-80;this.holdUntil=0;this.time=null}
    step(db,time){const target=Number.isFinite(db)?Math.max(-80,Math.min(24,db)):-80;const dt=this.time===null?0:Math.max(0,(time-this.time)/1000);this.time=time;
      this.level=Math.max(target,this.level-32*dt);
      if(target>=this.held){this.held=target;this.holdUntil=time+900}else if(time>this.holdUntil)this.held=Math.max(this.level,this.held-24*dt);
      return {level:this.level,held:this.held};
    }
  }
  // A zero-gain destination keeps analysis branches rendering even while listening is muted.
  class AudioMeterBank {
    constructor(ctx){this.ctx=ctx;this.sink=ctx.createGain();this.sink.gain.value=0;this.sink.connect(ctx.destination)}
    analyser(from){const n=this.ctx.createAnalyser();n.fftSize=2048;n.smoothingTimeConstant=0;from.connect(n);n.connect(this.sink);return {node:n,samples:new Float32Array(n.fftSize),envelope:new MeterEnvelope()}}
    mono(from){return this.analyser(from)}
    stereo(from){const input=this.ctx.createGain();input.channelCount=2;input.channelCountMode='explicit';from.connect(input);const split=this.ctx.createChannelSplitter(2);input.connect(split);return [0,1].map(i=>{const tap=this.ctx.createGain();split.connect(tap,i);return this.analyser(tap)})}
    sample(meter,time){meter.node.getFloatTimeDomainData(meter.samples);let peak=0;for(const v of meter.samples)peak=Math.max(peak,Math.abs(v));const raw=peak>0?20*Math.log10(peak):-Infinity;return {...meter.envelope.step(raw,time),raw}}
  }
  function routingHint(state,inputs,panelPeak){const on=(ch,n)=>!!state[ch+'_'+n],fader=ch=>Number(state[ch+'_FADER']||0);const all=inputs.filter(s=>s.playing);
    if(!inputs.length)return '音声を追加すると、各CHの入力レベルを確認できます。';
    if(!all.length)return '再生が一時停止中です。入力欄の「再生」を押してください。';
    const active=all.filter(s=>s.raw>-70);
    if(!active.length)return '入力信号が小さいか無音です。マイク・元の音量・入力調整を確認してください。';
    const pfl=Object.keys(state).some(k=>k.endsWith('_PFL')&&state[k]);if(pfl)return panelPeak>-70?'PFLを表示中 · チャンネルフェーダー前の信号です。':'PFLを選択したCHに信号が届いていません。';
    if(!on('STEREO','ON'))return '入力は来ていますが、STEREOのONがOFFです。';
    if(fader('STEREO')<=0)return '入力は来ていますが、STEREOフェーダーが最下部です。';
    const route=s=>on(s.ch,'ON')&&fader(s.ch)>0&&(on(s.ch,'ST')||(on(s.ch,'1-2')&&on('GROUP 1-2','ON')&&fader('GROUP 1-2')>0&&on('GROUP 1-2','ST')));
    if(!active.some(route)){const s=active[0];if(!on(s.ch,'ON'))return s.ch+'に入力がありますが、CHのONがOFFです。';if(fader(s.ch)<=0)return s.ch+'に入力がありますが、CHフェーダーが最下部です。';if(on(s.ch,'1-2'))return 'GROUP経由です。GROUPのON・フェーダー・ST割り当てを確認してください。';return s.ch+'のST割り当てがOFFです。';}
    return panelPeak>-60?'STEREO出力を表示中 · 端末の消音・音量には影響されません。':'STEREO出力が小さめです。GAINやフェーダーを確認してください。';
  }
  const api={MeterEnvelope,AudioMeterBank,routingHint};if(typeof module!=='undefined'&&module.exports)module.exports=api;Object.assign(root,api);
})(typeof window!=='undefined'?window:globalThis);
