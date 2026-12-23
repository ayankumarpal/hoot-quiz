// Phone player.
(() => {
  const { esc, $, SHAPES, COLORS, syncClock, now, store, applyLook, logoHtml } = Hoot;
  let LOOK = null;
  fetch('/api/look').then((r) => r.json()).then((l) => { LOOK = l; applyLook(l); if (key === 'join') refreshJoinBrand(); }).catch(() => {});
  const app = $('#app');
  const socket = io({ transports: ['websocket', 'polling'] });
  let me = null; // { id, name, token }
  let V = null; // latest player view
  let key = '';
  let pending = false;

  const saved = store.get('hoot.player');
  if (saved) { try { me = JSON.parse(saved); } catch {} }

  socket.on('connect', () => {
    $('#conn').hidden = true;
    if (me?.token) socket.emit('player:join', { token: me.token, name: me.name }, onJoin);
    else showJoin();
  });
  socket.on('disconnect', () => { $('#conn').hidden = false; });
  socket.on('player:state', (v) => { syncClock(v.serverNow); if (v.look) { LOOK = v.look; applyLook(v.look); } V = v; render(); (v.preload || []).forEach(preload); });
  const preloaded = new Set();
  function preload(u) { if (u && !preloaded.has(u)) { preloaded.add(u); const i = new Image(); i.src = u; } }
  const pic = (q, cls = '') => (q && q.image ? `<button class="pic ${cls}" data-zoom="${esc(q.image)}" aria-label="Enlarge picture"><img src="${esc(q.image)}" alt="" onerror="this.parentNode.remove()"></button>` : '');
  socket.on('player:kicked', () => { store.del('hoot.player'); me = null; V = null; key = ''; showJoin('You were removed from the game.'); });

  function onJoin(res) {
    if (res.error) {
      if (res.tokenInvalid) { store.del('hoot.player'); me = null; }
      showJoin(res.tokenInvalid ? '' : res.error);
      return;
    }
    me = { id: res.id, name: res.name, token: res.token };
    store.set('hoot.player', JSON.stringify(me));
  }

  function showJoin(err = '') {
    key = 'join';
    document.body.className = '';
    $('#bar').hidden = true;
    app.innerHTML = `<div class="center">
      <div id="joinBrand" style="display:flex;flex-direction:column;align-items:center;gap:8px">${joinBrand()}</div>
      <p class="muted">Enter your name to join</p>
      <form class="card" id="joinForm" autocomplete="off">
        <input class="name" id="name" maxlength="20" placeholder="Your name" enterkeyhint="go" required value="${esc(store.get('hoot.lastName') || '')}">
        <button class="go" id="joinBtn">Let's go!</button>
        <p class="err" id="err">${esc(err)}</p>
      </form></div>`;
    $('#joinForm').addEventListener('submit', (e) => {
      e.preventDefault();
      const name = $('#name').value.trim();
      if (!name) return;
      store.set('hoot.lastName', name);
      $('#joinBtn').disabled = true;
      socket.emit('player:join', { name }, (res) => {
        if (res.error) { $('#joinBtn').disabled = false; $('#err').textContent = res.error; return; }
        onJoin(res);
      });
    });
  }

  function joinBrand() {
    const ev = LOOK?.event || {};
    const orn = LOOK?.theme?.ornament ? `<span class="orn">${esc(LOOK.theme.ornament)}</span>` : '';
    return `${logoHtml(LOOK, 'ev-logo')}<h1 class="ev-title">${esc(ev.title || 'Join the game')}</h1>${ev.subtitle ? `<p class="ev-sub">${orn}${esc(ev.subtitle)}${orn}</p>` : ''}`;
  }
  function refreshJoinBrand() { const b = $('#joinBrand'); if (b) b.innerHTML = joinBrand(); }

  function vibrate(p) { try { navigator.vibrate && navigator.vibrate(p); } catch {} }

  function render() {
    if (!V) return;
    if (V.phase === 'kicked') return;
    $('#bar').hidden = false;
    $('#barName').textContent = V.me.name;
    $('#barScore').textContent = V.me.score.toLocaleString();
    const k = `${V.phase}|${V.qIndex}|${V.answered ? 1 : 0}`;
    if (k === key) return;
    key = k;
    document.querySelectorAll('.zoomer').forEach((z) => z.remove());
    document.body.className = '';
    const fn = { lobby: lobby, question: question, reveal: reveal, leaderboard: standing, facts: standing, wordcloud: standing, podium: podium }[V.phase] || lobby;
    app.innerHTML = fn(V);
    if (V.phase === 'question' && !V.answered) bindAnswer();
  }

  function lobby(v) {
    return `<div class="center"><div class="big">You're in!</div>
      <h2>${esc(v.me.name)}</h2><span class="idtag">Player ID · ${esc(v.me.id)}</span>
      <p class="muted">See your name on the big screen?<br>Waiting for the host to start…</p><div class="spin"></div>
      <button class="leave" id="leave">Not you? Leave game</button></div>`;
  }
  // Tap a picture to see it full screen; tap again to close.
  document.addEventListener('click', (e) => {
    const z = e.target.closest('[data-zoom]');
    if (z) { const o = document.createElement('div'); o.className = 'zoomer'; o.innerHTML = `<img src="${z.dataset.zoom}" alt="">`; o.onclick = () => o.remove(); document.body.appendChild(o); return; }
  });
  app.addEventListener('click', (e) => {
    if (e.target.id === 'leave' && confirm('Leave the game?')) { socket.emit('player:leave'); store.del('hoot.player'); me = null; V = null; showJoin(); }
  });

  function question(v) {
    const q = v.question;
    const head = `<div class="qmeta"><span>Q${v.qIndex + 1} / ${v.total}</span><span class="qtimer" id="qt">${q.time}</span></div><div class="qtext">${esc(q.text)}</div>${v.answered ? '' : pic(q)}`;
    if (v.answered) {
      const a = v.answered.answer;
      const chosen = q.type === 'choice' ? `<span class="chosen ${COLORS[a]}">${SHAPES[a]} ${esc(q.choices[a])}</span>` : `<span class="chosen" style="background:rgba(255,255,255,.15)">“${esc(a)}”</span>`;
      return `${head}<div class="center"><div class="spin"></div><h2>Answer locked in</h2>${chosen}<p class="muted">Waiting for everyone else…</p></div>`;
    }
    if (q.type === 'choice') {
      return `${head}<div class="opts n${q.choices.length}${q.image ? ' compact' : ''}">` + q.choices.map((c, i) => `<button class="opt ${COLORS[i]}" data-i="${i}"><span class="sh">${SHAPES[i]}</span><span>${esc(c)}</span></button>`).join('') + `</div>`;
    }
    return `${head}<form class="wordform" id="wf" autocomplete="off"><input id="word" maxlength="40" placeholder="${q.poll ? 'Your answer' : 'Type your answer'}" autocapitalize="off" autocorrect="off" spellcheck="false" enterkeyhint="send" required><button class="go">Submit</button><p class="err" id="err"></p></form>`;
  }

  function send(answer) {
    if (pending) return;
    pending = true;
    vibrate(30);
    socket.emit('player:answer', { qIndex: V.qIndex, answer }, (res) => {
      pending = false;
      if (res.error) { const e = $('#err'); if (e) e.textContent = res.error; else alert(res.error); return; }
      V = { ...V, answered: { answer: typeof answer === 'number' ? answer : String(answer).trim() } };
      render();
    });
  }
  function bindAnswer() {
    app.querySelectorAll('.opt').forEach((b) => b.addEventListener('click', () => send(Number(b.dataset.i))));
    const wf = $('#wf');
    if (wf) { const inp = $('#word'); setTimeout(() => inp.focus(), 50); wf.addEventListener('submit', (e) => { e.preventDefault(); if (inp.value.trim()) send(inp.value); }); }
  }

  function rankLine(v) {
    const m = v.me;
    if (!m.rank) return '';
    return `<div class="rankbox">You're #${m.rank} of ${m.of}</div>` + (m.behindName ? `<p class="muted">${m.behindBy.toLocaleString()} pts behind ${esc(m.behindName)}</p>` : m.rank === 1 ? `<p class="muted">You're in the lead! 🏆</p>` : '');
  }

  function reveal(v) {
    const m = v.me, q = v.question;
    if (q.poll) { document.body.className = 'neutral'; return `<div class="center"><div class="result-icon">🗳️</div><h2>Thanks for sharing!</h2><p class="muted">Check the big screen</p>${rankLine(v)}</div>`; }
    if (!v.answered) { document.body.className = 'bad'; vibrate([60, 60, 60]); return `<div class="center">${pic(q, 'small')}<div class="result-icon">⏰</div><h1>Time's up</h1>${solution(v)}${rankLine(v)}</div>`; }
    if (m.lastCorrect) {
      document.body.className = 'good'; vibrate(120);
      return `<div class="center">${pic(q, 'small')}<div class="result-icon">✅</div><h1>Correct!</h1><div class="points">+${m.lastPoints.toLocaleString()}</div>${m.streak > 1 ? `<span class="streak">🔥 Answer streak ${m.streak}</span>` : ''}${rankLine(v)}</div>`;
    }
    document.body.className = 'bad'; vibrate([60, 60, 60]);
    return `<div class="center">${pic(q, 'small')}<div class="result-icon">❌</div><h1>Not quite</h1>${solution(v)}${rankLine(v)}</div>`;
  }
  function solution(v) {
    const q = v.question;
    if (q.type === 'choice') return `<p class="muted">Answer: <b style="color:#fff">${v.solution.correct.map((i) => esc(q.choices[i])).join(' / ')}</b></p>`;
    return v.solution.answers.length ? `<p class="muted">Answer: <b style="color:#fff">${esc(v.solution.answers[0])}</b></p>` : '';
  }

  function standing(v) {
    return `<div class="center"><div class="result-icon">👀</div><h2>Eyes on the big screen</h2><div class="points">${v.me.score.toLocaleString()} pts</div>${rankLine(v)}</div>`;
  }

  function podium(v) {
    const r = v.me.rank;
    const medal = r === 1 ? '🥇' : r === 2 ? '🥈' : r === 3 ? '🥉' : '🎉';
    if (r <= 3) document.body.className = 'good';
    return `<div class="center"><div class="result-icon">${medal}</div><h1>${r <= 3 ? 'On the podium!' : 'Thanks for playing!'}</h1><div class="rankbox">You finished #${r} of ${v.me.of}</div><div class="points">${v.me.score.toLocaleString()} pts</div><span class="idtag">Player ID · ${esc(v.me.id)}</span></div>`;
  }

  // Phone countdown
  let lowVibrated = false;
  setInterval(() => {
    const t = $('#qt');
    if (!t || !V || V.phase !== 'question') { lowVibrated = false; return; }
    const secs = Math.max(0, Math.ceil((V.qEndsAt - now()) / 1000));
    t.textContent = secs;
    t.classList.toggle('low', secs <= 5);
  }, 200);
})();
