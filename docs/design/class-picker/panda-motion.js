/* Local, silent panda animation. No libraries, services, persistence or task-state writes. */
(() => {
  'use strict';
  const base = new URL('assets/', document.currentScript.src);
  const bambooTexture = new URL('../screens/dashboard/assets/bamboo-edge.png', document.currentScript.src).href;
  const reduce = matchMedia('(prefers-reduced-motion: reduce)');
  const assets = Object.fromEntries(['idle', 'chew-closed', 'chew-open', 'climb-a', 'climb-b', 'blink', 'look-left']
    .map(name => [name, new URL(`panda-${name}.webp`, base).href]));
  let current = null;
  const ease = 'cubic-bezier(.2,.7,.3,1)';
  const usable = state => current === state && !state.dead && state.dialog.open && !document.hidden;
  const motionAllowed = state => usable(state) && !reduce.matches;

  function later(state, action, delay) {
    const id = setTimeout(() => {
      state.timers.delete(id);
      if (usable(state)) action();
    }, delay);
    state.timers.add(id);
    return id;
  }
  function clearTimers(state) {
    state.timers.forEach(clearTimeout);
    state.timers.clear();
  }
  function cancelAnimations(state) {
    state.animations.forEach(animation => animation.cancel());
    state.animations.clear();
  }
  function animate(state, element, frames, options) {
    if (!motionAllowed(state)) return Promise.reject(new Error('Panda motion cancelled'));
    const animation = element.animate(frames, { fill:'both', ...options });
    state.animations.add(animation);
    return animation.finished.then(() => {
      if (!motionAllowed(state)) throw new Error('Panda motion cancelled');
      const last = frames[frames.length - 1];
      Object.entries(last).forEach(([key, value]) => {
        if (!['offset', 'easing', 'composite'].includes(key)) element.style[key] = value;
      });
      animation.cancel();
      state.animations.delete(animation);
    });
  }
  function settle(state, schedule = true) {
    clearTimers(state);
    cancelAnimations(state);
    state.scene?.remove();
    state.scene = null;
    state.busy = false;
    state.generation += 1;
    state.stage.dataset.pandaState = 'resting';
    state.stage.dataset.pandaExpression = 'idle';
    state.stage.dataset.pandaGaze = 'right';
    state.gazeLeft = false;
    state.body.style.transform = '';
    if (schedule && motionAllowed(state)) scheduleIdle(state);
  }
  function scheduleIdle(state) {
    if (!motionAllowed(state) || state.busy) return;
    later(state, () => blink(state), 6500 + Math.random() * 3800);
    later(state, () => reaction(state, 'snack'), 23000 + Math.random() * 12000);
  }
  function blink(state) {
    if (!motionAllowed(state) || state.busy) return;
    state.stage.dataset.pandaExpression = 'blink';
    later(state, () => {
      state.stage.dataset.pandaExpression = 'idle';
      // The two eyes travel together; a full-pose asset keeps the eye patches perfectly still.
      const leftReady = state.lookLeft.complete && state.lookLeft.naturalWidth > 0;
      state.gazeLeft = leftReady && !state.gazeLeft;
      state.stage.dataset.pandaGaze = state.gazeLeft ? 'left' : 'right';
      later(state, () => blink(state), 6500 + Math.random() * 3800);
    }, 130);
  }
  async function reaction(state, kind, explicit = false) {
    if (!usable(state) || state.busy) return;
    if (reduce.matches) {
      // An intentional tap still gets a visible response, without movement or automatic activity.
      if (explicit && kind === 'snack') {
        clearTimers(state);
        state.busy = true;
        state.stage.dataset.pandaGaze = 'right';
        state.stage.dataset.pandaExpression = 'chew-closed';
        later(state, () => settle(state, false), 900);
      }
      return;
    }
    clearTimers(state);
    state.busy = true;
    const generation = ++state.generation;
    try {
      if (kind === 'snack') {
        // Three little bites: the two hand-drawn mouth frames preserve the panda's identity.
        for (let bite = 0; bite < 3; bite += 1) {
          state.stage.dataset.pandaExpression = 'chew-open';
          await animate(state, state.body, [
            { transform:'translateY(0) rotate(0)' },
            { transform:'translateY(.7px) rotate(.7deg)' },
          ], { duration:185, easing:'ease-in-out' });
          state.stage.dataset.pandaExpression = 'chew-closed';
          await animate(state, state.body, [
            { transform:'translateY(.7px) rotate(.7deg)' },
            { transform:'translateY(0) rotate(0)' },
          ], { duration:225, easing:'ease-in-out' });
        }
      } else {
        await animate(state, state.body, [
          { transform:'translateY(0) rotate(0) scale(1)' },
          { transform:'translateY(2px) rotate(-2deg) scale(1.02,.98)', offset:.48 },
          { transform:'translateY(0) rotate(0) scale(1)' },
        ], { duration:380, easing:ease });
      }
    } catch { /* Closing or changing the view ends the decorative reaction. */ }
    finally {
      if (current === state && !state.dead && generation === state.generation) settle(state);
    }
  }
  function destroy() {
    const state = current;
    if (!state) return;
    state.dead = true;
    clearTimers(state);
    cancelAnimations(state);
    state.events.abort();
    state.eyeRig?.destroy();
    state.observer.disconnect();
    state.scene?.remove();
    state.body.style.transform = '';
    delete state.stage.dataset.pandaState;
    delete state.stage.dataset.pandaExpression;
    delete state.stage.dataset.pandaGaze;
    current = null;
  }
  function bind(dialog) {
    destroy();
    const stage = dialog.querySelector('.mascot-stage');
    const arrival = stage?.querySelector('.mascot-arrival');
    const body = stage?.querySelector('.panda-body');
    if (!stage || !arrival || !body) return;
    if (!body.querySelector('.panda-blink')) {
      const image = document.createElement('img');
      image.className = 'panda-frame panda-blink';
      image.src = assets.blink;
      image.alt = '';
      image.width = image.height = 1280;
      image.draggable = false;
      body.append(image);
    }
    let lookLeft = body.querySelector('.panda-look-left');
    if (!lookLeft) {
      lookLeft = document.createElement('img');
      lookLeft.className = 'panda-frame panda-look-left';
      lookLeft.src = assets['look-left'];
      lookLeft.alt = '';
      lookLeft.width = lookLeft.height = 1280;
      lookLeft.draggable = false;
      body.append(lookLeft);
    }
    const state = {
      dialog, stage, arrival, body, lookLeft, gazeLeft:false, dead:false, busy:false, entered:false, generation:0,
      timers:new Set(), animations:new Set(), events:new AbortController(), scene:null,
    };
    current = state;
    state.eyeRig = window.GetA5Mascot?.attach(stage,{surface:body,active:()=>usable(state)&&!state.busy&&stage.dataset.pandaState==='resting'&&stage.dataset.pandaExpression==='idle'});
    const options = { signal:state.events.signal };
    stage.addEventListener('click', () => reaction(state, 'snack', true), options);
    dialog.addEventListener('close', () => settle(state, false), options);
    // Resizing cannot leave a sprite at a stale coordinate or obstruct the form.
    window.addEventListener('resize', () => settle(state), options);
    window.visualViewport?.addEventListener('resize', () => settle(state), options);
    document.addEventListener('visibilitychange', () => settle(state, !document.hidden), options);
    reduce.addEventListener('change', () => settle(state), options);
    state.observer = new MutationObserver(() => {
      if (!dialog.open) settle(state, false);
      else if (!state.entered && !state.busy) scheduleIdle(state);
    });
    state.observer.observe(dialog, { attributes:true, attributeFilter:['open'] });
    settle(state);
  }
  function bambooMarkup(height) {
    // Use the background's actual shaded culm, cropped to one stalk at the existing grip axis.
    return `<svg class="panda-welcome-bamboo" viewBox="0 0 76 ${height}" style="height:${height}px" aria-hidden="true" fill="none">
      <defs>
        <linearGradient id="welcome-bamboo-feather"><stop stop-color="white" stop-opacity="0"/><stop offset=".12" stop-color="white"/><stop offset=".88" stop-color="white"/><stop offset="1" stop-color="white" stop-opacity="0"/></linearGradient>
        <mask id="welcome-bamboo-mask" maskUnits="userSpaceOnUse" x="0" y="-20" width="76" height="${height + 20}"><rect x="25" y="-20" width="26" height="${height + 10}" fill="url(#welcome-bamboo-feather)"/></mask>
      </defs>
      <g mask="url(#welcome-bamboo-mask)"><svg x="25" y="-20" width="26" height="${height + 10}" viewBox="350 0 178 1536" preserveAspectRatio="none" overflow="hidden"><image href="${bambooTexture}" width="1024" height="1536"/></svg></g>
    </svg>`;
  }
  async function enter(dialog) {
    const state = current;
    if (!state || state.dialog !== dialog || state.entered || !motionAllowed(state)) return;
    state.entered = true;
    clearTimers(state);
    state.busy = true;
    const generation = ++state.generation;
    const measured = state.arrival.getBoundingClientRect();
    // The popup content initially translates 6px; target its final layout, not that transient offset.
    const shellTransform = getComputedStyle(dialog.querySelector('.dialog-shell')).transform;
    const reveal = shellTransform === 'none' ? { m41:0, m42:0 } : new DOMMatrixReadOnly(shellTransform);
    const destination = { left:measured.left-reveal.m41, top:measured.top-reveal.m42, width:measured.width };
    const size = destination.width;
    const groundY = destination.top + size * .94;
    const centerX = destination.left + size * .496;
    const climbScale = window.innerWidth <= 480 ? .78 : 1;
    const climbSize = size * climbScale;
    const climbLeft = destination.left + (size-climbSize)*.5;
    const climbStart = -climbSize * 1.15;
    const climbEnd = climbScale < 1 ? Math.max(2,destination.top-size*.32) : destination.top-size*.48;
    const stalkX = climbLeft + climbSize * .30;
    const stalkHeight = Math.max(80, climbEnd + climbSize * .80 + 24);
    const scene = document.createElement('div');
    scene.className = 'panda-welcome-scene';
    scene.setAttribute('aria-hidden', 'true');
    scene.innerHTML = `${bambooMarkup(stalkHeight)}<div class="panda-welcome-shadow"></div>
      <div class="panda-welcome-actor" data-pose="climb">
        ${['climb-a', 'climb-b'].map(name => `<img class="intro-${name}" src="${assets[name]}" alt="" width="384" height="384" draggable="false">`).join('')}
      </div><div class="panda-welcome-seat"><img src="${assets.idle}" alt="" width="384" height="384" draggable="false"></div>`;
    state.scene = scene;
    dialog.append(scene);
    const actor = scene.querySelector('.panda-welcome-actor');
    const seat = scene.querySelector('.panda-welcome-seat');
    const stalk = scene.querySelector('.panda-welcome-bamboo');
    const shadow = scene.querySelector('.panda-welcome-shadow');
    actor.style.width = actor.style.height = `${climbSize}px`;
    seat.style.width = seat.style.height = `${size}px`;
    actor.style.transformOrigin = '49.6% 50%';
    seat.style.left = `${destination.left}px`;
    seat.style.top = `${destination.top}px`;
    stalk.style.left = `${stalkX - 38}px`;
    const restingShadow = getComputedStyle(state.stage, '::after');
    const shadowWidth = parseFloat(restingShadow.width) || size * .68;
    shadow.style.width = `${shadowWidth}px`;
    shadow.style.height = '5px';
    shadow.style.left = '0';
    shadow.style.top = `${groundY - 2}px`;
    const shadowPose = (scale, opacity, blur) => ({
      transform:`translateX(${centerX - shadowWidth / 2}px) scaleX(${scale})`, opacity,
      filter:`blur(${blur}px)`, backgroundColor:restingShadow.backgroundColor,
    });
    const pose = (y, angle = 0, sx = 1, sy = sx) =>
      `translate(${climbLeft}px,${y}px) rotate(${angle}deg) scale(${sx},${sy})`;
    const samples = (count, frame) => Array.from({ length:count }, (_, i) => ({ ...frame(i/(count-1)), offset:i/(count-1) }));
    state.stage.dataset.pandaState = 'entering';
    try {
      await animate(state,stalk,[
        { transform:`translateY(${-stalkHeight-30}px) rotate(-4deg)` },
        { transform:'translateY(0) rotate(0)' },
      ],{ duration:520,easing:'cubic-bezier(.19,.8,.29,1)' });
      actor.style.opacity = '1';
      await animate(state,actor,samples(31,t => ({
        transform:pose(climbStart+(climbEnd-climbStart)*t,Math.sin(t*Math.PI*6)*1.5),
      })),{ duration:1080,easing:'linear' });
      // Release directly above the final seat. Align the head through the airborne pose change.
      const launchOffset = climbEnd + climbSize*.32 - (destination.top+size*.34) - size*.60*(1-climbScale);
      const dropDuration = 460;
      actor.dataset.pose = 'climb-still';
      animate(state,actor,samples(29,t => ({ transform:pose(climbEnd-launchOffset*t*t) })),
        { duration:dropDuration,easing:'linear' }).catch(() => {});
      animate(state,actor,[{ opacity:1 },{ opacity:0 }],{ duration:140,easing:'linear' }).catch(() => {});
      animate(state,seat,[{ opacity:0 },{ opacity:1 }],{ duration:140,easing:'linear' }).catch(() => {});
      animate(state,stalk,[
        { transform:'translateY(0) rotate(0)',opacity:1 },
        { transform:`translateY(${-stalkHeight-35}px) rotate(2deg)`,opacity:0 },
      ],{ duration:620,easing:'cubic-bezier(.55,0,.85,.4)' }).catch(() => {});
      animate(state,shadow,samples(29,t => shadowPose(1.45-.45*t,.04+.44*t*t,2*(1-t))),
        { duration:dropDuration,easing:'linear' }).catch(() => {});
      await animate(state,seat,samples(29,t => ({
        transform:`translateY(${launchOffset*(1-t*t)}px) scale(${climbScale+(1-climbScale)*t-.025*Math.sin(Math.PI*t)},${climbScale+(1-climbScale)*t+.035*Math.sin(Math.PI*t)})`,
      })),{ duration:dropDuration,easing:'linear' });
      // Contact stays fixed at the paws: compression absorbs the fall, then relaxes into rest.
      animate(state,shadow,[shadowPose(1,.48,0),shadowPose(1.10,.53,.15)],
        { duration:100,easing:'ease-out' }).catch(() => {});
      await animate(state,seat,[{ transform:'scale(1,1)' },{ transform:'scale(1.07,.88)' }],
        { duration:100,easing:'cubic-bezier(.1,.6,.25,1)' });
      animate(state,shadow,[shadowPose(1.10,.53,.15),shadowPose(1,.48,0)],
        { duration:320,easing:ease }).catch(() => {});
      await animate(state,seat,[
        { transform:'scale(1.07,.88)' },
        { transform:'scale(.985,1.018)',offset:.65 },
        { transform:'scale(1,1)' },
      ],{ duration:320,easing:ease });
      settle(state,false);
      await reaction(state,'snack');
    } catch {
      if (current === state && !state.dead && generation === state.generation) settle(state);
    }
  }
  window.GetA5Panda = Object.freeze({
    bind, enter, destroy,
    react(kind = 'happy') { if (current) reaction(current, kind); },
  });
})();
