/* Finite chemistry action; local prepared art, native SVG pellet/foam and WAAPI.
   Public API: GetA5Chemistry.mount(root=document), destroyAll(). */
(() => {
  'use strict';
  const scriptURL = document.currentScript.src;
  const baseURL = new URL('../class-picker/assets/panda-chemistry-action-eye-base.webp', scriptURL).href;
  const supportURL = new URL('../class-picker/assets/panda-chemistry-flask-support.webp', scriptURL).href;
  const pawURL = new URL('../class-picker/assets/panda-chemistry-left-paw.webp', scriptURL).href;
  let nextFlaskId = 0;
  const selector = '[data-g5-chemistry-action]';
  const reduce = matchMedia('(prefers-reduced-motion: reduce)');
  const fine = matchMedia('(hover: hover) and (pointer: fine)');
  const mounted = new Map();
  let lifecycle = null, detachObserver = null;

  function preload(url, signal) {
    return new Promise((resolve, reject) => {
      const image = new Image();
      image.alt = ''; image.width = 384; image.height = 384; image.draggable = false;
      function cleanup() {
        image.removeEventListener('load', loaded);
        image.removeEventListener('error', failed);
        signal.removeEventListener('abort', aborted);
      }
      function failed() { cleanup(); reject(new Error('Chemistry artwork unavailable')); }
      function aborted() { cleanup(); reject(new DOMException('Aborted', 'AbortError')); }
      async function loaded() {
        try {
          if (image.decode) await image.decode();
          if (signal.aborted) return aborted();
          cleanup(); resolve(image);
        } catch { failed(); }
      }
      image.addEventListener('load', loaded, {once:true});
      image.addEventListener('error', failed, {once:true});
      signal.addEventListener('abort', aborted, {once:true});
      if (signal.aborted) return aborted();
      image.src = url;
    });
  }

  function ensureLifecycle() {
    if (lifecycle) return;
    lifecycle = new AbortController();
    const options = {signal:lifecycle.signal};
    const halt = () => { for (const handle of mounted.values()) handle.halt(); };
    document.addEventListener('visibilitychange', () => { if (document.hidden) halt(); }, options);
    window.addEventListener('blur', halt, options);
    reduce.addEventListener('change', halt, options);
    fine.addEventListener('change', halt, options);
    window.addEventListener('pagehide', event => {
      if (event.persisted) halt();
      else for (const handle of [...mounted.values()]) handle.destroy(false);
    }, options);
    window.addEventListener('pageshow', halt, options);
    detachObserver = new MutationObserver(() => {
      for (const [host, handle] of mounted) if (!host.isConnected) handle.destroy(false);
    });
    detachObserver.observe(document.documentElement, {childList:true, subtree:true});
  }

  function attach(host) {
    if (mounted.has(host) || !host.isConnected || !window.GetA5Mascot?.attach) return;
    ensureLifecycle();
    const card = host.closest('a.g5-course-card,.g5-course-card') || host.parentElement;
    const events = new AbortController();
    const options = {signal:events.signal, passive:true};
    const originalBase = host.getAttribute('data-g5-eye-base');
    const grip = document.createElement('span');
    grip.className = 'g5-chemistry-paw'; grip.setAttribute('aria-hidden', 'true');
    const support = document.createElement('span');
    support.className = 'g5-chemistry-support'; support.setAttribute('aria-hidden', 'true');
    const bubbles = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    bubbles.classList.add('g5-chemistry-bubbles');
    bubbles.setAttribute('viewBox', '0 0 384 384'); bubbles.setAttribute('aria-hidden', 'true');
    bubbles.setAttribute('focusable', 'false');
    bubbles.classList.add('g5-chemistry-reaction');
    const flaskId = `g5-chemistry-flask-${++nextFlaskId}`;
    bubbles.innerHTML = `<defs><clipPath id="${flaskId}"><path d="M198 194H213L215 213Q219 228 228 245Q233 254 226 258Q204 264 181 258Q175 254 181 244Q191 223 194 212Z"/></clipPath></defs>
      <g clip-path="url(#${flaskId})"><rect class="g5-chemistry-liquid" x="175" y="191" width="59" height="74"/></g>
      <g class="g5-chemistry-spill"><path d="M187 192C180 201 181 219 176 235C171 249 177 254 180 244L187 217C188 211 194 204 195 195Z"/><path d="M218 192C226 204 228 218 233 231C239 245 234 254 230 244L221 221C218 213 213 204 211 196Z"/><ellipse cx="181" cy="259" rx="5" ry="8"/><ellipse cx="233" cy="260" rx="4" ry="7"/></g>
      <g class="g5-chemistry-foam"><path d="M178 193C171 186 175 175 184 174C181 160 198 154 206 165C215 155 231 164 226 176C241 172 244 191 233 196C214 201 193 201 178 193Z"/><circle cx="191" cy="179" r="2.5"/><circle cx="213" cy="174" r="3"/><circle cx="225" cy="188" r="2"/></g>
      <circle class="g5-chemistry-pellet" cx="172" cy="222" r="7"/>
      <circle class="g5-chemistry-bubble" cx="201" cy="178" r="5.5"/><circle class="g5-chemistry-bubble" cx="211" cy="175" r="4"/><circle class="g5-chemistry-bubble" cx="198" cy="177" r="5"/>`;
    host.append(support, grip, bubbles);
    let dead = false, ready = false, swapped = false, replacement = null;
    let pointerInside = false, keyboardInside = false, entered = false, played = false, onscreen = true;
    let animations = [], generation = 0;
    const animated = () => ready && fine.matches && !reduce.matches && !document.hidden && onscreen && !dead;
    const state = value => { host.dataset.g5ChemistryState = value; };

    function cancelAnimations() {
      generation++;
      for (const animation of animations) animation.cancel();
      animations = [];
    }
    function settle(snap = false) {
      const transform = !snap && ready ? getComputedStyle(grip).transform : 'none';
      cancelAnimations();
      state(entered && (!animated() || !ready) ? 'static' : 'idle');
      if (snap || !animated() || transform === 'none' || !grip.animate) return;
      state('settling');
      const stamp = generation;
      const animation = grip.animate([{transform}, {transform:'none'}], {duration:180, easing:'ease-out'});
      animations = [animation];
      animation.finished.then(() => {
        if (dead || stamp !== generation) return;
        animations = []; state('idle');
      }).catch(() => {});
    }
    function play() {
      if (played || !entered) return;
      if (!animated() || !grip.animate) { state('static'); return; }
      played = true;
      cancelAnimations(); state('active');
      const stamp = generation;
      const scale = host.getBoundingClientRect().width / 384;
      const pose = (x,y,angle) => `translate(${x*scale}px,${y*scale}px) rotate(${angle}deg)`;
      const duration = 2800;
      const run = (target,frames,options={}) => {
        if (target) animations.push(target.animate(frames,{duration,easing:'linear',...options}));
      };
      // Reach with the left paw only. The right paw/flask remain planted.
      run(grip,[
        {transform:'none',offset:0,easing:'ease-in-out'},
        {transform:pose(8,-2,-14),offset:.12,easing:'ease-in-out'},
        {transform:pose(36,-2,-42),offset:.25},
        {transform:pose(36,-2,-42),offset:.32,easing:'ease-in-out'},
        {transform:pose(18,1,-19),offset:.43,easing:'ease-in-out'},
        {transform:'none',offset:.54},{transform:'none',offset:1}
      ]);
      run(bubbles.querySelector('.g5-chemistry-pellet'),[
        {opacity:0,transform:'translate(0,0)',offset:0},
        {opacity:1,transform:'translate(0,0)',offset:.02},
        {opacity:1,transform:'translate(10px,-22px)',offset:.12},
        {opacity:1,transform:'translate(28px,-59px)',offset:.25},
        {opacity:1,transform:'translate(28px,-59px)',offset:.28,easing:'cubic-bezier(.45,0,1,1)'},
        {opacity:1,transform:'translate(30px,-32px)',offset:.35},
        {opacity:0,transform:'translate(30px,-22px)',offset:.375},
        {opacity:0,transform:'translate(30px,-22px)',offset:1}
      ]);
      run(bubbles.querySelector('.g5-chemistry-liquid'),[
        {opacity:0,transform:'translateY(48px)',offset:0},
        {opacity:0,transform:'translateY(48px)',offset:.34},
        {opacity:.95,transform:'translateY(0)',offset:.52},
        {opacity:.95,transform:'translateY(0)',offset:.72},
        {opacity:0,transform:'translateY(48px)',offset:.95},{opacity:0,offset:1}
      ]);
      run(bubbles.querySelector('.g5-chemistry-foam'),[
        {opacity:0,transform:'scale(.5,.15)',offset:0},
        {opacity:0,transform:'scale(.5,.15)',offset:.35},
        {opacity:1,transform:'scale(.8,.5)',offset:.43},
        {opacity:1,transform:'scale(1,1)',offset:.56},
        {opacity:1,transform:'scale(1.04,1.06)',offset:.68},
        {opacity:1,transform:'scale(1,1)',offset:.78},
        {opacity:0,transform:'scale(.65,.2)',offset:.97},{opacity:0,offset:1}
      ]);
      run(bubbles.querySelector('.g5-chemistry-spill'),[
        {opacity:0,transform:'scaleY(.05)',offset:0},
        {opacity:0,transform:'scaleY(.05)',offset:.48},
        {opacity:1,transform:'scaleY(.65)',offset:.6},
        {opacity:1,transform:'scaleY(1)',offset:.73},
        {opacity:1,transform:'scaleY(1)',offset:.83},
        {opacity:0,transform:'scaleY(1)',offset:.98},{opacity:0,offset:1}
      ]);
      bubbles.querySelectorAll('.g5-chemistry-bubble').forEach((bubble,index) => {
        run(bubble,[
          {opacity:0,transform:'translate(0,0) scale(.7)'},
          {opacity:.9,transform:`translate(${[-4,6,-2][index]}px,-15px) scale(1)`,offset:.25},
          {opacity:0,transform:`translate(${[-9,12,-5][index]}px,-40px) scale(1.2)`}
        ],{duration:850,delay:[1110,1390,1660][index],easing:'ease-out'});
      });
      // Smaller pupils expose more white for a brief surprised expression.
      host.querySelectorAll('.g5-eye-pupil').forEach(pupil => run(pupil,[
        {transform:'translate(-50%,-50%) translateY(18%)',offset:0},
        {transform:'translate(-50%,-50%) translateY(18%)',offset:.48},
        {transform:'translate(-50%,-50%) scale(.76)',offset:.55},
        {transform:'translate(-50%,-50%) scale(.76)',offset:.72},
        {transform:'translate(-50%,-50%) translateY(18%)',offset:.84},
        {transform:'translate(-50%,-50%) translateY(18%)',offset:1}
      ]));
      Promise.all(animations.map(animation => animation.finished)).then(() => {
        if (dead || stamp !== generation) return;
        animations = []; state('idle');
      }).catch(() => {});
    }
    function updateIntent() {
      const next = pointerInside || keyboardInside;
      if (next === entered) return;
      entered = next;
      if (entered) { played = false; play(); }
      else { played = false; settle(); }
    }
    function focusVisible() {
      keyboardInside = card.matches(':focus-visible') || !!card.querySelector(':focus-visible');
      updateIntent();
    }
    function restoreBase() {
      if (originalBase === null) host.removeAttribute('data-g5-eye-base');
      else host.setAttribute('data-g5-eye-base', originalBase);
    }
    function failedReplacement() {
      if (dead) return;
      ready = false; swapped = false;
      host.removeAttribute('data-g5-chemistry-ready');
      host.removeAttribute('data-g5-chemistry-pending');
      settle(true); restoreBase();
      replacement?.destroy(); replacement = null;
      window.GetA5Mascot.attach(host);
    }
    card.addEventListener('pointerenter', event => {
      if (event.pointerType !== 'mouse' && event.pointerType !== 'pen') return;
      pointerInside = true; updateIntent();
    }, options);
    card.addEventListener('pointerleave', () => { pointerInside = false; updateIntent(); }, options);
    card.addEventListener('pointercancel', () => { pointerInside = false; updateIntent(); }, options);
    card.addEventListener('focusin', focusVisible, options);
    card.addEventListener('focusout', () => queueMicrotask(() => { if (!dead) focusVisible(); }), options);
    const intersection = new IntersectionObserver(entries => {
      onscreen = entries[0].isIntersecting;
      if (!onscreen) settle(true);
      else if (entered) play();
    });
    intersection.observe(host);
    const handle = {
      halt() { if (entered) played = true; settle(true); },
      destroy(restore = true) {
        if (dead) return;
        dead = true; events.abort(); intersection.disconnect(); cancelAnimations();
        grip.remove(); support.remove(); bubbles.remove();
        host.removeAttribute('data-g5-chemistry-ready'); host.removeAttribute('data-g5-chemistry-pending'); host.removeAttribute('data-g5-chemistry-state');
        if (swapped) {
          replacement?.destroy(); restoreBase();
          if (restore && host.isConnected) window.GetA5Mascot.attach(host);
        }
        mounted.delete(host);
        if (!mounted.size) { detachObserver?.disconnect(); detachObserver = null; lifecycle?.abort(); lifecycle = null; }
      }
    };
    mounted.set(host, handle);
    state('idle');
    Promise.all([preload(baseURL, events.signal), preload(supportURL, events.signal), preload(pawURL, events.signal)]).then(([, supportImage, pawImage]) => {
      if (dead || !host.isConnected) return;
      support.append(supportImage); grip.append(pawImage);
      host.dataset.g5ChemistryPending = 'true';
      host.dataset.g5EyeBase = baseURL;
      swapped = true;
      try {
        replacement = window.GetA5Mascot.attach(host, {onReady:() => {
          if (dead || !swapped) return;
          ready = true;
          host.dataset.g5ChemistryReady = 'true';
          host.removeAttribute('data-g5-chemistry-pending');
          if (entered) play();
        }});
        host.querySelector('.g5-eye-rig > img')?.addEventListener('error', failedReplacement, {...options, once:true});
      } catch { failedReplacement(); }
    }).catch(() => { /* Retain the complete illustration and existing eye rig. */ });
  }

  function mount(root = document) {
    if (root.matches?.(selector)) attach(root);
    root.querySelectorAll(selector).forEach(attach);
  }
  function destroyAll() { for (const handle of [...mounted.values()]) handle.destroy(); }
  window.GetA5Chemistry = Object.freeze({mount, destroyAll});
  mount();
})();
