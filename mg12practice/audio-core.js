'use strict';
// Signal graph shared by real-time playback and offline audio verification.
class MixerAudioCore {
  constructor(ctx, channels, read) {
    this.ctx=ctx;this.read=read;this.labels=channels;this.strips=[];
    this.stereoBus=ctx.createGain();this.groupBus=ctx.createGain();this.pflBus=ctx.createGain();this.monitorBus=ctx.createGain();
    this.stereo=this.gain(this.stereoBus);this.group=this.gain(this.groupBus);this.groupToST=this.gain(this.group,this.stereoBus);
    this.auxBuses=[ctx.createGain(),ctx.createGain()];this.aux=this.auxBuses.map(n=>this.gain(n));
    this.stMonitor=this.gain(this.stereo,this.monitorBus);this.groupMonitor=this.gain(this.group,this.monitorBus);this.pflMonitor=this.gain(this.pflBus,this.monitorBus);
    this.monitor=this.gain(this.monitorBus);this.phones=this.gain(this.monitorBus);
    this.panelMeterBus=ctx.createGain();this.stMeter=this.gain(this.stereo,this.panelMeterBus);this.pflMeter=this.gain(this.pflBus,this.panelMeterBus);
    this.outputs={ST:this.stereo,GROUP:this.group,AUX1:this.aux[0],AUX2:this.aux[1],MONITOR:this.monitor,PHONES:this.phones};
    channels.forEach((ch,i)=>{
      const input=ctx.createGain(),trim=this.gain(input),hpf=ctx.createBiquadFilter();hpf.type='allpass';hpf.frequency.value=80;hpf.Q.value=Math.SQRT1_2;trim.connect(hpf);
      const comp=ctx.createDynamicsCompressor();comp.ratio.value=1;comp.threshold.value=0;comp.knee.value=0;comp.attack.value=.003;comp.release.value=.18;hpf.connect(comp);
      const low=ctx.createBiquadFilter();low.type='lowshelf';low.frequency.value=100;comp.connect(low);
      const mid=ctx.createBiquadFilter();mid.type='peaking';mid.frequency.value=2500;mid.Q.value=1;low.connect(mid);
      const high=ctx.createBiquadFilter();high.type='highshelf';high.frequency.value=10000;mid.connect(high);
      const on=this.gain(high),fader=this.gain(on),pan=ctx.createStereoPanner();fader.connect(pan);
      const splitter=ctx.createChannelSplitter(2),merger=ctx.createChannelMerger(2),left=ctx.createGain(),right=ctx.createGain(),stereoInput=ctx.createGain();
      stereoInput.channelCount=2;stereoInput.channelCountMode='explicit';fader.connect(stereoInput);stereoInput.connect(splitter);splitter.connect(left,0);splitter.connect(right,1);left.connect(merger,0,0);right.connect(merger,0,1);
      const panPath=this.gain(pan),balPath=this.gain(merger),routing=ctx.createGain();panPath.connect(routing);balPath.connect(routing);
      const st=this.gain(routing,this.stereoBus),group=this.gain(routing,this.groupBus),pfl=this.gain(high,this.pflBus);
      const auxPre=this.gain(on,this.auxBuses[0]),auxPost=this.gain(fader,this.auxBuses[0]),aux2=this.gain(fader,this.auxBuses[1]);
      const analyser=ctx.createAnalyser();analyser.fftSize=256;high.connect(analyser);
      this.strips.push({ch,i,input,trim,hpf,comp,low,mid,high,on,fader,pan,left,right,panPath,balPath,st,group,pfl,auxPre,auxPost,aux2,analyser,mono:i<4});
    });this.update(true);
  }
  gain(from,to){const n=this.ctx.createGain();n.gain.value=0;if(from)from.connect(n);if(to)n.connect(to);return n}
  param(p,v,instant){if(instant)p.value=v;else{p.cancelScheduledValues(this.ctx.currentTime);p.setTargetAtTime(v,this.ctx.currentTime,.012)}}
  static db(v){return v===-Infinity?0:Math.pow(10,v/20)}
  static fader(v){const p=[[0,-80],[4,-60],[12,-40],[23,-30],[34,-25],[46,-20],[57,-15],[67,-10],[74,-5],[80,0],[90,5],[100,10]];if(v<=0)return 0;for(let i=1;i<p.length;i++)if(v<=p[i][0])return MixerAudioCore.db(p[i-1][1]+(p[i][1]-p[i-1][1])*(v-p[i-1][0])/(p[i][0]-p[i-1][0]));return MixerAudioCore.db(10)}
  update(instant=false){const r=this.read, val=(ch,n,d=0)=>Number(r(ch+'_'+n)??d),put=(p,v)=>this.param(p,v,instant),send=v=>v<=0?0:MixerAudioCore.db(-40+v*5);
    const anyPFL=this.labels.some(ch=>val(ch,'PFL'));
    this.strips.forEach(s=>{const v=n=>val(s.ch,n);put(s.trim.gain,MixerAudioCore.db((s.i<6?v('GAIN')-20:0)-(v('PAD')?26:0)));
      s.hpf.type=v('HPF')?'highpass':'allpass';const c=s.i<4?v('COMP'):0;put(s.comp.threshold,-c*4);put(s.comp.ratio,1+c*.9);put(s.comp.knee,c?15:0);
      put(s.low.gain,v('LOW'));put(s.mid.gain,s.i<6?v('MID'):0);put(s.high.gain,v('HIGH'));put(s.on.gain,v('ON')?1:0);put(s.fader.gain,MixerAudioCore.fader(v('FADER')));
      const pan=val(s.ch,s.i<4?'PAN':s.i<6?'PAN/BAL':'BAL')/50;s.pan.channelCountMode='explicit';s.pan.channelCount=s.mono?1:2;put(s.pan.pan,pan);put(s.left.gain,pan>0?Math.cos(pan*Math.PI/2):1);put(s.right.gain,pan<0?Math.cos(-pan*Math.PI/2):1);
      put(s.panPath.gain,s.mono?1:0);put(s.balPath.gain,s.mono?0:1);put(s.st.gain,v('ST')?1:0);put(s.group.gain,v('1-2')?1:0);put(s.pfl.gain,v('PFL')?1:0);
      put(s.auxPre.gain,v('PRE')?send(v('AUX1')):0);put(s.auxPost.gain,v('PRE')?0:send(v('AUX1')));put(s.aux2.gain,send(v('AUX2')));
    });
    put(this.group.gain,val('GROUP 1-2','ON')?MixerAudioCore.fader(val('GROUP 1-2','FADER')):0);put(this.groupToST.gain,val('GROUP 1-2','ST')?1:0);
    put(this.stereo.gain,val('STEREO','ON')?MixerAudioCore.fader(val('STEREO','FADER')):0);this.aux.forEach((n,i)=>put(n.gain,send(val('SEND MASTER','AUX'+(i+1)))));
    put(this.stMonitor.gain,!anyPFL&&!val('MONITOR','SOURCE')?1:0);put(this.groupMonitor.gain,!anyPFL&&val('MONITOR','SOURCE')?1:0);put(this.pflMonitor.gain,anyPFL?1:0);
    put(this.stMeter.gain,anyPFL?0:1);put(this.pflMeter.gain,anyPFL?1:0);
    put(this.monitor.gain,send(val('MONITOR','LEVEL')));put(this.phones.gain,send(val('PHONES','LEVEL')));this.anyPFL=anyPFL;
  }
}
window.MixerAudioCore=MixerAudioCore;
