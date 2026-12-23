// Question bank loading, validation and CSV import.
const fs = require('fs');
const path = require('path');
const media = require('./media');

const BANK_DIR = require('./paths').dir('banks');
const MAX_QUESTIONS = 100;

function slugify(s) {
  return String(s || 'bank').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'bank';
}

// Normalise one question into the internal shape. Throws with a readable message.
function normalizeQuestion(q, i, defaultTime) {
  const n = i + 1;
  if (!q || typeof q !== 'object') throw new Error(`Question ${n}: not an object`);
  const text = String(q.text || q.question || '').trim();
  if (!text) throw new Error(`Question ${n}: missing text`);
  let type = String(q.type || '').toLowerCase().trim();
  const aliases = { tf: 'choice', truefalse: 'choice', mc: 'choice', mc2: 'choice', mc4: 'choice', choice: 'choice', multiple: 'choice', word: 'word', text: 'word', open: 'word', poll: 'word' };
  if (!type) type = Array.isArray(q.choices) && q.choices.length ? 'choice' : 'word';
  if (!aliases[type]) throw new Error(`Question ${n}: unknown type "${q.type}"`);
  const wasTF = type === 'tf' || type === 'truefalse';
  type = aliases[type];

  const out = {
    type,
    text,
    time: clampInt(q.time, 5, 240, defaultTime),
    points: [0, 1, 2].includes(Number(q.points)) ? Number(q.points) : 1, // 0 = no points, 2 = double
    fact: String(q.fact || '').trim(),
    image: checkImage(q.image, n, 'image'),
    revealImage: checkImage(q.revealImage ?? q.reveal_image, n, 'reveal image'),
    imageOnPhone: q.imageOnPhone === undefined ? true : !!q.imageOnPhone && q.imageOnPhone !== 'false',
  };

  if (type === 'choice') {
    let choices = Array.isArray(q.choices) ? q.choices.map((c) => String(c).trim()).filter(Boolean) : [];
    if (wasTF && choices.length === 0) choices = ['True', 'False'];
    if (choices.length !== 2 && choices.length !== 4) throw new Error(`Question ${n}: choice questions need exactly 2 or 4 choices (got ${choices.length})`);
    let correct = q.correct;
    if (!Array.isArray(correct)) correct = [correct];
    correct = correct
      .map((c) => {
        if (typeof c === 'string' && /^[a-d]$/i.test(c.trim())) return c.trim().toUpperCase().charCodeAt(0) - 65;
        if (typeof c === 'string' && choices.findIndex((x) => x.toLowerCase() === c.trim().toLowerCase()) >= 0)
          return choices.findIndex((x) => x.toLowerCase() === c.trim().toLowerCase());
        return Number(c);
      })
      .filter((c) => Number.isInteger(c) && c >= 0 && c < choices.length);
    if (correct.length === 0) throw new Error(`Question ${n}: no valid correct answer (use index 0-${choices.length - 1} or letter A-${String.fromCharCode(64 + choices.length)})`);
    out.choices = choices;
    out.correct = [...new Set(correct)];
  } else {
    let answers = q.answers ?? q.correct ?? [];
    if (typeof answers === 'string') answers = answers.split('|');
    answers = (Array.isArray(answers) ? answers : [answers]).map((a) => String(a).trim()).filter(Boolean);
    out.answers = answers; // empty = open poll (word cloud only, no points)
    if (answers.length === 0) out.points = 0;
  }
  return out;
}

// Library images are stored as bare file names; URLs are kept as-is.
function checkImage(v, n, label) {
  let s = String(v ?? '').trim();
  if (!s) return '';
  if (/^https?:\/\//i.test(s)) return s;
  s = path.basename(s.replace(/^\/?media\//, ''));
  try { s = decodeURIComponent(s); } catch {}
  if (!media.exists(s)) throw new Error(`Question ${n}: ${label} "${s}" isn't in the image library — upload it in the editor first`);
  return s;
}

function clampInt(v, min, max, dflt) {
  const x = parseInt(v, 10);
  if (!Number.isFinite(x)) return dflt;
  return Math.max(min, Math.min(max, x));
}

function normalizeBank(raw) {
  if (Array.isArray(raw)) raw = { questions: raw };
  if (!raw || !Array.isArray(raw.questions)) throw new Error('Bank must have a "questions" array');
  const defaultTime = clampInt(raw.defaultTime, 5, 240, 20);
  if (raw.questions.length === 0) throw new Error('Bank has no questions');
  if (raw.questions.length > MAX_QUESTIONS) throw new Error(`Bank has ${raw.questions.length} questions; max is ${MAX_QUESTIONS}`);
  return {
    title: String(raw.title || 'Untitled quiz').trim().slice(0, 80),
    defaultTime,
    questions: raw.questions.map((q, i) => normalizeQuestion(q, i, defaultTime)),
  };
}

// Minimal RFC-4180 CSV parser (quotes, escaped quotes, newlines in quotes).
function parseCSV(text) {
  const rows = [];
  let row = [], field = '', inQ = false;
  text = String(text).replace(/^\uFEFF/, '');
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inQ) {
      if (c === '"') {
        if (text[i + 1] === '"') { field += '"'; i++; } else inQ = false;
      } else field += c;
    } else if (c === '"') inQ = true;
    else if (c === ',') { row.push(field); field = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(field); rows.push(row); row = []; field = '';
    } else field += c;
  }
  if (field !== '' || row.length) { row.push(field); rows.push(row); }
  return rows.filter((r) => r.some((f) => f.trim() !== ''));
}

// CSV columns: type,question,choice1,choice2,choice3,choice4,correct,time,points,fact,image,reveal_image
function bankFromCSV(text, title) {
  const rows = parseCSV(text);
  if (!rows.length) throw new Error('CSV is empty');
  const header = rows[0].map((h) => h.trim().toLowerCase());
  const hasHeader = header.includes('question') || header.includes('type');
  const idx = (name, fallback) => (hasHeader && header.indexOf(name) >= 0 ? header.indexOf(name) : fallback);
  const col = {
    type: idx('type', 0), question: idx('question', 1),
    c1: idx('choice1', 2), c2: idx('choice2', 3), c3: idx('choice3', 4), c4: idx('choice4', 5),
    correct: idx('correct', 6), time: idx('time', 7), points: idx('points', 8), fact: idx('fact', 9),
    image: idx('image', 10), reveal: idx('reveal_image', 11),
  };
  const body = hasHeader ? rows.slice(1) : rows;
  const questions = body.map((r) => {
    const get = (k) => (r[col[k]] ?? '').trim();
    const type = get('type').toLowerCase() || 'choice';
    const q = { type, text: get('question'), time: get('time'), points: get('points') === '' ? 1 : get('points'), fact: get('fact'), image: get('image'), revealImage: get('reveal') };
    if (['word', 'text', 'open', 'poll'].includes(type)) q.answers = get('correct');
    else {
      q.choices = [get('c1'), get('c2'), get('c3'), get('c4')].filter(Boolean);
      q.correct = get('correct').split('|').map((c) => (/^\d+$/.test(c.trim()) ? Number(c) - 1 : c.trim())); // CSV uses 1-based numbers
    }
    return q;
  });
  return normalizeBank({ title: title || 'Imported quiz', questions });
}

function listBanks() {
  fs.mkdirSync(BANK_DIR, { recursive: true });
  return fs
    .readdirSync(BANK_DIR)
    .filter((f) => f.endsWith('.json'))
    .map((f) => {
      try {
        const b = JSON.parse(fs.readFileSync(path.join(BANK_DIR, f), 'utf8'));
        return { id: f.replace(/\.json$/, ''), title: b.title || f, count: (b.questions || []).length };
      } catch {
        return { id: f.replace(/\.json$/, ''), title: f + ' (invalid JSON)', count: 0 };
      }
    })
    .sort((a, b) => a.title.localeCompare(b.title));
}

function loadBank(id) {
  const file = path.join(BANK_DIR, path.basename(String(id)) + '.json');
  return normalizeBank(JSON.parse(fs.readFileSync(file, 'utf8')));
}

function readRawBank(id) {
  const file = path.join(BANK_DIR, path.basename(String(id)) + '.json');
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

function saveBank(bank, id) {
  const clean = normalizeBank(bank);
  fs.mkdirSync(BANK_DIR, { recursive: true });
  const finalId = slugify(id || clean.title);
  fs.writeFileSync(path.join(BANK_DIR, finalId + '.json'), JSON.stringify(clean, null, 2));
  return { id: finalId, bank: clean };
}

module.exports = { normalizeBank, bankFromCSV, listBanks, loadBank, readRawBank, saveBank, parseCSV, MAX_QUESTIONS };
