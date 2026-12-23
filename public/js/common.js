// Shared helpers for host, remote and player pages.
window.Hoot = (() => {
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
  const SHAPES = ['▲', '◆', '●', '■'];
  const COLORS = ['c0', 'c1', 'c2', 'c3'];

  // Server/client clock offset so countdowns agree across devices.
  let offset = 0;
  const syncClock = (serverNow) => { if (serverNow) offset = serverNow - Date.now(); };
  const now = () => Date.now() + offset;

  const store = {
    get(k) { try { return localStorage.getItem(k); } catch { return null; } },
    set(k, v) { try { localStorage.setItem(k, v); } catch {} },
    del(k) { try { localStorage.removeItem(k); } catch {} },
  };

  // Tiny WebAudio blips — no audio files needed.
  let ctx = null, muted = false;
  function beep(freq = 660, dur = 0.12, type = 'sine', vol = 0.15) {
    if (muted) return;
    try {
      ctx = ctx || new (window.AudioContext || window.webkitAudioContext)();
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.type = type; o.frequency.value = freq;
      g.gain.setValueAtTime(vol, ctx.currentTime);
      g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + dur);
      o.connect(g).connect(ctx.destination);
      o.start(); o.stop(ctx.currentTime + dur);
    } catch {}
  }
  const chime = () => { beep(523, 0.15); setTimeout(() => beep(659, 0.15), 120); setTimeout(() => beep(784, 0.3), 240); };
  const setMuted = (m) => { muted = m; };

  // Show a visible placeholder instead of a silent broken image.
  function missing(img) {
    const d = document.createElement('div');
    d.className = 'img-missing';
    d.textContent = 'Image not found: ' + decodeURIComponent((img.getAttribute('src') || '').replace(/^\/media\//, ''));
    img.replaceWith(d);
    console.warn('Hoot: image failed to load', img.src);
  }

  // ---- Themes: colours become CSS variables, fonts load from Google Fonts, motion/light toggle body classes.
  const kebab = (k) => k.replace(/[A-Z]/g, (m) => '-' + m.toLowerCase());
  let lastLookKey = '';
  function applyLook(look, persist = true) {
    if (!look || !look.theme) return;
    const key = JSON.stringify(look);
    if (key === lastLookKey) return;
    lastLookKey = key;
    const t = look.theme, root = document.documentElement.style;
    for (const [k, v] of Object.entries(t.colors || {})) root.setProperty('--' + kebab(k), v);
    if (t.colors?.accent) root.setProperty('--gold', t.colors.accent);
    const f = t.fonts || {};
    const fallback = f.serif ? "Georgia, 'Times New Roman', serif" : "system-ui, -apple-system, 'Segoe UI', sans-serif";
    if (f.display) root.setProperty('--display', `'${f.display}', ${fallback}`);
    if (f.body) root.setProperty('--body', `'${f.body}', system-ui, -apple-system, 'Segoe UI', sans-serif`);
    // Font files: bundled ones ("playfair-display/700.css" → /fonts/...), or a Google Fonts query in "google".
    const hrefs = (f.files || []).map((x) => '/fonts/' + x);
    if (f.google) hrefs.push(`https://fonts.googleapis.com/css2?${f.google}&display=swap`);
    for (const href of hrefs) {
      if (document.querySelector(`link[data-font="${href}"]`)) continue;
      const link = document.createElement('link'); link.rel = 'stylesheet'; link.href = href; link.dataset.font = href; document.head.appendChild(link);
    }
    document.documentElement.classList.toggle('calm', t.motion === 'calm');
    document.documentElement.classList.toggle('light', !!t.light);
    const meta = document.querySelector('meta[name=theme-color]');
    if (meta && t.colors?.bg1) meta.content = t.colors.bg1;
    if (persist) store.set('hoot.look', key);
    document.dispatchEvent(new CustomEvent('hoot:look', { detail: look }));
  }
  // Apply the last-seen theme immediately so pages don't flash the default colours.
  try { const saved = JSON.parse(localStorage.getItem('hoot.look') || 'null'); if (saved) applyLook(saved, false); } catch {}

  function logoHtml(look, cls = 'logo') {
    const l = look?.event?.logo;
    if (!l) return '';
    return l.type === 'image' ? `<img class="${cls}" src="${esc(l.url)}" alt="">` : `<span class="${cls} logo-text">${esc(l.text)}</span>`;
  }

  return { applyLook, logoHtml, missing, esc, $, $$, SHAPES, COLORS, syncClock, now, store, beep, chime, setMuted };
})();
