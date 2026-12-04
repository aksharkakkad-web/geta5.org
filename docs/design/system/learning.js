/* GetA5 learning workbench. Deliberately local layout fixtures, no content API,
   durable storage, scoring service, execution, microphone or network calls. */
(() => {
  'use strict';
  if (window.GetA5Learning) return;
  const $ = id => document.getElementById(id);
  if (!$('frq-family')) return;
  const controller = new AbortController();
  const timers = new Set();
  let destroyed = false;
  const on = (target, type, callback, options = {}) => target.addEventListener(type, callback, { ...options, signal: controller.signal });
  const later = (callback, delay) => { const id = setTimeout(() => { timers.delete(id); if (!destroyed) callback(); }, delay); timers.add(id); return id; };
  const cancel = id => { clearTimeout(id); timers.delete(id); };
  const escape = text => String(text).replace(/[&<>"']/g, char => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[char]));
  const announce = (id, text, error = false) => { const node = $(id); node.textContent = text; node.classList.toggle('g5-status--error', error); };
  const normalize = value => value.trim().toLowerCase().replace(/\s+/g, ' ');
  const words = value => value.trim() ? value.trim().split(/\s+/).length : 0;
  const clone = value => JSON.parse(JSON.stringify(value));

  // Native dialogs retain Escape behavior and return to the exact opening control.
  const dialogTriggers = new Map();
  function closeDialog(dialog) { if (dialog.open) dialog.close(); }
  function openDialog(id, trigger) {
    const dialog = $(id);
    if (!dialog || dialog.open) return;
    prepareDialog(id);
    dialogTriggers.set(dialog, trigger);
    dialog.showModal();
    const initial = dialog.querySelector('[autofocus]');
    if (initial) initial.focus();
  }
  document.querySelectorAll('[data-open]').forEach(button => on(button, 'click', () => openDialog(button.dataset.open, button)));
  document.querySelectorAll('dialog').forEach(dialog => {
    on(dialog, 'close', () => { const trigger = dialogTriggers.get(dialog); if (trigger?.isConnected && !destroyed) trigger.focus(); dialogTriggers.delete(dialog); });
    dialog.querySelectorAll('[data-close]').forEach(button => on(button, 'click', () => closeDialog(dialog)));
  });

  // Guide is a reading composition. Video states never pretend to play media.
  on($('guide-state'), 'change', () => {
    const state = $('guide-state').value;
    $('guide-content').hidden = state === 'empty' || state === 'unavailable';
    $('guide-long').hidden = state !== 'long';
    announce('guide-state-message', { ready:'', long:'Long-content layout fixture. Full wording is retained.', empty:'No topics selected. Choose a supported topic before loading a guide.', unavailable:'Guide unavailable in this fixture state. Your other practice components remain usable.' }[state]);
  });
  on($('term-toggle'), 'click', () => {
    const expanded = $('term-toggle').getAttribute('aria-expanded') !== 'true';
    $('term-toggle').setAttribute('aria-expanded', String(expanded)); $('term-definition').hidden = !expanded;
  });
  let videoRetry = 0;
  function renderVideo() {
    const state = $('video-state').value;
    $('guide-video').dataset.state = state;
    $('video-retry').hidden = !['blocked','unavailable'].includes(state);
    $('video-retry').disabled = false;
    announce('video-status', { ready:'Ready layout. No media is connected to this specimen.', loading:'Loading-state specimen. No network request is running.', blocked:'Playback blocked specimen. Continue reading or retry this local layout.', unavailable:'Video unavailable specimen. The written guide remains usable.' }[state]);
  }
  on($('video-state'), 'change', () => { cancel(videoRetry); renderVideo(); });
  on($('video-retry'), 'click', () => {
    $('video-state').value = 'loading'; renderVideo();
    videoRetry = later(() => { $('video-state').value = 'ready'; renderVideo(); announce('video-status', 'Retry layout completed locally. No playable video or provider request is connected.'); }, 650);
  });

  // Choice identity is canonical, never inferred from the display index.
  const mcqItems = [
    { id:'single-a', title:'Single-selection prompt placement', multi:false, key:['a'] },
    { id:'multi-ac', title:'Multiple-selection prompt placement', multi:true, key:['a','c'] },
    { id:'single-b', title:'Shared-stimulus prompt placement', multi:false, key:['b'] }
  ];
  let mcqResponses = mcqItems.map(() => ({ selected:[], checked:false, skipped:false, flagged:false, result:null }));
  let mcqIndex = 0;
  function activeItems() { return ['empty','unavailable'].includes($('mcq-bank').value) ? [] : mcqItems.slice(0, $('mcq-bank').value === 'short' ? 1 : 3); }
  function assessChoice(selected, key) {
    const chosen = new Set(selected), expected = new Set(key);
    if (chosen.size === expected.size && [...chosen].every(id => expected.has(id))) return 'correct';
    return [...chosen].some(id => expected.has(id)) ? 'partial' : 'incorrect';
  }
  function sessionCounts(responses) {
    return responses.reduce((counts, response) => {
      if (response.checked) { counts.submitted++; counts[response.result]++; }
      else if (response.skipped) counts.skipped++;
      else counts.unanswered++;
      if (response.flagged) counts.flagged++;
      return counts;
    }, { submitted:0, skipped:0, unanswered:0, correct:0, incorrect:0, partial:0, flagged:0 });
  }
  function mcqCounts() { return sessionCounts(mcqResponses.slice(0, activeItems().length)); }
  function renderMCQ() {
    const items = activeItems(), bank = $('mcq-bank').value;
    $('mcq-workspace').hidden = !items.length;
    announce('mcq-bank-message', { ready:'Fixture keys: item 1 → A, item 2 → A + C, item 3 → B. These label pairings are not academic questions.', short:'Short bank: one fixture item available. No repeated item is counted as a new question.', empty:'No reviewed items match this selection. Adjust the selection rather than manufacturing questions.', unavailable:'Question bank unavailable. Retry by choosing the ready layout; no request runs here.' }[bank]);
    if (!items.length) return;
    mcqIndex = Math.min(mcqIndex, items.length - 1);
    const item = items[mcqIndex], response = mcqResponses[mcqIndex], counts = mcqCounts();
    $('mcq-position').textContent = `Item ${mcqIndex + 1} of ${items.length} · ${response.checked ? 'Submitted specimen' : response.skipped ? 'Skipped' : 'Unsubmitted'}`;
    $('mcq-prompt').textContent = item.title;
    $('mcq-instructions').textContent = item.multi ? 'Select all matching fixture labels. This specimen expects A and C.' : `Select one fixture label. This specimen expects ${item.key[0].toUpperCase()}.`;
    $('mcq-progress').max = items.length; $('mcq-progress').value = counts.submitted + counts.skipped;
    $('mcq-progress-label').textContent = `${counts.submitted + counts.skipped} of ${items.length} resolved · ${counts.submitted} submitted, ${counts.skipped} skipped`;
    $('mcq-nav').innerHTML = items.map((_, i) => `<button type="button" class="g5-button" data-mcq-index="${i}" ${i === mcqIndex ? 'aria-current="step"' : ''} aria-label="Item ${i + 1}, ${mcqResponses[i].checked ? 'submitted' : mcqResponses[i].skipped ? 'skipped' : 'unanswered'}${mcqResponses[i].flagged ? ', flagged' : ''}">${i + 1}${mcqResponses[i].flagged ? ' ⚑' : ''}</button>`).join('');
    $('mcq-choices').innerHTML = ['a','b','c','d'].map(id => {
      const chosen = response.selected.includes(id), expected = item.key.includes(id);
      const description = response.checked ? `${chosen ? 'Your selection · ' : ''}${expected ? 'In fixture key' : 'Not in fixture key'}` : '';
      return `<label class="g5-choice"><input type="${item.multi ? 'checkbox' : 'radio'}" name="mcq-answer" value="${id}" ${chosen ? 'checked' : ''}><span class="g5-learning-choice-copy"><span>Choice ${id.toUpperCase()} · response label placement</span>${description ? `<span class="g5-learning-choice-result">${description}</span>` : ''}</span></label>`;
    }).join('');
    $('mcq-flag').setAttribute('aria-pressed', String(response.flagged)); $('mcq-flag').textContent = response.flagged ? 'Unflag item' : 'Flag item';
    $('mcq-skip').disabled = response.checked;
    $('mcq-explanations').hidden = !response.checked;
    $('mcq-explanation-list').innerHTML = ['a','b','c','d'].map(id => `<li><strong>Choice ${id.toUpperCase()}:</strong> ${item.key.includes(id) ? 'Matching fixture label.' : 'Nonmatching fixture label.'} Reviewed reasoning and related-guide placement.</li>`).join('');
    $('mcq-feedback').classList.remove('g5-status--error');
    $('mcq-feedback').dataset.result = response.result || '';
    $('mcq-feedback').textContent = response.checked ? { correct:'Correct fixture pairing.', incorrect:'Not quite. Review the fixture key and per-choice explanations.', partial:'Partially correct. At least one expected fixture label is present, but the full set does not match.' }[response.result] : response.skipped ? 'Skipped. You can return and check an answer.' : '';
  }
  on($('mcq-bank'), 'change', renderMCQ);
  on($('mcq-nav'), 'click', event => { const button = event.target.closest('[data-mcq-index]'); if (button) { mcqIndex = Number(button.dataset.mcqIndex); renderMCQ(); $('mcq-nav').querySelector(`[data-mcq-index="${mcqIndex}"]`)?.focus(); } });
  on($('mcq-choices'), 'change', () => {
    const response = mcqResponses[mcqIndex];
    response.selected = [...$('mcq-choices').querySelectorAll('input:checked')].map(input => input.value);
    response.checked = false; response.skipped = false; response.result = null;
    $('mcq-feedback').textContent = 'Selection changed. Check to include it in submitted counts.';
    $('mcq-feedback').classList.remove('g5-status--error');
    $('mcq-feedback').dataset.result = ''; $('mcq-explanations').hidden = true;
    // Preserve the focused native input rather than replacing choices on selection.
    $('mcq-choices').querySelectorAll('.g5-learning-choice-result').forEach(node => node.remove());
    $('mcq-skip').disabled = false; updateMCQCountsOnly();
  });
  function updateMCQCountsOnly() {
    const counts = mcqCounts(), total = activeItems().length;
    $('mcq-progress').value = counts.submitted + counts.skipped;
    $('mcq-progress-label').textContent = `${counts.submitted + counts.skipped} of ${total} resolved · ${counts.submitted} submitted, ${counts.skipped} skipped`;
    $('mcq-position').textContent = `Item ${mcqIndex + 1} of ${total} · Unsubmitted`;
    const current = $('mcq-nav').querySelector('[aria-current]');
    if (current) current.setAttribute('aria-label', `Item ${mcqIndex + 1}, unanswered${mcqResponses[mcqIndex].flagged ? ', flagged' : ''}`);
  }
  on($('mcq-form'), 'submit', event => {
    event.preventDefault(); const response = mcqResponses[mcqIndex];
    if (!response.selected.length) { announce('mcq-feedback', 'Choose at least one fixture label before checking.', true); $('mcq-choices').querySelector('input').focus(); return; }
    response.result = assessChoice(response.selected, activeItems()[mcqIndex].key); response.checked = true; response.skipped = false; renderMCQ();
  });
  on($('mcq-flag'), 'click', () => { mcqResponses[mcqIndex].flagged = !mcqResponses[mcqIndex].flagged; renderMCQ(); });
  on($('mcq-skip'), 'click', () => { const response = mcqResponses[mcqIndex]; if (!response.checked) response.skipped = true; mcqIndex = (mcqIndex + 1) % activeItems().length; renderMCQ(); });
  on($('mcq-next'), 'click', () => { mcqIndex = (mcqIndex + 1) % activeItems().length; renderMCQ(); });
  on($('mcq-reset'), 'click', () => { mcqResponses = mcqItems.map(() => ({ selected:[], checked:false, skipped:false, flagged:false, result:null })); mcqIndex = 0; closeDialog($('mcq-result-dialog')); renderMCQ(); });

  const vocabTerms = ['Alpha','Beta','Gamma'].map(name => ({ id:name.toLowerCase(), term:`Term ${name}`, definition:`Definition placement for Term ${name}. This is a layout fixture.` }));
  const vocabResponses = Object.fromEntries(vocabTerms.map(term => [term.id, { answer:'', attempts:0, revealed:false, selfcheck:null }]));
  let vocabSelected = 'alpha';
  function availableVocab() { return $('vocab-bank').value === 'empty' ? [] : vocabTerms.slice(0, $('vocab-bank').value === 'short' ? 1 : 3); }
  function renderVocabList() {
    const bank = availableVocab(), query = normalize($('vocab-search').value), filtered = bank.filter(term => normalize(term.term).includes(query));
    if (!bank.some(term => term.id === vocabSelected)) vocabSelected = bank[0]?.id || 'alpha';
    $('vocab-list').innerHTML = filtered.map(term => `<button class="g5-button g5-button--block" data-vocab-id="${term.id}" aria-pressed="${term.id === vocabSelected}">${term.term}</button>`).join('');
    announce('vocab-search-status', !bank.length ? 'No reviewed terms in this selection.' : !filtered.length ? 'No terms match. Clear the search or change the selection.' : `${filtered.length} ${filtered.length === 1 ? 'term' : 'terms'} shown${$('vocab-bank').value === 'short' ? ' · short bank' : ''}.`);
    $('vocab-recall').hidden = !bank.length; $('vocab-choice-form').hidden = !bank.length; $('vocab-match-form').hidden = !bank.length;
  }
  function renderVocabRecall() {
    const term = vocabTerms.find(term => term.id === vocabSelected), response = vocabResponses[vocabSelected];
    $('vocab-definition').textContent = term.definition; $('vocab-answer').value = response.answer;
    $('vocab-attempt').textContent = response.attempts ? `Repeat response · ${response.attempts} earlier comparison${response.attempts === 1 ? '' : 's'}` : 'Initial response';
    $('vocab-selfcheck').hidden = !response.revealed; $('vocab-revealed').textContent = `Fixture term: ${term.term}`;
    announce('vocab-feedback', response.selfcheck === 'remembered' ? 'Self-check recorded locally: remembered. This is not a mastery score.' : response.selfcheck === 'again' ? 'Self-check recorded locally: review again.' : '');
  }
  function revealVocab() { vocabResponses[vocabSelected].revealed = true; $('vocab-selfcheck').hidden = false; $('vocab-revealed').textContent = `Fixture term: ${vocabTerms.find(term => term.id === vocabSelected).term}`; }
  on($('vocab-search'), 'input', renderVocabList);
  on($('vocab-bank'), 'change', () => { renderVocabList(); renderVocabRecall(); });
  on($('vocab-list'), 'click', event => { const button = event.target.closest('[data-vocab-id]'); if (button) { vocabSelected = button.dataset.vocabId; renderVocabList(); renderVocabRecall(); $('vocab-answer').focus(); } });
  on($('vocab-answer'), 'input', () => { vocabResponses[vocabSelected].answer = $('vocab-answer').value; });
  on($('vocab-form'), 'submit', event => {
    event.preventDefault(); const response = vocabResponses[vocabSelected], term = vocabTerms.find(term => term.id === vocabSelected);
    if (!normalize(response.answer)) { announce('vocab-feedback', 'Type a response or reveal the term to self-check.', true); $('vocab-answer').focus(); return; }
    const repeat = response.attempts++ > 0; revealVocab();
    announce('vocab-feedback', `${repeat ? 'Repeat' : 'Initial'} comparison: ${normalize(response.answer) === normalize(term.term) ? 'the fixture text matches.' : 'the fixture text differs. Compare meaning and reviewed variants before self-checking.'}`);
    $('vocab-attempt').textContent = repeat ? 'Repeat response' : 'Initial response';
  });
  on($('vocab-reveal'), 'click', revealVocab);
  document.querySelectorAll('[data-recall]').forEach(button => on(button, 'click', () => { vocabResponses[vocabSelected].selfcheck = button.dataset.recall; renderVocabRecall(); }));
  on($('vocab-choice-form'), 'submit', event => { event.preventDefault(); const answer = $('vocab-choice-form').querySelector('input:checked'); announce('vocab-choice-status', !answer ? 'Choose a term first.' : answer.value === 'alpha' ? 'Matching fixture label. Reviewed explanation placement.' : 'Not the paired fixture label. Definition Alpha is paired with Term Alpha.', !answer); });
  on($('vocab-match-form'), 'submit', event => {
    event.preventDefault(); const selects = [...$('vocab-match-form').querySelectorAll('select')];
    const answered = selects.filter(select => select.value).length, matched = selects.filter(select => select.value === select.name).length;
    announce('vocab-match-status', answered !== selects.length ? 'Choose a definition for both terms. Draft matches are retained.' : `${matched} of ${selects.length} fixture pairs match. ${matched === selects.length ? 'All pairs matched.' : 'Revise the unmatched pairs and retry.'}`, answered !== selects.length);
  });

  // A small explicit family model, not a generic assessment schema.
  const families = {
    saq:{ title:'Short-answer response', parts:['a','b','c'], sources:1 },
    essay:{ title:'Continuous essay', parts:['essay'], sources:1 },
    dbq:{ title:'Document-based essay', parts:['essay'], sources:3 },
    ebq:{ title:'Evidence-based response', parts:['a','b','c'], sources:3 },
    aaq:{ title:'Article-analysis response', parts:['a','b','c','d'], sources:2 },
    quant:{ title:'Multipart quantitative reasoning', parts:['a','b','c'], sources:2 }
  };
  const freshDraft = () => ({ values:{}, source:0, scroll:{}, rubric:[], revision:0, kept:null, state:'unsent', message:'Unsent · no response has left this page.', timer:0 });
  const drafts = Object.fromEntries(Object.keys(families).map(id => [id, freshDraft()]));
  const familyId = () => $('frq-family').value;
  const draft = () => drafts[familyId()];
  function sourceMarkup(family, index, long = false) {
    const title = `${family === 'aaq' ? index === 0 ? 'Article' : 'Data table' : 'Source'} ${index + 1}`;
    const paragraph = '<p>Excerpt placeholder. Original document wording, context and source attribution belong here. This text demonstrates paragraph rhythm only and is not academic material.</p>';
    return `<h4>${title} · layout fixture</h4><p class="g5-caption g5-muted">Creator / date / source-credit placement</p>${paragraph}${family === 'aaq' && index === 1 ? '<div class="g5-learning-table-scroll" tabindex="0" role="region" aria-label="Data fixture table"><table class="g5-learning-table"><caption>Data caption placement</caption><thead><tr><th scope="col">Variable slot</th><th scope="col">Observation slot</th></tr></thead><tbody><tr><th scope="row">Row A</th><td>Data placement</td></tr><tr><th scope="row">Row B</th><td>Data placement</td></tr></tbody></table></div>' : '<p>Figure, footnote and citation placement. Full source context remains accessible.</p>'}${long ? paragraph.repeat(9) : ''}`;
  }
  function renderSource() {
    const current = draft(), state = $('frq-content-state').value;
    $('frq-source-content').innerHTML = state === 'unavailable' ? '<p>Source unavailable specimen. Keep writing in the response pane. Return the content state to Ready to retry the local layout.</p>' : state === 'invalid' ? '<p>Source metadata is incomplete in this specimen. Verify the source/version before using the task. Draft text is retained.</p>' : sourceMarkup(familyId(), current.source, state === 'long');
    $('frq-source-content').scrollTop = current.scroll[current.source] || 0;
    $('frq-source-credit').textContent = `Source ${current.source + 1} title placement`;
    $('frq-document-zoom').disabled = ['unavailable','invalid'].includes(state);
  }
  function renderFRQ() {
    const id = familyId(), family = families[id], current = draft();
    $('frq-family-title').textContent = family.title;
    $('frq-source-select').innerHTML = Array.from({ length:family.sources }, (_, i) => `<option value="${i}">${id === 'aaq' ? i === 0 ? 'Article' : 'Data' : `Source ${i + 1}`}</option>`).join('');
    $('frq-source-select').value = String(current.source);
    $('frq-parts').innerHTML = family.parts.map(part => `<label class="g5-field"><span class="g5-label">${part === 'essay' ? 'Full essay response' : `Part ${part}`} · prompt placement</span><span class="g5-help">${part === 'essay' ? 'Continuous task wording and complete essay placement. No artificial part splitting.' : `Part ${part} task verb, stimulus reference and response instructions placement.`}</span><textarea class="g5-input" rows="${part === 'essay' ? '13' : '6'}" data-frq-part="${part}" placeholder="Write a layout-test response">${escape(current.values[part] || '')}</textarea></label>`).join('');
    $('frq-math').hidden = id !== 'quant'; $('frq-math-input').value = current.values.math || ''; $('frq-units').value = current.values.units || '';
    updateMath(); renderSource(); renderFRQStatus(); updateWordCount();
    $('frq-rubric-checks').querySelectorAll('input').forEach(input => { input.checked = current.rubric.includes(input.value); });
    applyFRQContentState();
  }
  function renderFRQStatus() {
    const current = draft(); announce('frq-save-status', current.message, current.state === 'failed'); $('frq-save-status').dataset.state = current.state;
    $('frq-save').disabled = current.state === 'pending' || $('frq-content-state').value === 'empty';
    $('frq-save').textContent = current.state === 'pending' ? 'Keeping local copy…' : 'Keep draft in memory';
    $('frq-save').setAttribute('aria-busy', String(current.state === 'pending'));
  }
  function updateWordCount() { $('frq-word-count').textContent = `${words(families[familyId()].parts.map(part => draft().values[part] || '').join(' '))} words`; }
  function updateMath() { $('frq-math-preview').textContent = $('frq-math-input').value || '[Formatted mathematical response placement]'; }
  function markEdited(key, value) {
    const current = draft();
    if (key === 'rubric') current.rubric = value; else current.values[key] = value;
    current.revision++;
    if (current.state !== 'pending') { current.state = 'unsent'; current.message = 'Changed · unsent. Text exists only in this page’s memory.'; }
    renderFRQStatus(); updateWordCount();
  }
  function applyFRQContentState() {
    const state = $('frq-content-state').value;
    $('frq-workspace').hidden = state === 'empty'; $('frq-rubric').hidden = state === 'empty';
    $('frq-review').disabled = ['empty','invalid'].includes(state);
    $('frq-save').disabled = state === 'empty' || draft().state === 'pending';
    announce('frq-content-message', { ready:'', long:'Long source fixture. The document scrolls locally; drafts remain in place.', unavailable:'Source unavailable. Your response stays intact. Choose Ready to retry the layout.', invalid:'Invalid source metadata specimen. Review is unavailable until metadata is corrected. Your draft is retained.', empty:'No eligible FRQ in this selection. Change the selection. Any existing family draft remains in memory.' }[state], state === 'invalid');
  }
  on($('frq-family'), 'change', renderFRQ);
  on($('frq-parts'), 'input', event => { if (event.target.dataset.frqPart) markEdited(event.target.dataset.frqPart, event.target.value); });
  on($('frq-math-input'), 'input', () => { markEdited('math', $('frq-math-input').value); updateMath(); });
  on($('frq-units'), 'input', () => markEdited('units', $('frq-units').value));
  on($('frq-source-select'), 'change', () => { draft().source = Number($('frq-source-select').value); renderSource(); });
  on($('frq-source-content'), 'scroll', () => { draft().scroll[draft().source] = $('frq-source-content').scrollTop; }, { passive:true });
  on($('frq-content-state'), 'change', () => { renderSource(); applyFRQContentState(); });
  on($('frq-pane'), 'change', () => { $('frq-workspace').dataset.pane = $('frq-pane').value; });
  on($('frq-rubric-checks'), 'change', () => markEdited('rubric', [...$('frq-rubric-checks').querySelectorAll('input:checked')].map(input => input.value)));
  on($('frq-save'), 'click', () => {
    const id = familyId(), current = draft(); if (current.state === 'pending') return;
    const snapshot = { values:clone(current.values), rubric:[...current.rubric] }, revision = current.revision, fail = $('frq-save-outcome').value === 'failed';
    current.state = 'pending'; current.message = 'Pending local-copy specimen. Nothing is being sent.'; renderFRQStatus();
    current.timer = later(() => {
      current.timer = 0;
      if (fail) { current.state = 'failed'; current.message = 'Local-copy failure specimen. Your text is intact. Choose Success specimen and retry.'; }
      else { current.kept = snapshot; current.state = current.revision === revision ? 'saved' : 'unsent'; current.message = current.revision === revision ? 'Saved specimen · copy kept in this page’s memory only.' : 'Earlier copy kept in memory. Newer edits are unsent and remain in the editor.'; }
      if (familyId() === id) renderFRQStatus();
    }, 650);
  });
  on($('frq-resume'), 'click', () => {
    const current = draft();
    if (!current.kept) { announce('frq-save-status', 'No kept copy exists for this family. Keep a copy first. Current text is unchanged.', true); return; }
    cancel(current.timer); current.timer = 0; current.values = clone(current.kept.values); current.rubric = [...current.kept.rubric]; current.revision++;
    current.state = 'resumed'; current.message = 'Resumed specimen · restored this family’s kept in-memory copy. Nothing was loaded from an account.'; renderFRQ();
  });
  on($('frq-submit-confirm'), 'change', () => { $('frq-submit').disabled = !$('frq-submit-confirm').checked; });
  on($('frq-submit'), 'click', () => {
    if (!$('frq-submit-confirm').checked) return;
    const current = draft(); cancel(current.timer); current.timer = 0; current.state = 'submitted'; current.message = 'Submitted specimen · local display state only. Nothing sent, no score assigned. Draft retained.'; closeDialog($('frq-submit-dialog')); renderFRQStatus();
  });
  on($('frq-reset'), 'click', () => { cancel(draft().timer); drafts[familyId()] = freshDraft(); closeDialog($('frq-reset-dialog')); renderFRQ(); });

  // Pointer strokes use normalized coordinates; redraw only after input/resize.
  const canvas = $('learning-sketch'), context = canvas.getContext('2d');
  const strokes = []; let drawing = null, sketchObserver;
  function drawSketch() {
    if (!context) return;
    const rect = canvas.getBoundingClientRect(); if (!rect.width) return;
    const ratio = Math.min(window.devicePixelRatio || 1, 2), width = rect.width, height = width * 15 / 28;
    canvas.width = Math.round(width * ratio); canvas.height = Math.round(height * ratio); context.setTransform(ratio,0,0,ratio,0,0);
    const css = getComputedStyle(canvas);
    context.strokeStyle = css.getPropertyValue('--g5-color-line'); context.lineWidth = 1;
    for (let x = width / 10; x < width; x += width / 10) { context.beginPath(); context.moveTo(x,0); context.lineTo(x,height); context.stroke(); }
    for (let y = height / 6; y < height; y += height / 6) { context.beginPath(); context.moveTo(0,y); context.lineTo(width,y); context.stroke(); }
    context.strokeStyle = css.getPropertyValue('--g5-color-ink'); context.lineWidth = 2.5; context.lineJoin = 'round'; context.lineCap = 'round';
    strokes.forEach(stroke => { context.beginPath(); stroke.forEach((point, i) => { if (i) context.lineTo(point[0]*width,point[1]*height); else context.moveTo(point[0]*width,point[1]*height); }); context.stroke(); });
  }
  function point(event) { const rect = canvas.getBoundingClientRect(); return [Math.max(0,Math.min(1,(event.clientX-rect.left)/rect.width)),Math.max(0,Math.min(1,(event.clientY-rect.top)/rect.height))]; }
  function endStroke() { drawing = null; announce('sketch-status', `${strokes.length} ${strokes.length === 1 ? 'stroke' : 'strokes'} retained in memory.`); }
  on(canvas, 'pointerdown', event => { if (!context || (event.pointerType === 'mouse' && event.button !== 0)) return; drawing = [point(event)]; strokes.push(drawing); canvas.setPointerCapture(event.pointerId); drawSketch(); });
  on(canvas, 'pointermove', event => { if (drawing) { drawing.push(point(event)); drawSketch(); } });
  ['pointerup','pointercancel','lostpointercapture'].forEach(type => on(canvas, type, endStroke));
  on($('sketch-clear'), 'click', () => { strokes.length = 0; drawing = null; drawSketch(); announce('sketch-status', 'Strokes cleared. Your text description is retained.'); });
  on($('sketch-sample'), 'click', () => { strokes.push([[.12,.75],[.3,.6],[.48,.65],[.65,.35],[.87,.2]]); drawSketch(); endStroke(); });
  if (typeof ResizeObserver !== 'undefined') { sketchObserver = new ResizeObserver(drawSketch); sketchObserver.observe(canvas); } else on(window, 'resize', drawSketch);
  if (!context) { canvas.hidden = true; $('sketch-sample').disabled = true; announce('sketch-status', 'Drawing is unavailable in this browser. Use the text description.'); }

  // Finite timer preview. It does not enforce or define real exam rules.
  const examQuestions = Array.from({ length:4 }, () => ({ state:'unanswered', flagged:false }));
  let examIndex = 0, remaining = 0, examRunning = false, examDeadline = 0, examTimer = 0, resumeAfterHidden = false, examEnded = false;
  function examCounts() {
    return examQuestions.reduce((counts, question) => { counts[question.state]++; if (question.flagged) counts.flagged++; return counts; }, { unanswered:0, draft:0, submitted:0, flagged:0 });
  }
  function renderExam() {
    $('exam-nav').innerHTML = examQuestions.map((question, i) => `<button class="g5-button" data-exam-index="${i}" ${i === examIndex ? 'aria-current="step"' : ''} aria-label="Question ${i+1}, ${question.state}${question.flagged ? ', flagged' : ''}">${i+1}${question.flagged ? ' ⚑' : ''}<span class="g5-caption">${question.state === 'unanswered' ? 'Unanswered' : question.state === 'draft' ? 'Draft' : 'Submitted'}</span></button>`).join('');
    $('exam-question-title').textContent = `Question slot ${examIndex + 1}`;
    $('exam-response-state').value = examQuestions[examIndex].state;
    $('exam-flag').setAttribute('aria-pressed', String(examQuestions[examIndex].flagged)); $('exam-flag').textContent = examQuestions[examIndex].flagged ? 'Unflag question' : 'Flag question';
    const counts = examCounts(); $('exam-counts').textContent = `Completion: ${counts.submitted} of ${examQuestions.length} submitted specimens · ${counts.draft} draft · ${counts.unanswered} unanswered. Accuracy: not measured.`;
  }
  function renderClock() { $('exam-clock').textContent = remaining > 0 ? `${Math.floor(Math.ceil(remaining/1000)/60)}:${String(Math.ceil(remaining/1000)%60).padStart(2,'0')}` : $('exam-duration').value === '0' ? 'Untimed' : '0:00'; }
  function pauseExam() {
    if (examRunning) remaining = Math.max(0, examDeadline - performance.now());
    examRunning = false; cancel(examTimer); examTimer = 0; $('exam-pause').disabled = true; renderClock();
  }
  function tickExam() {
    if (!examRunning || destroyed) return;
    remaining = Math.max(0, examDeadline - performance.now()); renderClock();
    if (remaining <= 0) { pauseExam(); announce('exam-timer-status', 'Timer preview ended. Responses are retained. No submission occurred.'); return; }
    examTimer = later(tickExam, Math.min(1000, remaining));
  }
  function startExam() {
    if (!remaining) return;
    examDeadline = performance.now() + remaining; examRunning = true; $('exam-pause').disabled = false; tickExam();
  }
  on($('exam-start'), 'click', () => {
    pauseExam(); resumeAfterHidden = false; examEnded = false;
    remaining = Number($('exam-duration').value)*1000;
    announce('exam-result', '');
    announce('exam-timer-status', remaining ? 'Finite preview running. This preview pauses while the page is hidden; this is not an exam rule.' : 'Untimed preview selected. Actual assessment timing is set by a reviewed course form.');
    startExam(); renderClock();
  });
  on($('exam-pause'), 'click', () => { pauseExam(); announce('exam-timer-status', 'Timer preview paused. Use Start to begin a fresh timer. Responses are retained.'); });
  on($('exam-duration'), 'change', () => { pauseExam(); remaining = 0; resumeAfterHidden = false; renderClock(); announce('exam-timer-status', 'Timer setting changed. Use Start to begin the finite preview.'); });
  on($('exam-nav'), 'click', event => { const button = event.target.closest('[data-exam-index]'); if (button) { examIndex = Number(button.dataset.examIndex); renderExam(); $('exam-nav').querySelector(`[data-exam-index="${examIndex}"]`)?.focus(); } });
  on($('exam-response-state'), 'change', () => { examQuestions[examIndex].state = $('exam-response-state').value; renderExam(); if (examEnded) announce('exam-result', 'Preview state changed after ending. No result or accuracy is calculated.'); });
  on($('exam-flag'), 'click', () => { examQuestions[examIndex].flagged = !examQuestions[examIndex].flagged; renderExam(); });
  on($('exam-confirm-end'), 'click', () => { pauseExam(); resumeAfterHidden = false; examEnded = true; closeDialog($('exam-review-dialog')); announce('exam-result', 'Preview ended. Question states retained. Completion is shown above; accuracy was not measured.'); announce('exam-timer-status', 'Timer stopped when the preview ended.'); });

  function countsMarkup(entries) { return entries.map(([label, value]) => `<dt>${escape(label)}</dt><dd>${value}</dd>`).join(''); }
  function prepareDialog(id) {
    if (id === 'figure-dialog') {
      const svg = $('guide-figure').querySelector('svg').cloneNode(true);
      svg.querySelectorAll('[id]').forEach(node => node.removeAttribute('id'));
      svg.removeAttribute('aria-labelledby'); svg.setAttribute('aria-label','Enlarged diagram layout fixture: Label A connected to Label B.'); $('figure-zoom-content').replaceChildren(svg);
    }
    if (id === 'document-dialog') $('document-zoom-content').innerHTML = sourceMarkup(familyId(), draft().source, $('frq-content-state').value === 'long');
    if (id === 'mcq-result-dialog') {
      const counts = mcqCounts();
      $('mcq-result-counts').innerHTML = countsMarkup([['Submitted',counts.submitted],['Skipped',counts.skipped],['Unanswered / unchecked',counts.unanswered],['Flagged',counts.flagged]]);
      $('mcq-result-accuracy').textContent = counts.submitted ? `Fixture accuracy: ${counts.correct} fully matching of ${counts.submitted} submitted · ${counts.partial} partial · ${counts.incorrect} incorrect. Completion: ${counts.submitted + counts.skipped} of ${activeItems().length} resolved.` : 'No submitted answers, so accuracy is not calculated. Skipped and unchecked items do not enter the accuracy denominator.';
    }
    if (id === 'frq-submit-dialog') {
      const parts = families[familyId()].parts, count = parts.filter(part => normalize(draft().values[part] || '')).length;
      $('frq-submit-summary').textContent = `${count} of ${parts.length} response ${parts.length === 1 ? 'slot has' : 'slots have'} text. ${parts.length-count} empty. Text presence is not correctness or rubric coverage.`;
      $('frq-submit-confirm').checked = false; $('frq-submit').disabled = true;
    }
    if (id === 'exam-review-dialog') {
      const counts = examCounts(); $('exam-review-counts').innerHTML = countsMarkup([['Submitted specimens',counts.submitted],['Draft, not submitted',counts.draft],['Unanswered',counts.unanswered]]);
      $('exam-review-flags').textContent = `Flagged: ${examQuestions.map((question,i) => question.flagged ? i+1 : null).filter(Boolean).join(', ') || 'none'}. Return to the section to revisit any question.`;
    }
  }
  function suspend() { resumeAfterHidden = resumeAfterHidden || examRunning; pauseExam(); drawing = null; }
  function resume() { if (resumeAfterHidden && !document.hidden) { resumeAfterHidden = false; startExam(); } drawSketch(); }
  on(document, 'visibilitychange', () => { if (document.hidden) suspend(); else resume(); });
  on(window, 'pagehide', event => { if (event.persisted) suspend(); else destroy(); });
  on(window, 'pageshow', event => { if (event.persisted) resume(); });
  function destroy() {
    if (destroyed) return; destroyed = true;
    controller.abort(); timers.forEach(clearTimeout); timers.clear(); sketchObserver?.disconnect();
    document.querySelectorAll('dialog[open]').forEach(dialog => dialog.close()); dialogTriggers.clear(); drawing = null; examRunning = false;
  }
  window.GetA5Learning = Object.freeze({
    inspect:() => clone({ mcq:mcqCounts(), mcqResponses, family:familyId(), drafts, vocab:vocabResponses, sketchStrokes:strokes.length, exam:{ questions:examQuestions, counts:examCounts(), running:examRunning, remainingMs:remaining, ended:examEnded } }),
    destroy
  });
  renderVideo(); renderMCQ(); renderVocabList(); renderVocabRecall(); renderFRQ(); renderExam(); drawSketch();
})();
