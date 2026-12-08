/* Local eye interaction and optional finite entrance. No audio, network, body rig or endless render loop. */
(() => {
  'use strict';
  const reduce=matchMedia('(prefers-reduced-motion: reduce)');
  let current=null;
  function mount(root,onReveal=()=>{},playEntrance=true) {
    current?.destroy(); current=null;
    const host=root.querySelector('[data-welcome-ollie]');
    if(!host)return;
    const events=new AbortController(),timers=new Set();
    let dead=false,frame=0,point=null,entrance=null;
    const available=()=>!dead&&host.isConnected&&!document.hidden&&!reduce.matches;
    const later=(fn,delay)=>{const id=setTimeout(()=>{timers.delete(id);if(!dead)fn()},delay);timers.add(id);return id};
    function neutral(){host.style.setProperty('--ollie-look-x','0px');host.style.setProperty('--ollie-look-y','0px')}
    function clear(){timers.forEach(clearTimeout);timers.clear();cancelAnimationFrame(frame);frame=0;host.classList.remove('is-blinking');neutral()}
    function blink(explicit=false){if(dead||document.hidden||(!explicit&&reduce.matches))return;host.classList.add('is-blinking');later(()=>host.classList.remove('is-blinking'),145)}
    function schedule(){if(!available())return;later(()=>{blink();schedule()},5200+Math.random()*3100)}
    function resume(){clear();if(available()){later(blink,620);schedule()}}
    function draw(){frame=0;if(!available()||!point)return;const r=host.getBoundingClientRect();let x=(point.x-r.left-r.width*.53)/260,y=(point.y-r.top-r.height*.32)/240;const length=Math.max(1,Math.hypot(x,y));host.style.setProperty('--ollie-look-x',(x/length*8).toFixed(2)+'px');host.style.setProperty('--ollie-look-y',(y/length*6).toFixed(2)+'px')}
    const opt={signal:events.signal,passive:true};
    document.addEventListener('pointermove',e=>{if(e.pointerType!=='mouse'||!available())return;point={x:e.clientX,y:e.clientY};if(!frame)frame=requestAnimationFrame(draw)},opt);
    document.addEventListener('pointerleave',neutral,opt);
    document.addEventListener('visibilitychange',resume,opt);
    window.addEventListener('blur',clear,opt);window.addEventListener('focus',resume,opt);
    window.addEventListener('pagehide',clear,opt);
    reduce.addEventListener('change',resume,opt);
    host.addEventListener('click',()=>{clear();blink(true);schedule()},opt);
    current={destroy(){dead=true;entrance?.cancel();clear();events.abort()}};
    resume();
    const zipline=window.GetA5Zipline;
    if(zipline&&playEntrance)entrance=zipline.start(host,root,()=>blink(),onReveal);
    else onReveal();
  }
  window.GetA5WelcomeOllie=Object.freeze({mount});
})();
