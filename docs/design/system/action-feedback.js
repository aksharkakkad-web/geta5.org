/* Explicit action adapter. No auto-save, backend, storage or demo result.
   attach(button,{perform,errorTarget?,errorMessage?}) → {run,reset,destroy}.
   perform({signal,button}) must resolve only when its action actually succeeds. */
(() => {
  'use strict';
  const mounted = new Map();
  const aborted = () => new DOMException('Action feedback cancelled', 'AbortError');
  function wait(milliseconds, signal) {
    return new Promise((resolve,reject) => {
      const timer = setTimeout(() => { signal.removeEventListener('abort',cancel); resolve(); },milliseconds);
      function cancel() { clearTimeout(timer); signal.removeEventListener('abort',cancel); reject(aborted()); }
      signal.addEventListener('abort',cancel,{once:true});
      if (signal.aborted) cancel();
    });
  }
  function attach(button,{perform,errorTarget=null,errorMessage='Couldn’t save. Please try again.'}={}) {
    if (button?.tagName !== 'BUTTON' || typeof perform !== 'function') throw new TypeError('A native button and perform function are required');
    mounted.get(button)?.destroy();
    const events = new AbortController();
    const options = {signal:events.signal};
    const originalNodes = [...button.childNodes];
    const original = Object.fromEntries(['aria-label','aria-busy','aria-disabled','data-g5-action-state','data-g5-action-long'].map(name=>[name,button.getAttribute(name)]));
    const hadClass = button.classList.contains('g5-action-feedback');
    const content = document.createElement('span'); content.className = 'g5-action-content'; content.append(...originalNodes);
    const shimmer = document.createElement('span'); shimmer.className = 'g5-action-shimmer'; shimmer.setAttribute('aria-hidden','true');
    const result = document.createElement('span'); result.className = 'g5-action-result'; result.setAttribute('aria-hidden','true');
    result.innerHTML = '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="m5 12 4.5 4.5L19 7" pathLength="1" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg>';
    const pendingMark=document.createElement('span');pendingMark.className='g5-action-pending';pendingMark.setAttribute('aria-hidden','true');
    const live = document.createElement('span'); live.className = 'g5-action-live'; live.setAttribute('role','status'); live.setAttribute('aria-live','polite'); live.setAttribute('aria-atomic','true');
    const ownsError = !errorTarget;
    const error = errorTarget || document.createElement('p');
    const errorOriginal = {nodes:[...error.childNodes],hidden:error.hidden,role:error.getAttribute('role')};
    if (ownsError) { error.className = 'g5-action-error'; button.after(error); }
    error.hidden = true; error.setAttribute('role','alert');
    button.append(content,shimmer,pendingMark,result); button.after(live); button.classList.add('g5-action-feedback');
    // Decorative success replaces the visible label, while the original action
    // name stays stable and a separate live region announces the result once.
    if (!original['aria-label']) button.setAttribute('aria-label',content.textContent.trim().replace(/\s+/g,' '));
    let dead=false,pending=false,controller=null,generation=0,current=null,value,longTimer=0;
    const restore = name => { if(original[name]===null) button.removeAttribute(name); else button.setAttribute(name,original[name]); };
    const state = name => { button.dataset.g5ActionState=name; };
    function reset() {
      if (dead) return;
      generation++; clearTimeout(longTimer);longTimer=0;button.removeAttribute('data-g5-action-long'); controller?.abort(); controller=null; pending=false; current=null; value=undefined;
      state('idle'); restore('aria-busy'); restore('aria-disabled'); live.textContent=''; error.hidden=true;
    }
    function run() {
      if (dead) return Promise.reject(aborted());
      if (pending) return current;
      if (button.dataset.g5ActionState==='success') return Promise.resolve(value);
      if (button.disabled || original['aria-disabled']==='true') return Promise.reject(new Error('Action is unavailable'));
      const stamp=++generation;
      const taskController=new AbortController(); controller=taskController;
      pending=true; state('pending');button.removeAttribute('data-g5-action-long');longTimer=setTimeout(()=>{if(!dead&&pending&&stamp===generation)button.dataset.g5ActionLong='true';},1000); error.hidden=true; live.textContent='Saving…';
      button.setAttribute('aria-busy','true'); button.setAttribute('aria-disabled','true');
      current=(async()=>{
        try {
          const results=await Promise.all([
            Promise.resolve().then(()=>{ if(taskController.signal.aborted)throw aborted(); return perform({signal:taskController.signal,button}); }),
            wait(400,taskController.signal)
          ]);
          if (dead || stamp!==generation || taskController.signal.aborted) throw aborted();
          value=results[0]; state('success'); restore('aria-busy'); live.textContent='Saved';
          return value;
        } catch (failure) {
          if (!dead && stamp===generation && !taskController.signal.aborted) {
            state('error'); restore('aria-busy'); restore('aria-disabled'); live.textContent='';
            error.textContent=errorMessage; error.hidden=false; taskController.abort();
          }
          throw failure;
        } finally {
          if (stamp===generation) { clearTimeout(longTimer);longTimer=0;button.removeAttribute('data-g5-action-long');pending=false; controller=null; }
        }
      })();
      return current;
    }
    function destroy() {
      if (dead) return;
      reset(); dead=true; events.abort();
      button.replaceChildren(...originalNodes); live.remove();
      if (!hadClass) button.classList.remove('g5-action-feedback');
      for (const name of Object.keys(original)) restore(name);
      if (ownsError) error.remove();
      else { error.replaceChildren(...errorOriginal.nodes); error.hidden=errorOriginal.hidden; if(errorOriginal.role===null)error.removeAttribute('role');else error.setAttribute('role',errorOriginal.role); }
      mounted.delete(button);
    }
    const handle=Object.freeze({run,reset,destroy}); mounted.set(button,handle); state('idle');
    button.addEventListener('click',event=>{ event.preventDefault(); if(!pending && button.dataset.g5ActionState!=='success') run().catch(()=>{}); },options);
    window.addEventListener('pagehide',event=>{ if(event.persisted){if(pending)reset();}else destroy(); },options);
    return handle;
  }
  function destroyAll() { for(const handle of [...mounted.values()]) handle.destroy(); }
  window.GetA5ActionFeedback=Object.freeze({attach,destroyAll});
})();
