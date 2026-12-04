/* Shared speech energy for the local Panda/orb preview. No speech recognition,
   recording, service or transmission. Microphone capture is explicit and local. */
(() => {
 'use strict';
 const clamp=x=>Math.max(0,Math.min(1,Number.isFinite(x)?x:0));
 const smooth=x=>{x=clamp(x);return x*x*(3-2*x);};
 let speech=null,pandaAudio=null,mic=null,request=0;
 function plan(text){
  let time=0;const segments=[];
  for(const token of String(text||'').match(/[\p{L}\p{N}]+(?:['’][\p{L}]+)*|[.,!?;:…—]/gu)||[]){
   if(/^[.,!?;:…—]$/.test(token)){time+=/[.!?…]/.test(token)?300:150;continue;}
   const vowels=token.toLowerCase().match(/[aeiouy]+/g)||['e'];
   const duration=Math.max(190,Math.min(480,180+vowels.length*65));
   segments.push({start:time,end:time+duration,round:/[ou]/i.test(vowels[0])?.95:.12,syllables:vowels.length});time+=duration;
  }
  return{segments,duration:time};
 }
 function setPandaAudio(audio){pandaAudio=audio;}
 function startSpeech(text){
  stopMicrophone();const p=plan(text),sample=window.GetA5PandaSample;
  const duration=pandaAudio?(Number.isFinite(pandaAudio.duration)?pandaAudio.duration*1000:sample?.durationMs||p.duration):p.duration;
  speech={...p,start:performance.now(),duration};return duration;
 }
 function stopSpeech(){speech=null;if(pandaAudio){pandaAudio.pause();try{pandaAudio.currentTime=0;}catch{}pandaAudio=null;}}
 function stopMicrophone(){
  request++;const old=mic;mic=null;
  if(old){old.stream.getTracks().forEach(track=>track.stop());try{old.source.disconnect();old.analyser.disconnect();}catch{}void old.context.close().catch(()=>{});}
 }
 function stop(){stopMicrophone();stopSpeech();}
 async function startMicrophone(){
  stop();const token=request;
  if(!navigator.mediaDevices?.getUserMedia)throw new Error('Microphone access is unavailable. Try a supported browser on localhost or HTTPS.');
  const stream=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true,noiseSuppression:true,autoGainControl:true},video:false});
  if(token!==request||document.hidden){stream.getTracks().forEach(t=>t.stop());return false;}
  let context,source,analyser;
  try{
   const Context=window.AudioContext||window.webkitAudioContext;
   if(!Context)throw new Error('Audio analysis is unavailable in this browser.');
   context=new Context();analyser=context.createAnalyser();analyser.fftSize=1024;analyser.smoothingTimeConstant=.35;
   source=context.createMediaStreamSource(stream);source.connect(analyser); // Never monitor the microphone through speakers.
   mic={stream,source,analyser,context,data:new Float32Array(analyser.fftSize)};
   await context.resume();
   if(token!==request||document.hidden){stopMicrophone();return false;}
   return true;
  }catch(error){
   stream.getTracks().forEach(t=>t.stop());try{source?.disconnect();analyser?.disconnect();}catch{}
   if(context&&context.state!=='closed')void context.close().catch(()=>{});if(mic?.stream===stream)mic=null;throw error;
  }
 }
 function read(){
  if(document.hidden)return{level:0,roundness:0,source:'none'};
  if(mic){
   mic.analyser.getFloatTimeDomainData(mic.data);let squares=0;for(const n of mic.data)squares+=n*n;
   const rms=Math.sqrt(squares/mic.data.length),level=rms<=.012?0:Math.pow(clamp((rms-.012)/.208),.72);
   return{level,roundness:.4,source:'student'};
  }
  if(!speech)return{level:0,roundness:0,source:'none'};
  const sample=window.GetA5PandaSample;
  const time=pandaAudio?pandaAudio.currentTime*1000:performance.now()-speech.start;
  if(time>=speech.duration||pandaAudio&&(pandaAudio.paused||pandaAudio.ended))return{level:0,roundness:0,source:'none'};
  const nominal=speech.segments.at(-1)?.end||1;
  const t=pandaAudio?time/Math.max(1,speech.duration)*nominal:time;
  const index=speech.segments.findIndex(s=>t>=s.start&&t<s.end),part=speech.segments[index];
  let roundness=.3,level=0;
  if(part){
   const phase=(t-part.start)/(part.end-part.start),next=speech.segments[index+1];
   roundness=part.round+((next?.round??part.round)-part.round)*smooth((phase-.55)/.45);
   const syllable=.5+.5*Math.sin(phase*Math.PI*2*Math.max(1,part.syllables)-Math.PI/2);
   const begin=index===0||part.start-speech.segments[index-1].end>80;
   const end=!next||next.start-part.end>80;
   level=(.22+.64*syllable)*(begin?smooth((t-part.start)/85):1)*(end?smooth((part.end-t)/100):1);
  }
  if(pandaAudio&&sample){
   const position=time/sample.stepMs,i=Math.floor(position),f=position-i;
   level=(sample.values[i]||0)*(1-f)+(sample.values[i+1]||0)*f;
  }
  return{level:clamp(level),roundness:clamp(roundness),source:'panda'};
 }
 document.addEventListener('visibilitychange',()=>{if(document.hidden)stop();});
 window.addEventListener('pagehide',stop);
 window.GetA5SpeechSignal=Object.freeze({read,startSpeech,setPandaAudio,startMicrophone,stopSpeech,stop});
})();
