// Host display + operator controls. The same script runs /remote (controls only).
(() => {
  const { esc, $, $$, SHAPES, COLORS, syncClock, now, store, beep, chime, setMuted, applyLook, logoHtml } = Hoot;
  const REMOTE = document.body.classList.contains('remote');
  const socket = io({ transports: ['websocket', 'polling'] });
  const view = $('#view');
  let S = null; // latest host state
  let lastKey = '';
  let join = null;
  let banks = [];
  let muted = store.get('hoot.muted') === '1';
  setMuted(muted);

  // ---------- auth ----------
  function auth(pin) {
    socket.emit('host:auth', { pin }, (res) => {
      if (res.error) { $('#gateErr').textContent = res.error; store.del('hoot.pin'); $('#gate').classList.remove('hide'); return; }
      store.set('hoot.pin', pin);
      $('#gate').classList.add('hide');
      document.body.classList.add('authed');
      banks = res.banks || [];
      fillBanks();
      fetch('/api/media', { headers: { 'x-admin-pin': pin } }).then((r) => r.json()).then((list) => { const dl = $('#mediaList'); if (dl && Array.isArray(list)) dl.innerHTML = list.map((m) => `<option value="${esc(m.name)}">`).join(''); }).catch(() => {});
    });
  }
  $('#gateForm').addEventListener('submit', (e) => { e.preventDefault(); auth($('#pin').value.trim()); });
  socket.on('connect', () => { const p = store.get('hoot.pin'); if (p) auth(p); });
  socket.on('host:state', (s) => { syncClock(s.serverNow); const lookChanged = JSON.stringify(s.look) !== JSON.stringify(S?.look); S = s; applyLook(s.look); if (lookChanged) lastKey = ''; render(); updateDock(); preload(s.preload); });
  // Fetch upcoming images in the background so they appear instantly.
  const preloaded = new Set();
  function preload(urls = []) { urls.forEach((u) => { if (!preloaded.has(u)) { preloaded.add(u); const i = new Image(); i.src = u; } }); }

  if (!REMOTE) fetch('/api/join-info').then((r) => r.json()).then((j) => { join = j; lastKey = ''; render(); });

  // ---------- actions ----------
  function act(msg, cb) {
    socket.emit('host:action', msg, (res) => {
      $('#dockErr').textContent = res?.error || '';
      cb && cb(res);
    });
  }
  $$('[data-act]').forEach((b) => b.addEventListener('click', () => {
    if (b.dataset.confirm && !confirm(b.dataset.confirm)) return;
    act({ type: b.dataset.act });
  }));
  $$('[data-show]').forEach((b) => b.addEventListener('click', () => act({ type: 'show', view: b.dataset.show })));
  $('#bankSel').addEventListener('change', (e) => {
    if (!e.target.value) return;
    if (S && S.phase !== 'lobby' && !confirm('Switch question bank? The current quiz restarts.')) { fillBanks(); return; }
    act({ type: 'loadBank', id: e.target.value });
  });
  $('#jumpSel').addEventListener('change', (e) => {
    if (e.target.value === '') return;
    act({ type: 'goto', index: Number(e.target.value) });
    e.target.value = '';
  });
  $('#importFile').addEventListener('change', async (e) => {
    const f = e.target.files[0];
    if (!f) return;
    const text = await f.text();
    const msg = { type: 'importBank' };
    if (/\.csv$/i.test(f.name)) { msg.csv = text; msg.title = f.name.replace(/\.csv$/i, ''); }
    else { try { msg.bank = JSON.parse(text); } catch { $('#dockErr').textContent = 'That file is not valid JSON'; return; } }
    act(msg, (res) => { if (res?.banks) { banks = res.banks; fillBanks(); } });
    e.target.value = '';
  });
  $('#lockBtn').addEventListener('click', () => act({ type: 'lock', locked: !S?.locked }));
  $('#soundBtn').addEventListener('click', () => { muted = !muted; setMuted(muted); store.set('hoot.muted', muted ? '1' : '0'); updateDock(); });
  $('#exportBtn').addEventListener('click', () => { location.href = '/api/results.csv?pin=' + encodeURIComponent(store.get('hoot.pin') || ''); });
  // Collapsible panes: both start closed; the choice is remembered on this computer.
  function pane(cls, open) {
    const on = document.body.classList.toggle(cls, open);
    store.set('hoot.' + cls, on ? '1' : '0');
  }
  if (!REMOTE) { if (store.get('hoot.dock-open') === '1') pane('dock-open', true); if (store.get('hoot.roster-open') === '1') pane('roster-open', true); }
  $('#miniMore')?.addEventListener('click', () => pane('dock-open'));
  $('#rosterToggle')?.addEventListener('click', () => pane('roster-open'));
  $('#miniNext')?.addEventListener('click', () => act({ type: 'next' }));
  $$('[data-close]').forEach((b) => b.addEventListener('click', () => pane(b.dataset.close, false)));
  $('#fsBtn').addEventListener('click', () => { document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen?.(); });
  $('#rosterList').addEventListener('click', (e) => {
    const li = e.target.closest('li[data-id]');
    if (li && confirm(`Remove ${li.dataset.name} from the game?`)) act({ type: 'kick', id: li.dataset.id });
  });
  view.addEventListener('click', (e) => {
    if (e.target.closest('.q-media')) { e.target.closest('.v').classList.toggle('zoom'); return; }
    const w = e.target.closest('.w[data-norm]');
    if (w && document.body.classList.contains('authed') && confirm(`Hide "${w.textContent}" from the word cloud?`)) act({ type: 'hideWord', norm: w.dataset.norm });
  });
  document.addEventListener('keydown', (e) => {
    if (!document.body.classList.contains('authed') || e.target.matches('input, select, textarea')) return;
    const k = e.key.toLowerCase();
    const map = { ' ': () => act({ type: 'next' }), arrowright: () => act({ type: 'next' }), enter: () => act({ type: 'next' }), r: () => act({ type: 'reveal' }),
      l: () => act({ type: 'show', view: 'leaderboard' }), f: () => act({ type: 'show', view: 'facts' }), w: () => act({ type: 'show', view: 'wordcloud' }),
      p: () => act({ type: 'show', view: 'podium' }), z: () => $('.v.has-img', view)?.classList.toggle('zoom'), j: () => act({ type: 'show', view: 'lobby' }), h: () => document.body.classList.toggle('hide-ui'), c: () => pane('dock-open'), v: () => pane('roster-open'), escape: () => { pane('dock-open', false); pane('roster-open', false); } };
    if (map[k]) { e.preventDefault(); map[k](); }
  });

  function fillBanks() {
    const sel = $('#bankSel');
    sel.innerHTML = `<option value="">— choose —</option>` + banks.map((b) => `<option value="${esc(b.id)}">${esc(b.title)} (${b.count})</option>`).join('');
    if (S?.bank?.id) sel.value = S.bank.id;
  }

  // ---------- theme / event controls ----------
  function fillLook() {
    const L = S?.look; if (!L) return;
    const sel = $('#themeSel');
    if (sel) {
      const opts = (S.themes || []).map((t) => `<option value="${esc(t.id)}">${esc(t.name)}</option>`).join('');
      if (sel.dataset.o !== opts) { sel.innerHTML = opts; sel.dataset.o = opts; }
      sel.value = L.settings.themeId;
      $('#themeDesc').textContent = (S.themes || []).find((t) => t.id === L.settings.themeId)?.description || '';
    }
    for (const [id, key] of [['#evTitle', 'eventTitle'], ['#evSub', 'eventSubtitle'], ['#evLogo', 'logo']]) {
      const el = $(id); if (el && document.activeElement !== el) el.value = L.settings[key] || '';
    }
  }
  $('#themeSel')?.addEventListener('change', (e) => act({ type: 'setLook', settings: { themeId: e.target.value } }));
  $('#evSave')?.addEventListener('click', () => act({ type: 'setLook', settings: { eventTitle: $('#evTitle').value, eventSubtitle: $('#evSub').value, logo: $('#evLogo').value } }));

  function updateDock() {
    if (!S) return;
    fillLook();
    const phaseName = { lobby: 'Join screen', question: 'Question live', reveal: 'Answer revealed', leaderboard: 'Leaderboard', facts: 'Quick facts', wordcloud: 'Word cloud', podium: 'Podium' }[S.phase];
    const online = S.players.filter((p) => p.connected).length;
    const q = S.qIndex >= 0 ? `Q${S.qIndex + 1}/${S.total}` : `${S.total} questions`;
    $('#status').innerHTML = `<b>${esc(S.bank?.title || 'No bank loaded')}</b><br>${phaseName} · ${q}<br>${online} online · ${S.players.length} joined` +
      (S.phase === 'question' ? `<br>Answered: <b>${S.answeredCount}</b>/${online}` : '');
    const nextLabel = !S.bank ? 'Load a bank' : S.phase === 'lobby' ? 'Start quiz ▸' : S.phase === 'question' ? 'Reveal answer ▸'
      : S.phase === 'podium' ? 'Finished 🎉' : S.isLast ? 'Show podium ▸' : S.phase === 'reveal' ? 'Leaderboard ▸' : `Question ${S.qIndex + 2} ▸`;
    $('[data-act="next"]').textContent = nextLabel;
    const mn = $('#miniNext'); if (mn) { mn.textContent = nextLabel; mn.disabled = S.phase === 'podium'; }
    const rm = $('#rosterMini'); if (rm) rm.textContent = S.players.filter((p) => p.connected).length;
    $$('[data-show]').forEach((b) => b.classList.toggle('active', b.dataset.show === S.phase));
    $('#lockBtn').textContent = S.locked ? 'Unlock joining' : 'Lock joining';
    $('#soundBtn').textContent = 'Sound: ' + (muted ? 'off' : 'on');
    if ($('#bankSel').value !== (S.bank?.id || '')) fillBanks();
    const js = $('#jumpSel');
    const opts = `<option value="">— pick —</option>` + Array.from({ length: S.total }, (_, i) => `<option value="${i}">Q${i + 1}</option>`).join('');
    if (js.dataset.n !== String(S.total)) { js.innerHTML = opts; js.dataset.n = S.total; }
    $('#rosterCount').textContent = `${online}/${S.players.length}`;
    $('#rosterList').innerHTML = S.players.map((p) => `<li data-id="${p.id}" data-name="${esc(p.name)}" class="${p.connected ? '' : 'off'}" title="ID ${p.id}"><span>${esc(p.name)}</span><span class="s">${p.score}</span></li>`).join('');
  }

  // ---------- rendering ----------
  function keyFor(s) {
    switch (s.phase) {
      case 'lobby': return `lobby|${join ? 1 : 0}|${s.bank?.title}`;
      case 'question': return `q|${s.qIndex}|${s.qStartedAt}`;
      case 'wordcloud': return `wc|${s.qIndex}|${JSON.stringify((s.stats?.words || s.liveWords).map((w) => [w.norm, w.count]))}`;
      default: return `${s.phase}|${s.qIndex}|${s.players.length}|${JSON.stringify(s.stats?.answered)}|${s.sessionFacts?.length}`;
    }
  }

  function render() {
    if (!S || REMOTE) return;
    const key = keyFor(S);
    if (key !== lastKey) {
      const prevPhase = lastKey.split('|')[0];
      lastKey = key;
      const fn = { lobby: vLobby, question: vQuestion, reveal: vReveal, leaderboard: vLeaderboard, facts: vFacts, wordcloud: vWordcloud, podium: vPodium }[S.phase];
      view.innerHTML = fn(S);
      if (S.phase === 'wordcloud') layoutCloud($('.cloud', view));
      if (S.phase === 'reveal') { requestAnimationFrame(() => $$('.bar', view).forEach((b) => (b.style.width = b.dataset.w))); const c = $('.cloud', view); if (c) layoutCloud(c); if (prevPhase === 'q') chime(); }
      if (S.phase === 'podium') { stopConfetti(); setTimeout(confetti, 1900); } else stopConfetti();
    }
    // Live bits that change without a full re-render.
    if (S.phase === 'lobby') updateLobby();
    if (S.phase === 'question') { const a = $('#answeredN'); if (a) a.textContent = S.answeredCount; }
    setRing();
  }

  function vLobby(s) {
    return `<section class="v lobby">
      <div class="brand">${logoHtml(s.look)}<h1>${esc(eventTitle(s))}</h1>${eventSub(s) ? `<div class="sub2">${orn(s)}${esc(eventSub(s))}${orn(s)}</div>` : ''}</div>
      <div class="qrbox">${join ? join.svg : ''}</div>
      <div class="joinurl"><small>Scan or go to</small>${esc(join?.display || '')}</div>
      <div class="count" id="lobbyCount"></div>
      <div class="chips" id="chips"></div>
    </section>`;
  }
  // Event branding: the event title leads; without one, the quiz title is used.
  const eventTitle = (s) => s.look?.event?.title || s.bank?.title || 'Quiz';
  const eventSub = (s) => (s.look?.event?.title ? s.look.event.subtitle || s.bank?.title || '' : s.look?.event?.subtitle || '');
  const orn = (s) => (s.look?.theme?.ornament ? `<span class="orn">${esc(s.look.theme.ornament)}</span>` : '');

  function updateLobby() {
    const chips = $('#chips');
    if (!chips) return;
    const online = S.players.filter((p) => p.connected);
    $('#lobbyCount').textContent = online.length ? `${online.length} player${online.length === 1 ? '' : 's'} in — waiting for host` : 'Waiting for players…';
    // newest first, keep existing DOM nodes so only newcomers animate in
    const want = [...S.players].sort((a, b) => (b.joinedAt || 0) - (a.joinedAt || 0)).reverse();
    const have = new Map($$('.chip', chips).map((c) => [c.dataset.id, c]));
    const ids = new Set(want.map((p) => p.id));
    have.forEach((c, id) => { if (!ids.has(id)) c.remove(); });
    want.forEach((p) => {
      let c = have.get(p.id);
      if (!c) { c = document.createElement('span'); c.className = 'chip'; c.dataset.id = p.id; c.textContent = p.name; chips.prepend(c); if (have.size) beep(880, 0.06, 'triangle', 0.05); }
      c.classList.toggle('off', !p.connected);
    });
  }

  function qSize(text) {
    const n = text.length;
    return n < 50 ? 5 : n < 90 ? 4.2 : n < 140 ? 3.5 : 2.9;
  }
  function header(s) {
    return `<div class="q-top"><span class="pill">Question ${s.qIndex + 1} / ${s.total}</span>${s.question.points === 2 ? '<span class="pill gold">Double points</span>' : ''}${s.question.poll ? '<span class="pill">Poll</span>' : ''}</div>`;
  }
  function qHead(s) {
    const q = s.question;
    if (q.image) return `<div class="q-head img"><h2 class="q-text" style="--qs:calc(${Math.min(3.4, qSize(q.text) * 0.72)} * var(--u))">${esc(q.text)}</h2></div>`;
    return `<div class="q-head"><h2 class="q-text" style="--qs:calc(${qSize(q.text)} * var(--u))">${esc(q.text)}</h2></div>`;
  }
  // The picture block. On reveal, a separate "reveal image" (e.g. the un-zoomed photo) fades in over the original.
  function mediaHtml(q, revealing) {
    if (!q.image) return '';
    const swap = revealing && q.revealImage;
    return `<figure class="q-media${swap ? ' swap' : ''}" title="Z to enlarge">
      <img class="m-a" src="${esc(q.image)}" alt="" onerror="Hoot.missing(this)">${swap ? `<img class="m-b" src="${esc(q.revealImage)}" alt="" onerror="Hoot.missing(this)">` : ''}</figure>`;
  }
  function choicesHtml(q, stats) {
    const total = stats ? Math.max(1, stats.answered) : 1;
    return `<div class="choices n${q.choices.length}">` + q.choices.map((c, i) => {
      const cls = stats ? (stats.correctIdx.includes(i) ? 'right' : 'wrong') : '';
      const n = stats ? stats.counts[i] : null;
      return `<div class="choice ${COLORS[i]} ${cls}">${stats ? `<span class="bar" data-w="${Math.round((100 * n) / total)}%"></span>` : ''}<span class="sh ct">${SHAPES[i]}</span><span class="ct">${esc(c)}</span>${stats ? `<span class="n">${n}</span>` : ''}</div>`;
    }).join('') + `</div>`;
  }

  function vQuestion(s) {
    const q = s.question;
    const online = s.players.filter((p) => p.connected).length;
    const img = !!q.image;
    const body = q.type === 'choice' ? choicesHtml(q)
      : `<div class="typehint">${img ? '' : '<span class="big">📱</span>'}${q.poll ? 'Share your answer on your phone' : 'Type your answer on your phone'}</div>`;
    return `<section class="v question${img ? ' has-img' : ''}">${header(s)}${qHead(s)}${mediaHtml(q)}${body}
      <div class="q-foot"><div class="timer" id="timer">${q.time}</div><div class="answered"><span id="answeredN">${s.answeredCount}</span><small>of ${online} answered</small></div></div>
    </section>`;
  }

  function factLine(s) {
    const st = s.stats;
    if (!st) return '';
    const parts = [];
    if (s.question.fact) parts.push(`💡 ${esc(s.question.fact)}`);
    else if (st.fastest) parts.push(`⚡ Fastest: <b>${esc(st.fastest.name)}</b> in ${(st.fastest.ms / 1000).toFixed(1)}s`);
    return parts.length ? `<div class="fact">${parts.join('<br>')}</div>` : '';
  }

  function vReveal(s) {
    const q = s.question, st = s.stats || { answered: 0, correct: 0, counts: [], correctIdx: [], words: [], accepted: [] };
    const pct = st.answered ? Math.round((100 * st.correct) / st.answered) : 0;
    const img = !!q.image;
    const words = (n) => esc(JSON.stringify(st.words.slice(0, n)));
    let body;
    if (q.type === 'choice') body = choicesHtml(q, st);
    else if (img && q.poll) body = `<div class="cloud small img" data-words='${words(14)}'></div>`;
    else if (img) body = `<div class="typehint"><div class="answer-big">${esc(st.accepted[0] || '')}</div><div class="statline">${st.correct} of ${st.answered} got it · ${pct}%</div></div>`;
    else if (q.poll) body = `<div class="cloud small" data-words='${words(25)}'></div>`;
    else body = `<div class="typehint" style="top:47%"><div class="answer-big">${esc(st.accepted[0] || '')}</div><div class="statline">${st.correct} of ${st.answered} got it · ${pct}%</div></div><div class="cloud small" style="top:72%;height:calc(20 * var(--u))" data-words='${words(14)}'></div>`;
    const stat = q.type === 'choice' ? `<div class="statline">${st.correct} of ${st.answered} correct · ${pct}%</div>` : '';
    const head = img
      ? `<div class="q-head img"><h2 class="q-text" style="--qs:calc(${Math.min(3, qSize(q.text) * 0.62)} * var(--u))">${esc(q.text)}</h2>${stat}</div>`
      : `<div class="q-head" style="bottom:${q.type === 'choice' ? 50 : 56}%"><h2 class="q-text" style="--qs:calc(${qSize(q.text) * 0.85} * var(--u))">${esc(q.text)}</h2>${stat}</div>`;
    const showFact = !(q.type === 'word' && !q.poll) && !(img && q.poll);
    return `<section class="v reveal${img ? ' has-img' : ''}">${header(s)}${head}${mediaHtml(q, true)}${body}${showFact ? factLine(s) : ''}</section>`;
  }

  function vLeaderboard(s) {
    const top = s.players.slice(0, 5);
    const rows = top.map((p, i) => {
      const mv = p.prevRank ? p.prevRank - p.rank : 0;
      return `<div class="lb-row" style="animation-delay:${(top.length - i) * 0.12}s"><span class="rk">${p.rank}</span><span class="nm">${esc(p.name)}</span>
        ${p.lastPoints ? `<span class="gain">+${p.lastPoints}</span>` : ''}<span class="mv ${mv > 0 ? 'up' : mv < 0 ? 'down' : ''}">${mv > 0 ? '▲' + mv : mv < 0 ? '▼' + -mv : ''}</span><span class="sc">${p.score.toLocaleString()}</span></div>`;
    }).join('');
    return `<section class="v"><div class="lb-head"><span class="pill">${s.qIndex >= 0 ? `After question ${s.qIndex + 1} of ${s.total}` : 'Scoreboard'}</span><h2 class="title" style="margin-top:calc(1.2*var(--u))">Leaderboard</h2></div>
      <div class="lb">${rows || '<p class="sub">No players yet</p>'}</div></section>`;
  }

  function vFacts(s) {
    const st = s.stats, q = s.question;
    const cards = [];
    if (st) {
      if (st.fastest) cards.push(['⚡', 'Fastest correct', `${st.fastest.name} · ${(st.fastest.ms / 1000).toFixed(1)}s`]);
      cards.push(['⏱️', 'Average answer time', `${(st.avgMs / 1000).toFixed(1)}s`]);
      cards.push(['🙋', 'Answered', `${st.answered} of ${st.players}`]);
      if (st.topWrong) cards.push(['🤔', 'Most popular wrong answer', `${st.topWrong.text} (${st.topWrong.count})`]);
      else if (st.type === 'word' && st.words?.[0]) cards.push(['💬', 'Top answer', `${st.words[0].text} (${st.words[0].count})`]);
    }
    // Pad with session-wide facts.
    for (const f of s.sessionFacts || []) { if (cards.length >= 4) break; if (!cards.some((c) => c[1] === f.label)) cards.push([f.icon, f.label, f.value]); }
    const graded = st && !(st.type === 'word' && !st.accepted?.length);
    const pct = st && st.answered ? Math.round((100 * st.correct) / st.answered) : 0;
    const donut = graded ? `<div class="donut" style="--p:${pct}"><span>${pct}%<small>got it right</small></span></div>`
      : `<div class="donut" style="--p:${st && st.players ? Math.round((100 * st.answered) / st.players) : 0}"><span>${st ? st.answered : 0}<small>responses</small></span></div>`;
    return `<section class="v"><div class="facts-head"><span class="pill">${q ? `Question ${s.qIndex + 1}` : 'So far'}</span><h2 class="title" style="font-size:calc(4*var(--u));margin-top:calc(1*var(--u))">Quick facts</h2></div>
      ${donut}
      <div class="fact-grid">${cards.slice(0, 4).map((c, i) => `<div class="fact-card" style="animation-delay:${0.15 + i * 0.1}s"><div class="ic">${c[0]}</div><div class="lb2">${esc(c[1])}</div><div class="val">${esc(c[2])}</div></div>`).join('')}</div>
      ${q?.fact ? `<div class="fact-note">💡 ${esc(q.fact)}</div>` : ''}</section>`;
  }

  function vWordcloud(s) {
    const words = s.stats?.words || s.liveWords || [];
    const title = s.question ? esc(s.question.text) : 'Word cloud';
    return `<section class="v"><div class="wc-title"><h2 class="title">${title}</h2></div>
      <div class="cloud" data-words='${esc(JSON.stringify(words))}'>${words.length ? '' : '<p class="sub" style="position:absolute;top:45%;width:100%">No word answers for this question yet</p>'}</div></section>`;
  }

  function vPodium(s) {
    const [a, b, c] = s.players;
    const pod = (p, n) => p ? `<div class="pod p${n}"><div class="nm">${esc(p.name)}</div><div class="sc">${p.score.toLocaleString()} pts</div><div class="blk">${n}</div></div>` : '';
    const rest = s.players.slice(3, 8).map((p) => `${p.rank}. ${esc(p.name)}`).join(' · ');
    return `<section class="v"><div class="pod-head"><span class="pill gold">Final results</span><h2 class="title" style="margin-top:calc(1.2*var(--u))">${esc(eventTitle(s))}</h2></div>
      <div class="podium">${pod(b, 2)}${pod(a, 1)}${pod(c, 3)}</div><div class="pod-rest">${rest}</div></section>`;
  }

  // ---------- word cloud: spiral placement constrained to a circle ----------
  const PALETTE = ['#fde68a', '#f9a8d4', '#a5b4fc', '#67e8f9', '#86efac', '#fdba74', '#c4b5fd', '#fff'];
  function layoutCloud(el) {
    if (!el) return;
    let words;
    try { words = JSON.parse(el.dataset.words || '[]'); } catch { words = []; }
    if (!words.length) return;
    const W = el.clientWidth, H = el.clientHeight, cx = W / 2, cy = H / 2;
    const maxC = words[0].count, minC = words[words.length - 1].count;
    const base = Math.min(W, H * 1.8); // wide, short clouds (under a picture) still get readable words
    const placed = [];
    el.innerHTML = '';
    words.forEach((w, i) => {
      const t = maxC === minC ? 1 : (w.count - minC) / (maxC - minC);
      const size = base * (0.045 + 0.1 * Math.sqrt(t)) * (words.length > 40 ? 0.8 : 1);
      const span = document.createElement('span');
      span.className = 'w' + (w.correct ? ' ok' : '');
      span.textContent = w.text;
      span.dataset.norm = w.norm;
      span.title = `${w.count} × ${w.text}`;
      span.style.fontSize = size + 'px';
      span.style.color = PALETTE[i % PALETTE.length];
      span.style.animationDelay = Math.min(i * 0.03, 1.2) + 's';
      span.style.visibility = 'hidden';
      el.appendChild(span);
      const bw = span.offsetWidth + 6, bh = span.offsetHeight + 2;
      // Archimedean spiral outwards until the box fits inside the ellipse and hits nothing.
      for (let k = 0; k < 1400; k++) {
        const a = k * 0.35, r = 2.2 * a;
        const dir = i % 2 ? -1 : 1;
        const x = cx + dir * r * Math.cos(a) * (W / H > 1 ? W / H : 1), y = cy + r * Math.sin(a) * (H / W > 1 ? H / W : 1);
        const box = { x1: x - bw / 2, y1: y - bh / 2, x2: x + bw / 2, y2: y + bh / 2 };
        const inside = [[box.x1, box.y1], [box.x2, box.y1], [box.x1, box.y2], [box.x2, box.y2]].every(([px, py]) => ((px - cx) / (W / 2)) ** 2 + ((py - cy) / (H / 2)) ** 2 <= 1);
        if (!inside) { if (r > Math.max(W, H)) break; continue; }
        if (placed.some((p) => !(box.x2 < p.x1 || box.x1 > p.x2 || box.y2 < p.y1 || box.y1 > p.y2))) continue;
        placed.push(box);
        span.style.left = x + 'px'; span.style.top = y + 'px'; span.style.visibility = '';
        return;
      }
      span.remove(); // didn't fit
    });
  }

  // ---------- timer ring ----------
  let lastTick = -1;
  function setRing() {
    const bar = $('#ringBar');
    if (!bar) return;
    bar.classList.toggle('on', !!S && S.phase === 'question');
  }
  function tick() {
    requestAnimationFrame(tick);
    if (!S || S.phase !== 'question' || REMOTE) return;
    const total = S.qEndsAt - S.qStartedAt;
    const left = Math.max(0, S.qEndsAt - now());
    const frac = Math.min(1, left / total);
    const bar = $('#ringBar');
    bar.style.strokeDashoffset = 100 - frac * 100;
    const secs = Math.ceil(left / 1000);
    bar.classList.toggle('low', secs <= 5);
    const t = $('#timer');
    if (t) { t.textContent = secs; t.classList.toggle('low', secs <= 5 && secs > 0); }
    if (secs !== lastTick) { if (secs <= 5 && secs > 0) beep(secs === 1 ? 990 : 740, 0.08, 'square', 0.05); lastTick = secs; }
  }
  requestAnimationFrame(tick);

  // ---------- confetti ----------
  let confettiRAF = null;
  function confetti() {
    const cv = $('#confetti'); if (!cv) return;
    const ctx = cv.getContext('2d');
    const W = (cv.width = cv.clientWidth), H = (cv.height = cv.clientHeight);
    const colors = S?.look?.theme?.confetti?.length ? S.look.theme.confetti : ['#fbbf24', '#f472b6', '#60a5fa', '#34d399', '#a78bfa', '#fff'];
    const calm = document.documentElement.classList.contains('calm');
    if (calm) return goldDust(ctx, W, H, colors);
    const parts = Array.from({ length: 220 }, () => ({ x: W / 2 + (Math.random() - 0.5) * W * 0.3, y: H * 0.55, vx: (Math.random() - 0.5) * W * 0.012, vy: -Math.random() * H * 0.022 - H * 0.006, s: 4 + Math.random() * 7, r: Math.random() * 6, vr: (Math.random() - 0.5) * 0.3, c: colors[(Math.random() * colors.length) | 0] }));
    chime();
    const start = performance.now();
    const step = (t) => {
      ctx.clearRect(0, 0, W, H);
      parts.forEach((p) => { p.vy += H * 0.0004; p.x += p.vx; p.y += p.vy; p.r += p.vr; ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.r); ctx.fillStyle = p.c; ctx.fillRect(-p.s / 2, -p.s / 4, p.s, p.s / 2); ctx.restore(); });
      if (t - start < 6000) confettiRAF = requestAnimationFrame(step); else ctx.clearRect(0, 0, W, H);
    };
    confettiRAF = requestAnimationFrame(step);
  }
  // Calm themes: slow, gently falling sparkles instead of a confetti burst.
  function goldDust(ctx, W, H, colors) {
    chime();
    const parts = Array.from({ length: 140 }, () => ({ x: Math.random() * W, y: -Math.random() * H, r: 1.5 + Math.random() * 3.5, vy: H * (0.0012 + Math.random() * 0.0025), sway: Math.random() * 6.28, c: colors[(Math.random() * colors.length) | 0] }));
    const start = performance.now();
    const step = (t) => {
      ctx.clearRect(0, 0, W, H);
      const fade = Math.min(1, (9000 - (t - start)) / 1500);
      parts.forEach((p) => { p.y += p.vy; p.sway += 0.02; const x = p.x + Math.sin(p.sway) * 12; ctx.globalAlpha = Math.max(0, fade) * (0.55 + 0.45 * Math.sin(p.sway * 3)); ctx.fillStyle = p.c; ctx.beginPath(); ctx.arc(x, p.y, p.r, 0, 7); ctx.fill(); if (p.y > H) p.y = -10; });
      ctx.globalAlpha = 1;
      if (t - start < 9000) confettiRAF = requestAnimationFrame(step); else ctx.clearRect(0, 0, W, H);
    };
    confettiRAF = requestAnimationFrame(step);
  }
  function stopConfetti() { cancelAnimationFrame(confettiRAF); const cv = $('#confetti'); cv && cv.getContext('2d').clearRect(0, 0, cv.width, cv.height); }

  window.addEventListener('resize', () => { lastKey = ''; render(); });
})();
