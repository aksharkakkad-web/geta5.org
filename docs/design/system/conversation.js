/* Local design preview. Fixed replies and bundled sample audio, no model/service.
   Optional microphone energy is analyzed locally and never recorded or sent. */
(() => {
 'use strict';
 const $=selector=>document.querySelector(selector);
 const input=$('#chat-input'),send=$('#chat-send'),form=$('#chat-form'),log=$('#transcript');
 const panda=$('[data-g5-chat-panda]'),status=$('#panda-status'),cue=$('#panda-cue'),stop=$('#stop-response');
 const orb=$('#voice-controls'),voiceButton=$('#voice-start'),voiceStatus=$('#voice-status'),caption=$('#voice-caption'),voiceStop=$('#voice-stop');
 const micButton=$('#voice-microphone'),notice=$('#voice-notice'),audio=$('#panda-voice-sample');
 const transcriptDialog=$('#voice-transcript-dialog'),transcriptCopy=$('#voice-transcript-copy');
 const head=$('.voice-panda-base');
 head.addEventListener('error',()=>{$('#voice-panda').dataset.headFailed='true';head.src='../class-picker/assets/panda-idle.webp';},{once:true});
 const face=window.GetA5VoiceFace?.mount($('#voice-panda')),signal=window.GetA5SpeechSignal;
 const sampleReply='Let’s work through it together. Which part would you like to start with?';
 let mode='type',listening=false,busy=false,micPending=false,samplePlaying=false,timers=[],generation=0;
 const detail=$('#concept-details'),narrow=matchMedia('(max-width:760px)');
 detail.open=!narrow.matches;narrow.addEventListener('change',()=>{detail.open=!narrow.matches;});
 function clear(){timers.forEach(clearTimeout);timers=[];}
 function later(fn,ms){timers.push(setTimeout(fn,ms));}
 function state(value){
  face?.setState(value);if(panda)panda.dataset.g5ChatState=value;orb.dataset.state=value;
  status.textContent={idle:'Panda is ready',thinking:'Thinking preview',speaking:'Panda’s turn',listening:'Listening'}[value];
  voiceStatus.textContent={idle:'Ready when you are',thinking:'Thinking it through',speaking:'Panda’s turn',listening:'Listening to your microphone'}[value];
  if(cue)cue.textContent={idle:'What feels unclear?',thinking:'Let’s think about that',speaking:'Let’s work through it',listening:'I’m listening'}[value];
  caption.textContent={idle:'Play the sample or try speaking to the orb.',thinking:'Your concept stays with this conversation.',speaking:sampleReply,listening:'The orb follows your voice. Nothing is recorded or sent.'}[value];
 }
 function copyTranscript(){transcriptCopy.replaceChildren(...[...log.children].map(x=>x.cloneNode(true)));}
 function message(who,text){
  const article=document.createElement('article'),name=document.createElement('span'),p=document.createElement('p');
  article.className='message message--'+who;name.className='message-author';name.textContent=who==='student'?'You':'Panda';p.textContent=text;
  article.append(name,p);log.append(article);log.scrollTop=log.scrollHeight;if(transcriptDialog.open)copyTranscript();
 }
 function enable(){
  send.disabled=busy||!input.value.trim();stop.hidden=!busy;voiceStop.hidden=!busy;
  voiceButton.disabled=busy;micButton.disabled=busy;
  micButton.textContent=micPending?'Cancel microphone':listening?'Stop microphone':'Try microphone';
  micButton.setAttribute('aria-pressed',String(listening));
 }
 function finish(){
  generation++;clear();signal?.stop();audio.pause();busy=false;listening=false;micPending=false;samplePlaying=false;
  state('idle');enable();
 }
 function respond(text,quiz=false){
  finish();busy=true;notice.textContent='';message('student',text);state('thinking');enable();
  const reply=quiz?'Explain the idea in your own words. We can work through any part that feels unclear.':sampleReply;
  later(()=>{
   message('panda',reply);state('speaking');caption.textContent=reply;
   const duration=face?.speak(reply)??reply.split(/\s+/).length*260;
   later(finish,duration+120);
  },650);
 }
 function playPanda(){
  finish();notice.textContent='';busy=true;samplePlaying=true;state('speaking');caption.textContent=sampleReply;
  message('panda',sampleReply);signal?.setPandaAudio(audio);face?.speak(sampleReply);enable();
  const token=generation;
  void audio.play().catch(()=>{
   if(token!==generation)return;
   finish();notice.textContent='The sample could not play. Try again, or use the text preview.';
  });
 }
 async function toggleMicrophone(){
  if(listening||micPending){finish();return;}
  finish();notice.textContent='';listening=true;micPending=true;state('listening');
  voiceStatus.textContent='Waiting for microphone permission';caption.textContent='Allow the microphone to test the orb’s live response.';enable();
  const token=generation;
  try{
   const started=await signal.startMicrophone();
   if(token!==generation)return;
   if(!started){finish();return;}
   micPending=false;state('listening');enable();
  }catch(error){
   if(token!==generation)return;finish();
   notice.textContent=error.name==='NotAllowedError'?'Microphone access wasn’t allowed. You can still play Panda’s demo.':error.name==='NotFoundError'?'No microphone was found. You can still play Panda’s demo.':'The microphone could not start. Try again, or play Panda’s demo.';
  }
 }
 audio.addEventListener('ended',()=>{if(samplePlaying)finish();});
 audio.addEventListener('error',()=>{if(samplePlaying){finish();notice.textContent='The sample could not load. Try again, or use the text preview.';}});
 input.addEventListener('input',enable);
 form.addEventListener('submit',event=>{event.preventDefault();if(!busy&&input.value.trim()){const text=input.value.trim();input.value='';respond(text);}});
 input.addEventListener('keydown',event=>{if(event.key==='Enter'&&!event.shiftKey&&!event.isComposing){event.preventDefault();form.requestSubmit();}});
 stop.addEventListener('click',finish);voiceStop.addEventListener('click',finish);
 function setMode(value){
  if(listening||micPending||samplePlaying)finish();mode=value;
  $('#text-screen').hidden=value==='voice';$('#voice-screen').hidden=value!=='voice';face?.setActive(value==='voice');
  if(value==='voice')(busy?voiceStop:voiceButton).focus();else input.focus();
 }
 $('#mode-type').addEventListener('click',()=>{location.hash='text';});$('#mode-voice').addEventListener('click',()=>{location.hash='voice';});
 window.addEventListener('hashchange',()=>setMode(location.hash==='#voice'?'voice':'type'));
 voiceButton.addEventListener('click',playPanda);micButton.addEventListener('click',toggleMicrophone);
 $('#quiz-preview').addEventListener('click',()=>{if(!busy)respond('Quiz me on this concept.',true);});
 for(const[openerId,dialog]of[['voice-transcript-open',transcriptDialog],['voice-concept',$('#voice-concept-dialog')]]){
  const opener=document.getElementById(openerId);opener.addEventListener('click',()=>{if(dialog===transcriptDialog)copyTranscript();dialog.showModal();});dialog.addEventListener('close',()=>opener.focus());
 }
 document.addEventListener('visibilitychange',()=>{if(document.hidden)finish();});window.addEventListener('pagehide',finish);
 state('idle');setMode(location.hash==='#voice'?'voice':'type');enable();
})();
