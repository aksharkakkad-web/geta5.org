/* Local finite gestures, not completion/scoring logic. No services or sound.
   Auto/idempotent mount(root=document); destroyAll() restores original nodes. */
(() => {
 'use strict';
 const source=document.currentScript.src;
 const asset=name=>new URL(`../class-picker/assets/${name}`,source).href;
 const reduce=matchMedia('(prefers-reduced-motion: reduce)');
 const mounted=new Map();
 let current=null,lifecycle=null,detach=null,intersection=null;
 const svg=(markup,viewBox='0 0 384 384')=>{
  const node=document.createElementNS('http://www.w3.org/2000/svg','svg');
  node.setAttribute('viewBox',viewBox);node.setAttribute('aria-hidden','true');node.setAttribute('focusable','false');node.innerHTML=markup;return node;
 };
 function image(url,signal){return new Promise((resolve,reject)=>{
  const img=new Image();img.alt='';img.width=384;img.height=384;img.draggable=false;
  const clean=()=>{img.removeEventListener('load',loaded);img.removeEventListener('error',failed);signal.removeEventListener('abort',abort);};
  const failed=()=>{clean();reject(new Error('Expression artwork unavailable'));};
  const abort=()=>{clean();reject(new DOMException('Aborted','AbortError'));};
  async function loaded(){try{if(img.decode)await img.decode();if(signal.aborted)return abort();clean();resolve(img);}catch{failed();}}
  img.addEventListener('load',loaded,{once:true});img.addEventListener('error',failed,{once:true});signal.addEventListener('abort',abort,{once:true});
  if(signal.aborted)return abort();img.src=url;
 });}
 function ensureLifecycle(){if(lifecycle)return;
  lifecycle=new AbortController();const options={signal:lifecycle.signal};
  const stop=()=>current?.stop();
  document.addEventListener('visibilitychange',()=>{if(document.hidden)stop();},options);
  window.addEventListener('blur',stop,options);reduce.addEventListener('change',stop,options);
  window.addEventListener('pagehide',event=>{if(event.persisted)stop();else destroyAll();},options);
  detach=new MutationObserver(()=>{for(const [host,handle]of mounted)if(!host.isConnected)handle.destroy();});
  detach.observe(document.documentElement,{childList:true,subtree:true});
  intersection=new IntersectionObserver(entries=>{for(const entry of entries){const handle=mounted.get(entry.target);if(!handle)continue;handle.onscreen=entry.isIntersecting;if(!entry.isIntersecting&&current===handle)handle.stop();else handle.visible?.();}});
 }
 function controller(host){if(mounted.has(host)||!host.isConnected)return null;ensureLifecycle();
  const events=new AbortController(),cleanup=[];let animations=[],stamp=0,dead=false;
  const originalState=host.getAttribute('data-g5-expression-state');
  const state=value=>{host.dataset.g5ExpressionState=value;};
  const handle={host,events,cleanup,onscreen:false,ready:true,played:false,
   animate(target,frames,options={}){if(!target?.animate)return;const animation=target.animate(frames,{duration:1800,easing:'ease-out',...options});animations.push(animation);return animation;},
   start(draw,end='complete'){
    if(dead||!handle.ready||document.hidden||!handle.onscreen)return;
    current?.stop();const token=++stamp;
    handle.played=true;
    if(reduce.matches){state('static');return;}
    current=handle;state('active');draw();
    Promise.all(animations.map(a=>a.finished)).then(()=>{if(dead||token!==stamp)return;animations=[];state(end);if(current===handle)current=null;}).catch(()=>{});
   },
   stop(){stamp++;for(const a of animations)a.cancel();animations=[];state('idle');if(current===handle)current=null;},
   destroy(){if(dead)return;handle.stop();dead=true;events.abort();intersection?.unobserve(host);for(const fn of cleanup)fn();if(originalState===null)host.removeAttribute('data-g5-expression-state');else host.setAttribute('data-g5-expression-state',originalState);mounted.delete(host);if(!mounted.size){detach?.disconnect();intersection?.disconnect();lifecycle?.abort();detach=null;intersection=null;lifecycle=null;}}
  };
  mounted.set(host,handle);intersection.observe(host);state('idle');return handle;
 }
 const options=handle=>({signal:handle.events.signal,passive:true});
 function effects(host,kind){
  const trophy='<g class="g5-expression-mark g5-expression-gold"><path d="M147 213H237L229 256Q220 281 192 284Q164 281 155 256Z"/><path d="M148 224H130Q126 253 158 256M236 224H254Q258 253 226 256" fill="none" stroke-width="9"/><path d="M192 283V307M165 312H219" fill="none" stroke-width="9" stroke-linecap="round"/><path d="m192 231 5 11 12 1-9 8 3 12-11-6-11 6 3-12-9-8 12-1Z" fill="var(--g5-color-warning-bg)" stroke="none"/></g>';
  const medal='<g class="g5-expression-mark"><path d="m165 216 16 59 19-21-5-46M219 216l-16 59-19-21 5-46" fill="var(--g5-color-link)"/><circle class="g5-expression-gold" cx="192" cy="270" r="34"/><path d="m192 248 6 14 15 1-12 10 4 15-13-8-13 8 4-15-12-10 15-1Z" fill="var(--g5-color-warning-bg)"/></g>';
  const palm='<g class="g5-expression-paw"><ellipse cx="310" cy="148" rx="26" ry="30"/><circle cx="286" cy="120" r="8"/><circle cx="304" cy="111" r="8"/><circle cx="322" cy="112" r="8"/><circle cx="337" cy="125" r="8"/></g><g class="g5-expression-rays"><path d="m270 90-10-12m49 4 1-17m44 30 13-9m-5 44 17 2m-25 34 12 12"/></g>';
  const particles=Array.from({length:kind==='bow'?14:24},(_,i)=>{const leaf=kind==='bow';return leaf?`<path class="g5-expression-particle" d="M0 0Q14-12 17 1Q11 12 0 0Z" fill="var(--g5-color-${i%2?'link':'brand'})"/>`:`<rect class="g5-expression-particle" width="${i%3===0?11:7}" height="${i%2?17:9}" rx="2" fill="var(--g5-color-${['brand','action','celebration-gold','link'][i%4]})"/>`;}).join('');
  const node=svg((kind==='five'?palm:kind==='bow'?medal:trophy)+particles);node.classList.add('g5-expression-effects');host.append(node);return node;
 }
 function burst(handle,node,kind,wide=false){
  const particles=node.querySelectorAll('.g5-expression-particle');
  particles.forEach((particle,i)=>{
   const angle=(-155+i/(particles.length-1)*130)*Math.PI/180;
   const x=wide?600:kind==='five'?310:192,y=wide?260:kind==='five'?151:250;
   const distance=wide?170+(i%4)*55:75+(i%4)*18;
   const dx=Math.cos(angle)*distance,dy=Math.sin(angle)*distance;
   handle.animate(particle,[{opacity:0,transform:`translate(${x}px,${y}px) rotate(0deg)`,offset:0},{opacity:1,transform:`translate(${x+dx*.5}px,${y+dy*.6}px) rotate(${i*23}deg)`,offset:.18},{opacity:1,transform:`translate(${x+dx}px,${y+dy}px) rotate(${i*45}deg)`,offset:.55},{opacity:0,transform:`translate(${x+dx*1.15}px,${Math.min(350,y+dy+130)}px) rotate(${i*70}deg)`}],{duration:kind==='bow'?1700:1450,delay:kind==='five'?380:kind==='bow'?480+(i%3)*60:620+(i%3)*70,easing:'cubic-bezier(.15,.6,.3,1)'});
  });
 }
 function mountCompletion(card){const handle=controller(card);if(!handle)return;
  const art=card.querySelector('.g5-celebration-art'),trigger=card.querySelector('[data-g5-celebrate]');if(!art||!trigger){handle.destroy();return;}
  const kind=trigger.dataset.g5Celebrate||'cheer',node=effects(art,kind);
  const cardBurst=svg('','0 0 768 384');cardBurst.classList.add('g5-expression-card-burst');cardBurst.setAttribute('preserveAspectRatio','none');
  for(const particle of node.querySelectorAll('.g5-expression-particle'))cardBurst.append(particle);
  card.append(cardBurst);handle.cleanup.push(()=>{node.remove();cardBurst.remove();});
  trigger.addEventListener('click',()=>handle.start(()=>{
   const mark=node.querySelector('.g5-expression-mark');
   if(mark)handle.animate(mark,[{opacity:0,transform:'translateY(65px) scale(.2)',offset:0},{opacity:1,transform:'translateY(-8px) scale(1.08)',offset:.4},{opacity:1,transform:'translateY(0) scale(1)',offset:.6},{opacity:1,transform:'translateY(0) scale(1)'}],{duration:kind==='bow'?2300:2100});
   if(kind==='five'){
    handle.animate(node.querySelector('.g5-expression-paw'),[{opacity:0,transform:'translate(-8px,14px) scale(.6)',offset:0},{opacity:1,transform:'translate(0,0) scale(1.15)',offset:.25},{opacity:1,transform:'scale(.98)',offset:.4},{opacity:0,transform:'scale(.98)',offset:1}],{duration:1700});
    handle.animate(node.querySelector('.g5-expression-rays'),[{opacity:0,transform:'scale(.6)'},{opacity:1,transform:'scale(1.12)',offset:.3},{opacity:0,transform:'scale(1.3)'}],{duration:1600,delay:200});
   }
   burst(handle,cardBurst,kind,true);
  }),options(handle));
 }
 function mountTutor(host){const original=host.querySelector('.g5-tutor-avatar');if(!original)return;const handle=controller(host);if(!handle)return;
  const parent=original.parentNode,next=original.nextSibling,wrapper=document.createElement('span');wrapper.className='g5-expression-tutor-art';wrapper.setAttribute('aria-hidden','true');parent.insertBefore(wrapper,original);wrapper.append(original);
  const cue=svg('<path class="g5-expression-cue-outline" d="M6 4h23a5 5 0 0 1 5 5v10a5 5 0 0 1-5 5H16l-7 5 1-5H6a5 5 0 0 1-5-5V9a5 5 0 0 1 5-5Z"/><circle cx="10" cy="14" r="2"/><circle cx="18" cy="14" r="2"/><circle cx="26" cy="14" r="2"/>','0 0 36 30');cue.classList.add('g5-expression-cue');wrapper.append(cue);
  let greeting=null,inside=false,focused=false,entered=false;handle.ready=false;
  handle.cleanup.push(()=>{parent.insertBefore(original,next&&next.parentNode===parent?next:null);wrapper.remove();});
  const play=()=>handle.start(()=>{
   handle.animate(cue,[{opacity:0,transform:'scale(.5) translateY(5px)'},{opacity:1,transform:'scale(1)',offset:.25},{opacity:1,transform:'scale(1)',offset:.8},{opacity:0,transform:'scale(.95)'}],{duration:1650});
   const rays=greeting?.querySelector('.g5-expression-rays'),paw=greeting?.querySelector('.g5-expression-paw');
   handle.animate(paw,[{opacity:0,transform:'rotate(-12deg) scale(.8)'},{opacity:1,transform:'rotate(8deg) scale(1)',offset:.25},{opacity:1,transform:'rotate(-7deg) scale(1)',offset:.5},{opacity:1,transform:'rotate(4deg) scale(1)',offset:.7},{opacity:0,transform:'rotate(0) scale(1)'}],{duration:1550});
   handle.animate(rays,[{opacity:0,transform:'scale(.5)'},{opacity:1,transform:'scale(1)',offset:.35},{opacity:0,transform:'scale(1.1)'}],{duration:1300,delay:180});
  },'idle');
  function intent(){const next=inside||focused;if(next===entered)return;entered=next;if(next){handle.played=false;play();}else if(current===handle)handle.stop();else if(reduce.matches)host.dataset.g5ExpressionState='idle';}
  host.addEventListener('pointerenter',event=>{if(event.pointerType==='touch')return;inside=true;intent();},options(handle));host.addEventListener('pointerleave',()=>{inside=false;intent();},options(handle));
  host.addEventListener('focusin',()=>{focused=true;intent();},options(handle));host.addEventListener('focusout',event=>{focused=host.contains(event.relatedTarget);intent();},options(handle));
  handle.visible=()=>{if(entered&&!handle.played)play();};
  image(asset('panda-celebrate-five.webp'),handle.events.signal).then(img=>{if(mounted.get(host)!==handle)return;img.className='g5-expression-greeting';wrapper.append(img);greeting=effects(wrapper,'five');handle.cleanup.push(()=>greeting.remove());handle.ready=true;if(entered)play();}).catch(()=>{});
 }
 function mountSnack(host){const handle=controller(host);if(!handle)return;handle.ready=false;
  const stage=document.createElement('span');stage.className='g5-expression-snack';stage.setAttribute('aria-hidden','true');host.append(stage);
  const stick=svg('<g class="g5-snack-stick-motion"><g transform="translate(209 160) rotate(30)"><path class="g5-snack-stem" d="M0 2V122"/><path class="g5-snack-bite" d="m-6 5 3-5 3 4 3-5 3 5v5H-6Z"/><g class="g5-snack-nodes"><path class="g5-snack-node" d="M-7 27H7"/><path class="g5-snack-node" d="M-7 62H7"/><path class="g5-snack-node" d="M-7 97H7"/></g></g></g>');stick.classList.add('g5-expression-snack-stick');
  const flakes=Array.from({length:9},()=>'<path class="g5-snack-flake" d="m0 0 5-2 3 5-6 2Z"/>').join('');
  const face=svg('<path class="g5-snack-mouth-closed" d="M198 155q11 15 22-1"/><g class="g5-snack-mouth-open"><ellipse cx="209" cy="160" rx="10" ry="8"/><path d="M203 163q6-3 12 0q-6 7-12 0" fill="var(--g5-color-error)"/></g>'+flakes);face.classList.add('g5-expression-snack-face');stage.append(stick,face);
  let paws=null;const trigger=host.closest('.g5-panda-loader')?.querySelector('[data-g5-snack-replay]');
  const play=()=>handle.start(()=>{
   const scale=host.getBoundingClientRect().width/384;
   const feed=[{transform:'none',offset:0}],pawFeed=[{transform:'none',offset:0}];
   [.22,.47,.72].forEach((bite,index)=>{
    const reach=`translate(${4.5*scale*(index+1)}px,${-7.8*scale*(index+1)}px)`;
    pawFeed.push({transform:reach,offset:bite-.025},{transform:reach,offset:bite+.11});
    feed.push({transform:'translate(4.5px,-7.8px)',offset:bite-.025},{transform:'translate(4.5px,-7.8px)',offset:bite+.035},{transform:'none',offset:bite+.11});
   });
   pawFeed.push({transform:`translate(${13.5*scale}px,${-23.4*scale}px)`,offset:1});
   feed.push({transform:'none',offset:1});handle.animate(paws,pawFeed,{duration:4000,easing:'ease-in-out'});
   const stem=stick.querySelector('.g5-snack-stem'),move=stick.querySelector('.g5-snack-stick-motion');
   handle.animate(move,feed,{duration:4000,easing:'ease-in-out'});
   handle.animate(stem,[{strokeDasharray:'120 200',offset:0},{strokeDasharray:'120 200',offset:.22},{strokeDasharray:'111 200',offset:.24},{strokeDasharray:'111 200',offset:.47},{strokeDasharray:'102 200',offset:.49},{strokeDasharray:'102 200',offset:.72},{strokeDasharray:'93 200',offset:.74},{strokeDasharray:'93 200',offset:1}],{duration:4000,easing:'steps(1,end)'});
   const mouth=[{opacity:0,offset:0}];for(const bite of [.22,.47,.72])mouth.push({opacity:0,offset:bite-.055},{opacity:1,offset:bite-.05},{opacity:1,offset:bite+.035},{opacity:0,offset:bite+.04});mouth.push({opacity:0,offset:1});
   handle.animate(face.querySelector('.g5-snack-mouth-open'),mouth,{duration:4000,easing:'steps(1,end)'});handle.animate(face.querySelector('.g5-snack-mouth-closed'),mouth.map(f=>({...f,opacity:1-f.opacity})),{duration:4000,easing:'steps(1,end)'});
   handle.animate(stick.querySelector('.g5-snack-node:last-child'),[{opacity:.65,offset:0},{opacity:.65,offset:.72},{opacity:0,offset:.74},{opacity:0}],{duration:4000,easing:'steps(1,end)'});
   face.querySelectorAll('.g5-snack-flake').forEach((flake,i)=>{const bite=Math.floor(i/3),dx=[-15,7,22][i%3];handle.animate(flake,[{opacity:0,transform:'translate(209px,160px)'},{opacity:1,transform:`translate(${209+dx*.4}px,175px) rotate(40deg)`,offset:.2},{opacity:0,transform:`translate(${209+dx}px,${210+(i%3)*9}px) rotate(${100+i*13}deg)`}],{duration:620,delay:[880,1880,2880][bite],easing:'ease-in'});});
  });
  trigger?.addEventListener('click',play,options(handle));
  handle.visible=()=>{if(!handle.played&&!current)play();};
  handle.cleanup.push(()=>{stage.remove();host.removeAttribute('data-g5-snack-ready');});
  Promise.all([image(asset('panda-snack-body.webp'),handle.events.signal),image(asset('panda-snack-paws.webp'),handle.events.signal)]).then(([body,arms])=>{if(mounted.get(host)!==handle)return;body.className='g5-expression-snack-body';arms.className='g5-expression-snack-paws';paws=arms;stage.prepend(body);stage.append(arms);host.dataset.g5SnackReady='true';handle.ready=true;handle.visible();}).catch(()=>{});
 }
 function mountChat(host){const handle=controller(host);if(!handle)return;
  const cue=svg('<g class="g5-expression-chat-thinking"><circle cx="10" cy="24" r="3"/><circle cx="18" cy="16" r="4"/><circle cx="29" cy="9" r="6"/></g><g class="g5-expression-chat-listening" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"><path d="M10 11q10 8 0 16m7-22q17 13 0 27"/></g><g class="g5-expression-chat-speaking" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"><path d="M5 17h5m5-7v14m6-19v24m6-19v14m6-7h3"/></g>','0 0 40 40');cue.classList.add('g5-expression-chat-cue');host.append(cue);handle.cleanup.push(()=>cue.remove());
 }
 function mount(root=document){const visit=(selector,fn)=>{if(root.matches?.(selector))fn(root);root.querySelectorAll(selector).forEach(fn);};visit('.g5-tutor-entry',mountTutor);visit('.g5-panda-loader-art',mountSnack);visit('.g5-completion',mountCompletion);visit('[data-g5-chat-panda]',mountChat);}
 function destroyAll(){for(const handle of [...mounted.values()])handle.destroy();}
 window.GetA5Expression=Object.freeze({mount,destroyAll});mount();
})();
