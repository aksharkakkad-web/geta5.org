/* Finite onboarding entrance. Uniform sprite transforms preserve the artwork's proportions. */
(() => {
  'use strict';
  const asset=new URL('assets/ollie-zipline-hanging-v1.webp',document.currentScript.src).href;
  const reduce=matchMedia('(prefers-reduced-motion: reduce)');
  function path(rect,width) {
    const size=rect.width,grip={x:.752*size,y:.26*size};
    const release={x:rect.left+size*.5+Math.min(size*.48,width*.13),y:Math.max(28,rect.top-Math.min(110,size*.3))};
    const slope=Math.min(.28,Math.max(.025,(release.y-8)/Math.max(1,release.x)));
    const start={x:-size,y:release.y-slope*(release.x+size)};
    const end={x:width+size,y:release.y+slope*(width+size-release.x)};
    const sprite=p=>({x:p.x-grip.x,y:p.y+34-grip.y});
    return {size,grip,start,release,end,from:sprite(start),to:sprite(release),landing:{x:rect.left,y:rect.top}};
  }
  function start(host,root,onSettled=()=>{},onReveal=()=>{}) {
    if(!root.classList.contains('entry-view--welcome')||!root.classList.contains('is-entering')||reduce.matches||document.hidden){
      onReveal();
      return {cancel(){}};
    }
    let dead=false,scene=null,revealed=false;
    const animations=new Set(),events=new AbortController();
    const restore=()=>{
      host.style.visibility='';host.removeAttribute('data-entering');host.removeAttribute('data-landed');
      if(!revealed){revealed=true;onReveal()}
    };
    const assetDeadline=setTimeout(cancel,900);
    function cancel(){if(dead)return;dead=true;clearTimeout(assetDeadline);animations.forEach(a=>a.cancel());animations.clear();scene?.remove();restore();events.abort()}
    const animate=async(el,frames,options)=>{
      if(dead)throw new Error('cancelled');const a=el.animate(frames,{fill:'forwards',...options});animations.add(a);
      await a.finished;if(dead)throw new Error('cancelled');return a;
    };
    document.addEventListener('visibilitychange',()=>{if(document.hidden)cancel()},{signal:events.signal});
    window.addEventListener('keydown',event=>{if(event.key==='Escape')cancel()},{signal:events.signal});
    window.addEventListener('resize',cancel,{signal:events.signal});
    window.addEventListener('pagehide',cancel,{signal:events.signal});
    reduce.addEventListener('change',cancel,{signal:events.signal});
    (async()=>{
      const image=new Image();image.src=asset;await image.decode();if(dead)return;clearTimeout(assetDeadline);
      const r=host.getBoundingClientRect(),p=path(r,innerWidth);
      scene=document.createElement('div');scene.className='ollie-zip-scene';scene.setAttribute('aria-hidden','true');scene.inert=true;
      scene.innerHTML=`<svg class="ollie-zip-rope" viewBox="0 0 ${innerWidth} ${innerHeight}" preserveAspectRatio="none"><path d="M${p.start.x} ${p.start.y} L${p.end.x} ${p.end.y}" fill="none" stroke="#65765b" stroke-width="2.3"/><path d="M${p.start.x} ${p.start.y-2} L${p.end.x} ${p.end.y-2}" fill="none" stroke="#fffdf5" stroke-width=".8"/></svg><div class="ollie-trolley"><svg viewBox="-20 -14 40 62"><circle r="8" fill="#f8f9ee" stroke="#304a26" stroke-width="3"/><circle r="2.5" fill="#304a26"/><path d="M0 8V23Q0 34 10 34" fill="none" stroke="#304a26" stroke-width="3" stroke-linecap="round"/><path d="M-12 34H12" stroke="#7f9d50" stroke-width="6" stroke-linecap="round"/></svg></div><div class="ollie-flight"></div><div class="ollie-landing-puff"></div>`;
      const flight=scene.querySelector('.ollie-flight'),trolley=scene.querySelector('.ollie-trolley'),puff=scene.querySelector('.ollie-landing-puff');
      flight.append(image);Object.assign(flight.style,{width:p.size+'px',height:p.size+'px',transformOrigin:`${p.grip.x}px ${p.grip.y}px`});
      Object.assign(puff.style,{left:r.left+r.width*.5+'px',top:r.top+r.height*.94+'px'});
      host.style.visibility='hidden';host.dataset.entering='true';
      const stage=root.closest('.v2-entry-body')||document.body;
      stage.append(scene);
      const tr=(point,angle=0)=>`translate(${point.x}px,${point.y}px) rotate(${angle}deg)`;
      const trolleyFrames=[{transform:tr(p.start)},{transform:tr(p.release)}];
      animate(trolley,trolleyFrames,{duration:1150,easing:'cubic-bezier(.35,.04,.72,1)'}).catch(()=>{});
      await animate(flight,[{transform:tr(p.from,-13)},{transform:tr(p.to,9)}],{duration:1150,easing:'cubic-bezier(.35,.04,.72,1)'});
      // The trolley stays on the cable; the sprite visibly releases and drops away.
      animate(trolley,[{transform:tr(p.release)},{transform:tr(p.end)}],{duration:650,easing:'ease-out'}).catch(()=>{});
      await animate(flight,[{transform:tr(p.to,9)},{transform:tr({x:p.to.x+16,y:p.to.y+17},25),offset:.32},{transform:tr(p.landing,-5)}],{duration:320,easing:'cubic-bezier(.35,0,.8,.55)'});
      flight.remove();restore();host.dataset.landed='true';
      animate(puff,[{opacity:.22,transform:'translate(-50%,0) scale(.7)'},{opacity:0,transform:'translate(-50%,0) scale(1.6)'}],{duration:350,easing:'ease-out'}).catch(()=>{});
      await animate(host,[{translate:'0 0'},{translate:'0 -9px',offset:.48},{translate:'0 0'}],{duration:300,easing:'cubic-bezier(.2,.6,.3,1)'});
      host.removeAttribute('data-landed');onSettled();
      await animate(scene,[{opacity:1},{opacity:0}],{duration:250,easing:'ease-out'});
      cancel();
    })().catch(()=>cancel());
    return {cancel};
  }
  window.GetA5Zipline=Object.freeze({start,path});
})();
