// Game engine: one live game per server instance, all state in memory.
const crypto = require('crypto');
const { EventEmitter } = require('events');
const { resolve: imgUrl } = require('./media');

const PHASES = ['lobby', 'question', 'reveal', 'leaderboard', 'facts', 'wordcloud', 'podium'];
const MAX_PLAYERS = Number(process.env.MAX_PLAYERS || 200);
const BLOCKED = (process.env.BLOCKED_WORDS || 'fuck,shit,bitch,cunt,dick,pussy,nigger,nigga,fag,faggot,whore,slut,rape,porn')
  .split(',').map((w) => w.trim()).filter(Boolean);

function normalizeText(s) {
  return String(s || '')
    .normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().replace(/[^a-z0-9\s'-]/g, ' ').replace(/\s+/g, ' ').trim();
}
function isBlocked(s) {
  const t = normalizeText(s).replace(/[\s'-]/g, '');
  return BLOCKED.some((w) => t.includes(w));
}
function shortId() {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let s = '';
  const bytes = crypto.randomBytes(4);
  for (const b of bytes) s += alphabet[b % alphabet.length];
  return s;
}

class Game extends EventEmitter {
  constructor() {
    super();
    this.players = new Map(); // id -> player
    this.tokens = new Map(); // token -> id
    this.bank = null;
    this.bankId = null;
    this.look = null; // { theme, event } — see src/themes.js
    this.themesList = [];
    this.reset(true);
  }

  // keepPlayers=false wipes everyone (new session); true keeps them but clears scores.
  reset(full = false) {
    clearTimeout(this.timer);
    this.timer = null;
    this.phase = 'lobby';
    this.qIndex = -1;
    this.qStartedAt = 0;
    this.qEndsAt = 0;
    this.answers = new Map(); // playerId -> answer record for current question
    this.history = []; // per-question stats after reveal
    this.hiddenWords = new Set();
    this.locked = false;
    if (full) {
      this.players.clear();
      this.tokens.clear();
      this.pin = String(crypto.randomInt(100000, 999999));
    } else {
      for (const p of this.players.values()) Object.assign(p, { score: 0, streak: 0, bestStreak: 0, correctCount: 0, lastPoints: 0, lastCorrect: null, prevRank: null });
    }
    this.changed();
  }

  setLook(look, themesList) {
    this.look = look;
    if (themesList) this.themesList = themesList;
    this.changed();
  }

  setBank(bank, id) {
    this.bank = bank;
    this.bankId = id || null;
    this.reset(false);
  }

  get question() {
    return this.bank && this.qIndex >= 0 ? this.bank.questions[this.qIndex] : null;
  }
  get isLast() {
    return this.bank && this.qIndex >= this.bank.questions.length - 1;
  }

  // ---------- players ----------
  join(name, token) {
    if (token && this.tokens.has(token)) {
      const p = this.players.get(this.tokens.get(token));
      if (p) { p.connected = true; this.changed(); return { player: p, rejoined: true }; }
    }
    name = String(name || '').replace(/\s+/g, ' ').trim().slice(0, 20);
    if (!name) throw new Error('Please enter a name');
    if (isBlocked(name)) throw new Error('Please choose a different name');
    if (this.locked) throw new Error('This game is locked. Ask the host to unlock it.');
    if (this.players.size >= MAX_PLAYERS) throw new Error('Game is full');
    // Unique display names: "Sam", "Sam 2", ...
    const taken = new Set([...this.players.values()].map((p) => p.name.toLowerCase()));
    let finalName = name, k = 2;
    while (taken.has(finalName.toLowerCase())) finalName = `${name.slice(0, 17)} ${k++}`;
    let id;
    do id = shortId(); while (this.players.has(id));
    const p = {
      id, name: finalName, token: crypto.randomBytes(16).toString('hex'),
      score: 0, streak: 0, bestStreak: 0, correctCount: 0, lastPoints: 0, lastCorrect: null, prevRank: null,
      connected: true, joinedAt: Date.now(),
    };
    this.players.set(id, p);
    this.tokens.set(p.token, id);
    this.changed();
    return { player: p, rejoined: false };
  }

  setConnected(id, connected) {
    const p = this.players.get(id);
    if (p) { p.connected = connected; this.changed(); }
  }

  kick(id) {
    const p = this.players.get(id);
    if (!p) return;
    this.players.delete(id);
    this.tokens.delete(p.token);
    this.answers.delete(id);
    this.emit('kicked', id);
    this.changed();
  }

  // ---------- flow ----------
  startQuestion(index) {
    if (!this.bank) throw new Error('Load a question bank first');
    if (index < 0 || index >= this.bank.questions.length) throw new Error('No such question');
    clearTimeout(this.timer);
    // Remember ranks for leaderboard movement arrows.
    const anyScore = [...this.players.values()].some((p) => p.score > 0);
    this.ranked().forEach((p, i) => (p.prevRank = anyScore ? i + 1 : null));
    for (const p of this.players.values()) { p.lastPoints = 0; p.lastCorrect = null; }
    this.qIndex = index;
    this.answers = new Map();
    this.hiddenWords = new Set();
    this.phase = 'question';
    const q = this.question;
    this.qStartedAt = Date.now() + 600; // small grace for the question to render
    this.qEndsAt = this.qStartedAt + q.time * 1000;
    this.timer = setTimeout(() => this.reveal(), this.qEndsAt - Date.now() + 300);
    this.changed();
  }

  submitAnswer(playerId, qIndex, answer) {
    const p = this.players.get(playerId);
    if (!p) throw new Error('Unknown player');
    if (this.phase !== 'question' || qIndex !== this.qIndex) throw new Error('Too late — answers are closed');
    if (this.answers.has(playerId)) throw new Error('Already answered');
    const now = Date.now();
    if (now > this.qEndsAt + 500) throw new Error('Time is up');
    const q = this.question;
    const ms = Math.max(0, now - this.qStartedAt);
    let rec;
    if (q.type === 'choice') {
      const a = Number(answer);
      if (!Number.isInteger(a) || a < 0 || a >= q.choices.length) throw new Error('Invalid choice');
      rec = { answer: a, correct: q.correct.includes(a), ms };
    } else {
      const raw = String(answer || '').trim().slice(0, 40);
      if (!raw) throw new Error('Type an answer first');
      const norm = normalizeText(raw);
      const correct = q.answers.length ? q.answers.some((x) => normalizeText(x) === norm) : null;
      rec = { answer: raw, norm, correct, ms, blocked: isBlocked(raw) };
    }
    this.answers.set(playerId, rec);
    // Close early once every connected player has answered.
    const active = [...this.players.values()].filter((x) => x.connected);
    if (active.length > 0 && active.every((x) => this.answers.has(x.id))) {
      clearTimeout(this.timer);
      this.timer = setTimeout(() => this.reveal(), 700);
    }
    this.changed();
    return rec;
  }

  reveal() {
    if (this.phase !== 'question') return;
    clearTimeout(this.timer);
    const q = this.question;
    const limit = q.time * 1000;
    for (const p of this.players.values()) {
      const rec = this.answers.get(p.id);
      let pts = 0;
      if (rec && rec.correct) {
        p.streak += 1;
        p.bestStreak = Math.max(p.bestStreak, p.streak);
        p.correctCount += 1;
        // Kahoot-style: 1000 for instant, down to 500 at the buzzer, plus a streak bonus.
        const speed = 1 - Math.min(rec.ms, limit) / limit / 2;
        const streakBonus = Math.min(p.streak - 1, 5) * 100;
        pts = Math.round((1000 * speed + streakBonus) * q.points);
        p.lastCorrect = true;
      } else if (rec && rec.correct === null) {
        p.lastCorrect = null; // poll question: neither right nor wrong
      } else {
        if (q.points > 0) p.streak = 0;
        p.lastCorrect = q.points > 0 ? false : null;
      }
      p.lastPoints = pts;
      p.score += pts;
      if (rec) rec.points = pts;
    }
    this.history[this.qIndex] = this.questionStats();
    this.phase = 'reveal';
    this.changed();
  }

  show(phase) {
    if (!PHASES.includes(phase)) throw new Error('Unknown view');
    if (phase === 'question') throw new Error('Use next/start to show a question');
    if (this.phase === 'question') this.reveal();
    this.phase = phase;
    this.changed();
  }

  // The single "Next" button: does the most sensible thing for the current phase.
  next() {
    if (!this.bank) throw new Error('Load a question bank first');
    switch (this.phase) {
      case 'lobby': return this.startQuestion(0);
      case 'question': return this.reveal();
      case 'reveal': return this.isLast ? this.show('podium') : this.show('leaderboard');
      case 'podium': return;
      default: return this.isLast ? this.show('podium') : this.startQuestion(this.qIndex + 1);
    }
  }

  // ---------- derived data ----------
  ranked() {
    return [...this.players.values()].sort((a, b) => b.score - a.score || a.joinedAt - b.joinedAt);
  }
  rankOf(id) {
    return this.ranked().findIndex((p) => p.id === id) + 1;
  }

  questionStats() {
    const q = this.question;
    if (!q) return null;
    const recs = [...this.answers.entries()];
    const answered = recs.length;
    const correct = recs.filter(([, r]) => r.correct).length;
    const correctRecs = recs.filter(([, r]) => r.correct).sort((a, b) => a[1].ms - b[1].ms);
    const fastest = correctRecs[0] ? { name: this.players.get(correctRecs[0][0])?.name || '?', ms: correctRecs[0][1].ms } : null;
    const avgMs = answered ? Math.round(recs.reduce((s, [, r]) => s + r.ms, 0) / answered) : 0;
    const stats = { qIndex: this.qIndex, text: q.text, type: q.type, answered, correct, players: this.players.size, fastest, avgMs };
    if (q.type === 'choice') {
      stats.counts = q.choices.map((_, i) => recs.filter(([, r]) => r.answer === i).length);
      stats.correctIdx = q.correct;
      const wrong = stats.counts.map((c, i) => ({ c, i })).filter((x) => !q.correct.includes(x.i)).sort((a, b) => b.c - a.c)[0];
      stats.topWrong = wrong && wrong.c > 0 ? { text: q.choices[wrong.i], count: wrong.c } : null;
    } else {
      stats.words = this.wordCounts();
      stats.accepted = q.answers;
      const wrong = stats.words.filter((w) => !w.correct)[0];
      stats.topWrong = q.answers.length && wrong ? { text: wrong.text, count: wrong.count } : null;
    }
    return stats;
  }

  wordCounts() {
    const q = this.question;
    const map = new Map();
    for (const r of this.answers.values()) {
      if (q?.type !== 'word' || r.blocked || !r.norm) continue;
      if (this.hiddenWords.has(r.norm)) continue;
      const e = map.get(r.norm) || { text: r.answer, norm: r.norm, count: 0, correct: !!r.correct };
      e.count++;
      map.set(r.norm, e);
    }
    return [...map.values()].sort((a, b) => b.count - a.count).slice(0, 80);
  }

  sessionFacts() {
    const h = this.history.filter(Boolean);
    const players = [...this.players.values()];
    const facts = [];
    if (!h.length) return facts;
    const totalAnswers = h.reduce((s, x) => s + x.answered, 0);
    facts.push({ icon: '🙋', label: 'Answers submitted', value: totalAnswers.toLocaleString() });
    const graded = h.filter((x) => x.answered && !(x.type === 'word' && !x.accepted?.length));
    if (graded.length) {
      const acc = Math.round((100 * graded.reduce((s, x) => s + x.correct, 0)) / Math.max(1, graded.reduce((s, x) => s + x.answered, 0)));
      facts.push({ icon: '🎯', label: 'Room accuracy', value: acc + '%' });
      const hardest = [...graded].sort((a, b) => a.correct / a.answered - b.correct / b.answered)[0];
      facts.push({ icon: '🧠', label: `Toughest: Q${hardest.qIndex + 1}`, value: Math.round((100 * hardest.correct) / hardest.answered) + '% correct' });
    }
    const fastest = h.filter((x) => x.fastest).sort((a, b) => a.fastest.ms - b.fastest.ms)[0];
    if (fastest) facts.push({ icon: '⚡', label: 'Fastest correct answer', value: `${fastest.fastest.name} · ${(fastest.fastest.ms / 1000).toFixed(2)}s` });
    const streaker = [...players].sort((a, b) => b.bestStreak - a.bestStreak)[0];
    if (streaker && streaker.bestStreak > 1) facts.push({ icon: '🔥', label: 'Longest streak', value: `${streaker.name} · ${streaker.bestStreak}` });
    return facts;
  }

  // ---------- views ----------
  hostView() {
    const q = this.question;
    const ranked = this.ranked();
    return {
      look: this.look,
      themes: this.themesList,
      phase: this.phase,
      pin: this.pin,
      locked: this.locked,
      bank: this.bank ? { id: this.bankId, title: this.bank.title, count: this.bank.questions.length } : null,
      qIndex: this.qIndex,
      total: this.bank ? this.bank.questions.length : 0,
      isLast: !!this.isLast,
      question: q ? { type: q.type, text: q.text, choices: q.choices, time: q.time, points: q.points, fact: q.fact, poll: q.type === 'word' && !q.answers.length,
        image: imgUrl(q.image), revealImage: imgUrl(q.revealImage) } : null,
      preload: this.upcomingImages(),
      qStartedAt: this.qStartedAt,
      qEndsAt: this.qEndsAt,
      serverNow: Date.now(),
      answeredCount: this.answers.size,
      players: ranked.map((p, i) => ({ id: p.id, name: p.name, joinedAt: p.joinedAt, score: p.score, connected: p.connected, rank: i + 1, prevRank: p.prevRank, lastPoints: p.lastPoints, streak: p.streak })),
      stats: ['reveal', 'facts', 'wordcloud', 'leaderboard'].includes(this.phase) ? this.history[this.qIndex] || null : null,
      liveWords: q && q.type === 'word' ? this.wordCounts() : [],
      sessionFacts: ['facts', 'podium'].includes(this.phase) ? this.sessionFacts() : [],
    };
  }

  playerView(id) {
    const p = this.players.get(id);
    if (!p) return { phase: 'kicked' };
    const q = this.question;
    const rec = this.answers.get(id);
    const ranked = this.ranked();
    const rank = ranked.findIndex((x) => x.id === id) + 1;
    const ahead = rank > 1 ? ranked[rank - 2] : null;
    const v = {
      look: this.look,
      phase: this.phase,
      me: { id: p.id, name: p.name, score: p.score, rank, of: ranked.length, streak: p.streak, lastPoints: p.lastPoints, lastCorrect: p.lastCorrect, behindBy: ahead ? ahead.score - p.score : 0, behindName: ahead ? ahead.name : null },
      title: this.bank?.title || 'Hoot',
      qIndex: this.qIndex,
      total: this.bank ? this.bank.questions.length : 0,
      qEndsAt: this.qEndsAt,
      serverNow: Date.now(),
      answered: rec ? { answer: rec.answer } : null,
      preload: this.phase === 'question' ? [] : this.upcomingImages(true),
    };
    const phoneImg = (u) => (q && q.imageOnPhone ? imgUrl(u) : '');
    if (q && this.phase === 'question') v.question = { type: q.type, text: q.text, choices: q.choices, time: q.time, poll: q.type === 'word' && !q.answers.length, image: phoneImg(q.image) };
    if (q && this.phase !== 'lobby' && this.phase !== 'question') {
      v.question = { type: q.type, text: q.text, choices: q.choices, poll: q.type === 'word' && !q.answers.length, image: phoneImg(q.revealImage || q.image) };
      v.solution = q.type === 'choice' ? { correct: q.correct } : { answers: q.answers };
    }
    return v;
  }

  // Images for the next question, so screens can fetch them before it appears.
  upcomingImages(phoneOnly = false) {
    if (!this.bank) return [];
    const nq = this.bank.questions[this.qIndex + 1];
    const cur = this.question;
    const out = [];
    if (nq && (!phoneOnly || nq.imageOnPhone)) out.push(imgUrl(nq.image));
    if (cur && this.phase === 'question' && !phoneOnly) out.push(imgUrl(cur.revealImage));
    return out.filter(Boolean);
  }

  resultsCSV() {
    const qs = this.bank ? this.bank.questions : [];
    const head = ['rank', 'id', 'name', 'score', 'correct', 'best_streak'];
    const rows = this.ranked().map((p, i) => [i + 1, p.id, p.name, p.score, p.correctCount, p.bestStreak]);
    const esc = (v) => /[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v);
    return [head, ...rows].map((r) => r.map(esc).join(',')).join('\n') + `\n\nquiz,${esc(this.bank?.title || '')}\nquestions,${qs.length}\n`;
  }

  changed() {
    // Coalesce bursts (e.g. 50 answers in a second) into at most ~10 updates/sec.
    if (this._pending) return;
    this._pending = setTimeout(() => { this._pending = null; this.emit('update'); }, 100);
  }
}

module.exports = { Game, normalizeText };
