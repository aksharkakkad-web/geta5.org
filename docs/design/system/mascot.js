/* Local pointer response, shared by idle mascots. No model, network service or endless RAF. */
(() => {
  'use strict';
  const assetURL = new URL('../class-picker/assets/panda-eye-base.webp',document.currentScript.src).href;
  const reduce = matchMedia('(prefers-reduced-motion: reduce)');
  const fine = matchMedia('(hover: hover) and (pointer: fine)');
  const mounted = new Map();
  function attach(host,{surface=host,active=()=>true,onReady=()=>{}}={}) {
    mounted.get(host)?.destroy();
    const events=new AbortController();
    const rig=document.createElement('span');rig.className='g5-eye-rig';rig.hidden=true;rig.setAttribute('aria-hidden','true');
    rig.innerHTML='<img alt="" width="384" height="384" draggable="false"><span class="g5-eye g5-eye--left"><i class="g5-eye-pupil"></i></span><span class="g5-eye g5-eye--right"><i class="g5-eye-pupil"></i></span>';
    const image=rig.querySelector('img');
    let ready=false,dead=false,frame=0,point=null,onscreen=true;
    const available=()=>!dead&&ready&&host.isConnected&&!document.hidden&&!reduce.matches&&fine.matches&&onscreen&&active();
    function refresh(){rig.hidden=!available();if(!rig.hidden&&point&&!frame)frame=requestAnimationFrame(draw);}
    function draw(){frame=0;if(!available()||!point){refresh();return;}const r=surface.getBoundingClientRect();
      // Both pupils use one direction vector, so the eyes never converge/cross.
      const dx=(point.x-r.left-r.width*.54)/220,dy=(point.y-r.top-r.height*.34)/200;
      const length=Math.max(1,Math.hypot(dx,dy));
      rig.style.setProperty('--g5-gaze-x',`${(dx/length*r.width*.013).toFixed(3)}px`);
      rig.style.setProperty('--g5-gaze-y',`${(dy/length*r.height*.010).toFixed(3)}px`);
      rig.hidden=false;
    }
    function move(event){if(event.pointerType!=='mouse')return;point={x:event.clientX,y:event.clientY};if(available()&&!frame)frame=requestAnimationFrame(draw);}
    function reset(){point=null;cancelAnimationFrame(frame);frame=0;rig.style.setProperty('--g5-gaze-x','0px');rig.style.setProperty('--g5-gaze-y','0px');refresh();}
    const options={signal:events.signal,passive:true};
    image.addEventListener('load',()=>{ready=true;onReady();refresh();},options);
    image.addEventListener('error',()=>{ready=false;refresh();},options);
    document.addEventListener('pointermove',move,options);
    document.addEventListener('pointerleave',reset,options);
    document.addEventListener('visibilitychange',reset,options);
    window.addEventListener('blur',reset,options);
    window.addEventListener('resize',reset,options);
    reduce.addEventListener('change',reset,options);fine.addEventListener('change',reset,options);
    const intersection=new IntersectionObserver(entries=>{onscreen=entries[0].isIntersecting;refresh();});intersection.observe(host);
    const observer=new MutationObserver(refresh);observer.observe(host,{attributes:true,attributeFilter:['data-panda-state','data-panda-expression','hidden']});
    surface.append(rig);image.src=host.dataset.g5EyeBase?new URL(host.dataset.g5EyeBase,document.baseURI).href:assetURL;
    const handle={destroy(){if(dead)return;dead=true;events.abort();observer.disconnect();intersection.disconnect();cancelAnimationFrame(frame);rig.remove();mounted.delete(host);},reset,refresh};
    mounted.set(host,handle);return handle;
  }
  const bambooMarkup='<svg class="g5-bamboo" viewBox="0 0 42 130" fill="none" aria-hidden="true"><path d="M22 127C19 92 25 52 21 4" stroke="currentColor" stroke-width="7" stroke-linecap="round"/><path d="m16 24 12 1m-12 29 12 1m-12 29 12 1m-12 29 12 1" stroke="var(--g5-color-action)" stroke-width="3" stroke-linecap="round"/><g class="g5-bamboo-leaves" fill="currentColor"><path d="M22 45C7 24 0 30 4 39c4 8 11 8 18 6Z"/><path d="M22 70c12-22 23-19 18-9-4 9-10 12-18 9Z"/></g></svg>';
  const mount=(root=document)=>{
    root.querySelectorAll('[data-g5-bamboo]').forEach(host=>{if(!host.querySelector('.g5-bamboo'))host.insertAdjacentHTML('afterbegin',bambooMarkup);});
    root.querySelectorAll('[data-g5-mascot]').forEach(host=>{if(!mounted.has(host))attach(host);});
  };
  window.GetA5Mascot=Object.freeze({attach,mount});mount();
  window.addEventListener('pagehide',()=>{for(const handle of mounted.values())handle.reset();});
  window.addEventListener('pageshow',()=>{for(const handle of mounted.values())handle.refresh();});
})();
