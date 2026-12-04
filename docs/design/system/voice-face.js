/* Continuous SVG jaw geometry driven by the shared speech signal. Text demos
   are heuristic; supplied audio envelopes are amplitude-driven, not phonemes.
   mount(element) → {speak(text):durationMs,setState,setActive,destroy}. */
(() => {
 'use strict';
 const mounted=new Map(),reduce=matchMedia('(prefers-reduced-motion: reduce)');
 const names=new Set(['idle','listening','thinking','speaking']);
 const attrs=['data-g5-face-ready','data-g5-face-state','data-g5-face-active','data-g5-face-mouth','data-g5-face-blink'];
 const variables=['--g5-face-gaze-x','--g5-face-gaze-y','--g5-face-presence-angle','--g5-face-presence-pitch','--g5-face-emphasis-angle','--g5-face-emphasis-pitch'];
 let nextMouthId=0;
 function mount(element){
  if(!element?.querySelector)throw new TypeError('A Panda face element is required');
  if(mounted.has(element))return mounted.get(element);
  const events=new AbortController(),options={signal:events.signal,passive:true};
  const mouthSvg=element.querySelector('.voice-mouth');
  if(!mouthSvg?.replaceChildren)throw new TypeError('The existing mouth SVG is required');
  const originalMouth=[...mouthSvg.childNodes];
  const make=name=>document.createElementNS('http://www.w3.org/2000/svg',name);
  const defs=make('defs'),clip=make('clipPath'),clipShape=make('path'),aperture=make('path'),interior=make('g'),teeth=make('path'),tongue=make('ellipse');
  const mouthId=`g5-face-mouth-${++nextMouthId}`;clip.id=mouthId;clip.setAttribute('clipPathUnits','userSpaceOnUse');clip.append(clipShape);defs.append(clip);
  aperture.setAttribute('class','g5-face-aperture');interior.setAttribute('clip-path',`url(#${mouthId})`);teeth.setAttribute('class','g5-face-teeth');tongue.setAttribute('class','g5-face-tongue');interior.append(teeth,tongue);mouthSvg.replaceChildren(defs,aperture,interior);

  const original=Object.fromEntries(attrs.map(name=>[name,element.getAttribute(name)]));
  const oldVars=variables.map(name=>[name,element.style.getPropertyValue(name),element.style.getPropertyPriority(name)]);
  let dead=false,enabled=false,pagePaused=false,onscreen=false,visible=false,state='idle',speech=null,version=0;
  let timers=new Set(),ancestors=[],lastPointer=-Infinity;
  let mouthFrame=0,lastFrame=0,jaw=0,roundness=0,mouthWidth=1;
  let pointerReturn=0,lookIndex=0,lastLevel=0,lastAccent=-Infinity,accent=null,headAngle=0,headPitch=0,pauseSince=0,wasPaused=true;
  const now=()=>performance.now();
  const available=()=>!dead&&enabled&&!pagePaused&&visible&&onscreen&&!document.hidden&&element.isConnected&&!element.hasAttribute('data-head-failed');
  const clamp=value=>Math.max(0,Math.min(1,Number(value)||0));
  function readSignal(){try{return window.GetA5SpeechSignal?.read?.()||{level:0,roundness:0,source:'none'};}catch{return{level:0,roundness:0,source:'none'};}}
  function renderMouth(){
   const cx=204.5,half=22.5*mouthWidth,left=cx-half,right=cx+half,y=249,smile=15*(1-jaw);
   const upper=y+smile-jaw*(10+6*roundness),lower=y+smile+jaw*(24+7*roundness),c1=left+half*.67,c2=right-half*.67;
   const n=value=>value.toFixed(3);
   const d=`M${n(left)} ${y}C${n(c1)} ${n(upper)} ${n(c2)} ${n(upper)} ${n(right)} 248C${n(c2)} ${n(lower)} ${n(c1)} ${n(lower)} ${n(left)} ${y}Z`;
   // At zero jaw the curves coincide: the same stroked aperture is the seam.
   aperture.setAttribute('d',d);clipShape.setAttribute('d',d);
   teeth.setAttribute('d',`M${n(left)} ${y}C${n(c1)} ${n(upper)} ${n(c2)} ${n(upper)} ${n(right)} 248L${n(right)} 252.5C${n(c2)} ${n(upper+4.5)} ${n(c1)} ${n(upper+4.5)} ${n(left)} 253.5Z`);
   teeth.setAttribute('opacity',String(jaw*.7));
   tongue.setAttribute('cx',String(cx));tongue.setAttribute('cy',n(lower-3-jaw*3));tongue.setAttribute('rx',n(half*.65));tongue.setAttribute('ry',n(3+jaw*4));
  }
  function stopMouth(){if(mouthFrame)cancelAnimationFrame(mouthFrame);mouthFrame=0;lastFrame=0;lastLevel=0;accent=null;headAngle=0;headPitch=0;pauseSince=0;wasPaused=true;emphasis(0,0);}
  function closeMouth(){stopMouth();jaw=0;roundness=0;mouthWidth=1;renderMouth();}
  function mouthTick(time){
   mouthFrame=0;
   if(!speech||state!=='speaking'||!available()||reduce.matches)return;
   const signal=readSignal(),panda=signal.source==='panda';
   if(signal.source==='student'){closeMouth();return;}
   if(panda)speech.seen=true;
   const level=panda?clamp(signal.level):0,targetRound=panda?clamp(signal.roundness):0;
   const dt=lastFrame?Math.max(0,Math.min(.05,(time-lastFrame)/1000)):1/60;lastFrame=time;
   const targetJaw=Math.pow(level,.78);
   jaw+=(targetJaw-jaw)*(1-Math.exp(-dt*(targetJaw>jaw?30:20)));
   roundness+=(targetRound-roundness)*(1-Math.exp(-dt*24));
   mouthWidth+=((1-.32*roundness+.08*jaw)-mouthWidth)*(1-Math.exp(-dt*22));renderMouth();
   speakingPresence(time,dt,level);
   if(!panda&&jaw<.002&&(speech.seen||now()-speech.started>1000)){closeMouth();return;}
   mouthFrame=requestAnimationFrame(mouthTick);
  }
  function random(min,max){return min+Math.random()*(max-min);}
  function gaze(x=.75,y=.3){
   // Both pupils receive the same bounded offset: they never turn inward independently.
   const length=Math.max(1,Math.hypot(x/2.25,y/1.7));
   element.style.setProperty('--g5-face-gaze-x',`${(x/length).toFixed(2)}px`);
   element.style.setProperty('--g5-face-gaze-y',`${(y/length).toFixed(2)}px`);
  }
  function presence(angle=0,pitch=0){element.style.setProperty('--g5-face-presence-angle',`${angle.toFixed(3)}deg`);element.style.setProperty('--g5-face-presence-pitch',`${pitch.toFixed(3)}deg`);}
  function emphasis(angle=0,pitch=0){element.style.setProperty('--g5-face-emphasis-angle',`${angle.toFixed(3)}deg`);element.style.setProperty('--g5-face-emphasis-pitch',`${pitch.toFixed(3)}deg`);}
  function speakingPresence(time,dt,level){
   const clock=now();
   if(level<.055){if(!pauseSince)pauseSince=clock;if(clock-pauseSince>170)wasPaused=true;}
   else{
    pauseSince=0;
    if(clock-lastAccent>random(650,1050)&&(wasPaused||level-lastLevel>.10)&&level>.14){
     lastAccent=clock;wasPaused=false;
     accent={started:time,duration:random(420,600),angle:(lookIndex++%2?-1:1)*random(.55,.95),pitch:random(1.6,2.7)};
    }
   }
   lastLevel=level;
   let targetAngle=0,targetPitch=0;
   if(accent){const p=(time-accent.started)/accent.duration;if(p>=1)accent=null;else{const envelope=Math.sin(Math.PI*Math.max(0,p));targetAngle=accent.angle*envelope;targetPitch=accent.pitch*envelope;}}
   const response=1-Math.exp(-dt*13);headAngle+=(targetAngle-headAngle)*response;headPitch+=(targetPitch-headPitch)*response;
   emphasis(headAngle,headPitch);
  }
  function clear(){version++;for(const timer of timers)clearTimeout(timer);timers.clear();pointerReturn=0;element.dataset.g5FaceBlink='false';gaze(.65,.25);presence();closeMouth();}
  function later(fn,delay){
   if(!available()||reduce.matches)return 0;
   const token=version;const timer=setTimeout(()=>{timers.delete(timer);if(token===version&&available()&&!reduce.matches)fn();},Math.max(0,delay));timers.add(timer);return timer;
  }
  function cancelLater(timer){if(!timer)return;clearTimeout(timer);timers.delete(timer);}
  function blink(){
   if(!available()||reduce.matches)return;
   element.dataset.g5FaceBlink='true';
   later(()=>{element.dataset.g5FaceBlink='false';},random(100,145));
  }
  function queueBlink(first=false){
   later(()=>{blink();if(Math.random()<.14)later(blink,230);queueBlink();},first?random(600,1150):random(3700,7800));
  }
  function queueLook(first=false){
   later(()=>{
    if(now()-lastPointer>1000){
     const side=lookIndex++%2?-1:1;
     const thinking=state==='thinking',listening=state==='listening';
     gaze(thinking?-1.65:side*random(1.25,2.0),thinking?-1.05:listening?.55:random(-.15,.55));
     presence(side*(thinking?.85:listening?.65:.45),thinking?-1.4:listening?1.2:.45);
     later(()=>{if(now()-lastPointer>700)gaze();presence();},random(850,1400));
    }
    queueLook();
   },first?random(1350,2300):random(4700,8900));
  }
  function expression(){
   if(!available()||reduce.matches)return;
   gaze(state==='thinking'?-1.25:.9,state==='thinking'?-.75:.35);
   queueBlink(true);queueLook(true);
  }
  function syncSpeech(){
   if(!speech||state!=='speaking'||!available())return;
   if(reduce.matches){const signal=readSignal();jaw=signal.source==='panda'?.2:0;roundness=.4;mouthWidth=.9;renderMouth();return;}
   if(!mouthFrame)mouthFrame=requestAnimationFrame(mouthTick);
  }
  function readVisible(){
   if(!element.isConnected)return false;
   for(const node of ancestors){if(node.hidden||node.inert)return false;const css=getComputedStyle(node);if(css.display==='none'||css.visibility==='hidden'||css.contentVisibility==='hidden')return false;}
   return true;
  }
  function refresh(){
   if(dead)return;
   if(!element.isConnected){destroy();return;}
   const next=readVisible();visible=next;clear();element.dataset.g5FaceActive=String(available());
   if(!available())return;
   expression();if(state==='speaking')syncSpeech();
  }
  function setState(value){
   if(dead)return;
   const next=names.has(value)?value:'idle';
   if(next===state)return;
   state=next;if(state!=='speaking')speech=null;
   element.dataset.g5FaceState=state;refresh();
  }
  function setActive(value){if(dead)return;const next=Boolean(value);if(enabled===next)return;enabled=next;refresh();}
  function speak(text){
   if(dead)return 0;
   clear();state='speaking';element.dataset.g5FaceState=state;
   let duration=0;
   try{duration=Math.max(0,Number(window.GetA5SpeechSignal?.startSpeech?.(String(text??'')))||0);}catch{duration=0;}
   speech=Number.isFinite(duration)&&duration>0?{duration,started:now(),seen:false}:null;
   element.dataset.g5FaceActive=String(available());
   if(available()){expression();syncSpeech();}
   return speech?duration:0;
  }
  const observer=new MutationObserver(()=>{if(dead)return;if(!element.isConnected){destroy();return;}const chain=[];for(let node=element;node&&node.nodeType===1;node=node.parentElement)chain.push(node);if(chain.length!==ancestors.length||chain.some((node,index)=>node!==ancestors[index]))watch();refresh();});
  function watch(){observer.disconnect();ancestors=[];for(let node=element;node&&node.nodeType===1;node=node.parentElement){ancestors.push(node);observer.observe(node,{attributes:true,childList:true,attributeFilter:node===element?['hidden','class','data-head-failed']:['hidden','inert','class','style']});}}
  const intersection=new IntersectionObserver(entries=>{onscreen=entries[0].isIntersecting;refresh();});intersection.observe(element);
  document.addEventListener('pointermove',event=>{
   if(event.pointerType!=='mouse'||!available()||reduce.matches)return;
   const rect=element.getBoundingClientRect();if(!rect.width||!rect.height)return;
   const dx=(event.clientX-rect.left-rect.width*.5)/(rect.width*1.8),dy=(event.clientY-rect.top-rect.height*.48)/(rect.height*1.8),length=Math.max(1,Math.hypot(dx,dy));
   lastPointer=now();gaze(.4+dx/length*Math.min(2.0,Math.max(1.2,rect.width*.012)),.15+dy/length*Math.min(1.5,Math.max(1,rect.height*.009)));
   cancelLater(pointerReturn);pointerReturn=later(()=>{pointerReturn=0;gaze();},1250);
  },options);
  document.addEventListener('pointerleave',()=>{if(available()&&!reduce.matches){cancelLater(pointerReturn);pointerReturn=0;gaze();}},options);
  document.addEventListener('visibilitychange',refresh,options);reduce.addEventListener('change',refresh,options);window.addEventListener('resize',refresh,options);
  window.addEventListener('pagehide',event=>{if(event.persisted){pagePaused=true;refresh();}else destroy();},options);
  window.addEventListener('pageshow',()=>{pagePaused=false;refresh();},options);
  function destroy(){
   if(dead)return;clear();dead=true;speech=null;events.abort();observer.disconnect();intersection.disconnect();
   mouthSvg.replaceChildren(...originalMouth);
   for(const name of attrs){if(original[name]===null)element.removeAttribute(name);else element.setAttribute(name,original[name]);}
   for(const[name,value,priority]of oldVars){if(value)element.style.setProperty(name,value,priority);else element.style.removeProperty(name);}
   mounted.delete(element);
  }
  const handle=Object.freeze({speak,setState,setActive,destroy});mounted.set(element,handle);
  element.dataset.g5FaceReady='true';element.dataset.g5FaceState='idle';element.dataset.g5FaceActive='false';element.dataset.g5FaceMouth='continuous';renderMouth();watch();return handle;
 }
 window.GetA5VoiceFace=Object.freeze({mount});
})();
