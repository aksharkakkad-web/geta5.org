/* Native overlay helper plus opt-in patterns.html fixtures. No network or persistence. */
(() => {
  'use strict';
  const events = new AbortController(), on = (el,type,fn) => el?.addEventListener(type,fn,{signal:events.signal});
  const byId = id => document.getElementById(id), triggers = new WeakMap();
  const timers = new Set();
  function later(fn,ms) { const id=setTimeout(()=>{timers.delete(id);fn();},ms);timers.add(id);return id; }
  function open(dialog,trigger=document.activeElement) {
    if (!(dialog instanceof HTMLDialogElement) || dialog.open) return;
    const disclosure=trigger?.closest('[data-g5-disclosure]'); if(disclosure)disclosure.open=false;
    triggers.set(dialog,trigger);dialog.showModal();
    dialog.querySelector('[autofocus],input:not([disabled]),select:not([disabled]),textarea:not([disabled]),button')?.focus();
  }
  function close(dialog) { if(dialog?.open)dialog.close(); }
  document.querySelectorAll('dialog.g5-dialog').forEach(dialog=>{
    on(dialog,'close',()=>{ const trigger=triggers.get(dialog);if(trigger?.isConnected)trigger.focus(); });
    dialog.querySelectorAll('[data-g5-close]').forEach(button=>on(button,'click',()=>close(dialog)));
  });
  document.querySelectorAll('[data-g5-open]').forEach(button=>on(button,'click',()=>open(byId(button.dataset.g5Open),button)));
  on(document,'keydown',event=>{
    if(event.key==='Escape') {
      document.querySelectorAll('[data-g5-disclosure][open]').forEach(el=>{el.open=false;el.querySelector('summary')?.focus();});
      document.querySelectorAll('.g5-pattern-tooltip').forEach(el=>el.dataset.dismissed='true');
    }
  });
  on(document,'click',event=>document.querySelectorAll('[data-g5-disclosure][open]').forEach(el=>{if(!el.contains(event.target))el.open=false;}));
  document.querySelectorAll('.g5-pattern-tooltip').forEach(el=>{
    on(el,'pointerenter',()=>delete el.dataset.dismissed);on(el,'focusin',()=>delete el.dataset.dismissed);
  });
  window.GetA5Patterns=Object.freeze({open,close});
  // Everything below is the explicitly labeled workbench fixture controller.
  if (!byId('scope-open')) return;
  let savedScope=['1.1'],joinGeneration=0,toastTimer=0;
  const topics=[...document.querySelectorAll('#scope-topics input')],all=byId('scope-all');
  function updateScope() {
    const count=topics.filter(input=>input.checked).length;
    all.checked=count===topics.length;all.indeterminate=count>0&&count<topics.length;
    byId('scope-count').textContent=`${count} of ${topics.length} topics selected`;
    byId('scope-apply').disabled=count===0;
  }
  on(byId('scope-open'),'click',event=>{topics.forEach(input=>input.checked=savedScope.includes(input.value));updateScope();open(byId('scope-dialog'),event.currentTarget);});
  topics.forEach(input=>on(input,'change',updateScope));
  on(all,'change',()=>{topics.forEach(input=>input.checked=all.checked);updateScope();});
  on(byId('scope-apply'),'click',()=>{savedScope=topics.filter(input=>input.checked).map(input=>input.value);byId('scope-summary').textContent=`${savedScope.length} ${savedScope.length===1?'topic':'topics'} selected`;close(byId('scope-dialog'));});
  const taskStates={
    'not-started':['Not started',0,'Start preview','Due today'],progress:['In progress',4,'Resume preview','Due today'],ready:['Ready to submit',10,'Review preview','Due today'],submitting:['Submitting',10,'Submitting preview','Due today'],submitted:['Submitted',10,'View preview','Submitted on time'],late:['Submitted late',10,'View preview','Submitted 1 day late'],overdue:['Overdue',4,'Resume preview','Overdue by 1 day'],withdrawn:['Withdrawn',4,'Unavailable','Assignment withdrawn']
  };
  function renderTask() {
    const state=byId('assignment-state').value,[label,count,action,due]=taskStates[state];
    byId('assignment-card').dataset.state=state;byId('task-state-label').textContent=label;
    byId('task-count').textContent=`${count} of 10 answered`;byId('task-progress').value=count;byId('task-progress').setAttribute('aria-label',`Assignment completion, ${count} of 10 answered`);
    byId('task-due').textContent=['submitted','late','withdrawn'].includes(state)?'Due date':due;byId('task-action').textContent=action;byId('task-action').disabled=['submitting','withdrawn'].includes(state);
    if(state==='submitting')byId('task-action').setAttribute('aria-busy','true');else byId('task-action').removeAttribute('aria-busy');
    byId('task-action-note').textContent='';
  }
  on(byId('assignment-state'),'change',renderTask);
  on(byId('task-action'),'click',()=>byId('task-action-note').textContent='This is a component state preview. No assignment was opened or submitted.');
  let savedPreferences=null;
  const save=window.GetA5ActionFeedback.attach(byId('preferences-save'),{
    errorTarget:byId('preferences-error'),errorMessage:'Preview could not save. Check the session name and failure toggle, then try again.',
    perform:({signal})=>new Promise((resolve,reject)=>{
      const input=byId('session-title'),invalid=!input.value.trim();input.setAttribute('aria-invalid',String(invalid));byId('session-name-error').hidden=!invalid;byId('session-name-error').textContent='Enter a session name.';
      if(invalid){input.focus();reject(new Error('Name required'));return;}
      const snapshot={name:input.value.trim(),order:document.querySelector('[name=order]:checked').value,timer:byId('timer-switch').checked};
      const id=later(()=>{signal.removeEventListener('abort',cancel);if(byId('save-fail').checked)reject(new Error('Fixture failure'));else {savedPreferences=snapshot;resolve(snapshot);}},650);
      function cancel(){clearTimeout(id);timers.delete(id);reject(new DOMException('Cancelled','AbortError'));}signal.addEventListener('abort',cancel,{once:true});
    })
  });
  on(byId('preferences-form'),'submit',event=>{event.preventDefault();save.run().catch(()=>{});});
  on(byId('preferences-form'),'input',()=>{save.reset();byId('session-title').removeAttribute('aria-invalid');byId('session-name-error').hidden=true;});
  function cancelJoin(){joinGeneration++;byId('join-check').disabled=false;byId('join-check').removeAttribute('aria-busy');}
  on(byId('join-dialog'),'close',cancelJoin);
  on(byId('join-code'),'input',()=>{cancelJoin();byId('join-status').textContent='';byId('join-preview').hidden=true;byId('join-code').removeAttribute('aria-invalid');});
  on(byId('join-form'),'submit',event=>{
    event.preventDefault();if(byId('join-check').disabled)return;
    const invalid=!byId('join-code').value.trim();byId('join-code').setAttribute('aria-invalid',String(invalid));byId('join-preview').hidden=true;
    if(invalid){byId('join-status').textContent='Enter a class code.';byId('join-code').focus();return;}
    const generation=++joinGeneration,result=byId('join-result').value;byId('join-check').disabled=true;byId('join-check').setAttribute('aria-busy','true');byId('join-status').textContent='Checking the local response fixture…';
    later(()=>{if(generation!==joinGeneration||!byId('join-dialog').open)return;
      cancelJoin();const copy={valid:'Class preview found.',invalid:'Code not found. Check it with your teacher.',expired:'This code has expired. Ask your teacher for a new one.',member:'You are already in this class in the selected fixture.',network:'Could not check the code. Your entry is still here. Try again.'};
      byId('join-status').textContent=copy[result];byId('join-preview').hidden=result!=='valid';byId('join-code').setAttribute('aria-invalid',String(['invalid','expired'].includes(result)));
    },650);
  });
  on(byId('account-form'),'submit',event=>{event.preventDefault();const input=byId('account-email'),valid=!!input.value.trim()&&input.validity.valid;input.setAttribute('aria-invalid',String(!valid));byId('account-status').textContent=valid?'Address format is valid. No sign-in request was sent.':'Enter a complete email address.';if(!valid)input.focus();});
  on(byId('account-email'),'input',()=>{byId('account-email').removeAttribute('aria-invalid');byId('account-status').textContent='';});
  on(byId('copy-code'),'click',async()=>{try{await navigator.clipboard.writeText(byId('teacher-code').textContent);byId('copy-status').textContent='Demo code copied.';}catch{byId('copy-status').textContent='Copy is unavailable. Select DEMO123 above and copy it manually.';}});
  const roster=[['Student A','submitted',10,8],['Student B','progress',4,2],['Student C','not-started',0,null],['Student D','submitted',10,7],['Student E','progress',6,4],['Student F','submitted',10,9],['Student G','not-started',0,null]];
  let page=0,ascending=true;const pageSize=4;
  const filtered=()=>roster.filter(row=>row[0].toLowerCase().includes(byId('roster-search').value.toLowerCase())&&(byId('roster-filter').value==='all'||row[1]===byId('roster-filter').value)).sort((a,b)=>ascending?a[0].localeCompare(b[0]):b[0].localeCompare(a[0]));
  const statuses={submitted:'Submitted',progress:'In progress','not-started':'Not started'};
  function renderRoster(){const rows=filtered();page=Math.min(page,Math.max(0,Math.ceil(rows.length/pageSize)-1));const visible=rows.slice(page*pageSize,(page+1)*pageSize),body=byId('roster-body');body.replaceChildren();
    visible.forEach(row=>{const tr=document.createElement('tr');[row[0],statuses[row[1]],`${row[2]} of 10`,row[3]===null?'No scored attempts':`${row[3]} of ${row[2]} (${Math.round(row[3]/row[2]*100)}%)`].forEach((value,index)=>{const cell=document.createElement(index===0?'th':'td');if(index===0)cell.scope='row';cell.textContent=value;tr.append(cell);});body.append(tr);});
    byId('roster-empty').hidden=rows.length>0;byId('roster-range').textContent=rows.length?`${page*pageSize+1} to ${Math.min((page+1)*pageSize,rows.length)} of ${rows.length} fixture students`:'0 fixture students';byId('roster-prev').disabled=page===0;byId('roster-next').disabled=(page+1)*pageSize>=rows.length;
    byId('name-header').setAttribute('aria-sort',ascending?'ascending':'descending');byId('roster-sort').textContent=`Student ${ascending?'↑':'↓'}`;
  }
  ['roster-search','roster-filter'].forEach(id=>on(byId(id),id==='roster-search'?'input':'change',()=>{page=0;renderRoster();}));
  on(byId('roster-clear'),'click',()=>{byId('roster-search').value='';page=0;renderRoster();byId('roster-search').focus();});on(byId('roster-sort'),'click',()=>{ascending=!ascending;renderRoster();});on(byId('roster-prev'),'click',()=>{page--;renderRoster();});on(byId('roster-next'),'click',()=>{page++;renderRoster();});
  on(byId('export-fixture'),'click',()=>{
    const rows=[['fixture_date','definition','student','status','answered','assigned','first_correct','first_attempted'],...filtered().map(row=>['2026-11-06','fixture-v1',row[0],statuses[row[1]],row[2],10,row[3]??'',row[2]])];
    const csv=rows.map(row=>row.map(value=>'"'+String(value).replaceAll('"','""')+'"').join(',')).join('\r\n');const url=URL.createObjectURL(new Blob([csv],{type:'text/csv;charset=utf-8'}));const anchor=document.createElement('a');anchor.href=url;anchor.download='geta5-anonymous-fixture-2026-11-06.csv';anchor.click();later(()=>URL.revokeObjectURL(url),1000);
  });
  on(byId('builder-form'),'input',()=>{byId('builder-preview').hidden=true;byId('builder-status').textContent='';byId('builder-form').querySelectorAll('[aria-invalid]').forEach(el=>el.removeAttribute('aria-invalid'));});
  on(byId('builder-form'),'submit',event=>{
    event.preventDefault();const fields=['builder-name','builder-count','builder-date','builder-time'].map(byId);const [name,count,date,time]=fields;
    const valid=[!!name.value.trim(),count.validity.valid&&Number(count.value)>=1&&Number(count.value)<=24,!!date.value&&date.validity.valid,!!time.value&&time.validity.valid];fields.forEach((el,i)=>el.setAttribute('aria-invalid',String(!valid[i])));byId('builder-preview').hidden=true;
    if(valid.includes(false)){byId('builder-status').textContent='Add a title, a whole-number count from 1 to 24, and a valid due date and time.';fields[valid.indexOf(false)].focus();return;}
    byId('builder-status').textContent='';byId('builder-summary').textContent=`${name.value.trim()}: ${count.value} MCQs on Topic 1.1. Due ${date.value} at ${time.value}, ${byId('builder-zone').value}. Local preview only.`;byId('builder-preview').hidden=false;
  });
  const recovery={empty:['Add your first course','Choose your AP courses to make this space yours.','Open onboarding reference'],offline:['You are offline','Your response stays in this open page. Reconnect before sending it.','Preview retry'],expired:['Sign in again','Your session has expired. Keep your draft while reconnecting.','Account preview'],restricted:['This assignment is not available','Check that you are in the correct class or ask your teacher for access.','Preview access help'],conflict:['Choose which draft to keep','A saved version and a local version differ. Compare both before replacing either.','Preview comparison'],notfound:['We could not find this page','Return to your courses or check the original link.','Open onboarding reference'],failure:['Could not load this material','Try again. Your selected scope and responses should be retained.','Preview retry']};
  function renderRecovery(){const key=byId('recovery-state').value,[title,copy,action]=recovery[key];byId('recovery-heading').textContent=title;byId('recovery-copy').textContent=copy;byId('recovery-action').textContent=action;byId('recovery-view').dataset.kind=['failure','restricted'].includes(key)?'error':'context';byId('recovery-result').textContent='';}
  on(byId('recovery-state'),'change',renderRecovery);
  on(byId('recovery-action'),'click',event=>{const state=byId('recovery-state').value;if(state==='expired')open(byId('account-dialog'),event.currentTarget);else if(['empty','notfound'].includes(state))location.href='../class-picker/';else byId('recovery-result').textContent=state==='conflict'?'Comparison preview only. Neither draft has been replaced.':'Recovery fixture reached. No access or network change was attempted.';});
  function showToast(text){clearTimeout(toastTimer);timers.delete(toastTimer);byId('quiet-toast').textContent=text;byId('quiet-toast').hidden=false;toastTimer=later(()=>byId('quiet-toast').hidden=true,3000);}
  on(byId('toast-demo'),'click',()=>showToast('Supplementary fixture notice'));
  on(byId('discard-confirm'),'click',()=>{close(byId('discard-dialog'));showToast('Confirmation preview. No draft was changed.');});
  on(byId('report-form'),'submit',event=>{event.preventDefault();const input=byId('report-note'),valid=!!input.value.trim();input.setAttribute('aria-invalid',String(!valid));byId('report-status').textContent=valid?'Report preview is complete. Nothing was sent.':'Add a short description so the issue can be reviewed.';if(!valid)input.focus();});
  on(byId('report-note'),'input',()=>{byId('report-note').removeAttribute('aria-invalid');byId('report-status').textContent='';});
  renderRoster();renderTask();updateScope();renderRecovery();
  on(window,'pagehide',event=>{cancelJoin();save.reset();timers.forEach(clearTimeout);timers.clear();byId('quiet-toast').hidden=true;if(!event.persisted){save.destroy();events.abort();}});
})();
