/* Finite completion previews. Real completion events belong to the session. */
(() => {
 'use strict';
 const reduce=matchMedia('(prefers-reduced-motion: reduce)'),running=new Map();
 const frames={
  cheer:[{transform:'translateY(0) scale(1)'},{transform:'translateY(2px) scale(1.04,.96)',offset:.18},{transform:'translateY(-10px) scale(.98,1.03)',offset:.5},{transform:'translateY(0) scale(1.03,.97)',offset:.8},{transform:'none'}],
  five:[{transform:'rotate(-8deg) scale(1)'},{transform:'rotate(-3deg) scale(1.08)',offset:.45},{transform:'rotate(-8deg) scale(1)'}],
  pump:[{transform:'translateY(0) rotate(0)'},{transform:'translateY(-4px) rotate(-7deg)',offset:.35},{transform:'translateY(-1px) rotate(3deg)',offset:.65},{transform:'none'}],
  bow:[{transform:'scale(1) translateY(0)'},{transform:'scale(1.03,.94) translateY(3px)',offset:.55},{transform:'none'}]
 };
 function stop(){for(const a of running.values())a.cancel();running.clear();}
 document.querySelectorAll('[data-g5-celebrate]').forEach(button=>button.addEventListener('click',()=>{
  const card=button.closest('.g5-completion'),art=card.querySelector('.g5-celebration-art'),name=button.dataset.g5Celebrate;
  stop();if(reduce.matches)return;
  const a=art.animate(frames[name],{duration:name==='bow'?850:650,easing:'ease-in-out'});running.set(art,a);a.finished.finally(()=>{if(running.get(art)===a)running.delete(art);}).catch(()=>{});
 }));
 document.querySelectorAll('[data-g5-snack-replay]').forEach(button=>button.addEventListener('click',()=>{stop();if(reduce.matches)return;const image=button.closest('.g5-panda-loader').querySelector('img:last-child');const a=image.animate([{opacity:0,offset:0},{opacity:1,offset:.14},{opacity:0,offset:.28},{opacity:1,offset:.42},{opacity:0,offset:.56},{opacity:1,offset:.70},{opacity:0,offset:.84},{opacity:0,offset:1}],{duration:2100,easing:'steps(1,end)'});running.set(image,a);a.finished.finally(()=>{if(running.get(image)===a)running.delete(image);}).catch(()=>{});}));
 document.addEventListener('visibilitychange',()=>{if(document.hidden)stop();});window.addEventListener('pagehide',stop);reduce.addEventListener('change',stop);
})();
