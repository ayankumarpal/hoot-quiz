// Hoot — a self-hosted, Kahoot-style party quiz.
// One Node process serves the projector screen (/host), phones (/), the editor (/editor) and Socket.IO.
const path = require('path');
const os = require('os');
const http = require('http');
const crypto = require('crypto');
const express = require('express');
const { Server } = require('socket.io');
const QRCode = require('qrcode');
const { Game } = require('./src/game');
const banks = require('./src/bank');
const media = require('./src/media');
const themes = require('./src/themes');

const PORT = Number(process.env.PORT || 3000);
const ADMIN_PIN = String(process.env.ADMIN_PIN || '1234');
const PUBLIC_URL = (process.env.PUBLIC_URL || process.env.RENDER_EXTERNAL_URL || '').replace(/\/$/, '');

const IN_CLOUD = !!(process.env.RENDER || process.env.FLY_APP_NAME || process.env.RAILWAY_ENVIRONMENT || process.env.NODE_ENV === 'production');
if (!process.env.ADMIN_PIN) {
  if (IN_CLOUD) { console.error('✖  ADMIN_PIN is not set. Set it in your host\'s environment settings — refusing to start with the default PIN on the internet.'); process.exit(1); }
  console.warn('⚠  ADMIN_PIN not set — using default "1234". Set ADMIN_PIN before hosting publicly.');
}

const app = express();
const server = http.createServer(app);
const io = new Server(server, { pingInterval: 10000, pingTimeout: 8000, maxHttpBufferSize: 2e6 });
const game = new Game();

// Theme + event branding, persisted in data/settings.json.
let settings = themes.loadSettings();
function applySettings(next) {
  settings = next;
  const theme = themes.loadTheme(settings.themeId);
  game.setLook({
    theme,
    event: { title: settings.eventTitle, subtitle: settings.eventSubtitle, logo: themes.resolveLogo(settings.logo, theme) },
    settings,
  }, themes.listThemes());
}
applySettings(settings);

// Load the first bank on boot so the lobby is ready to go.
try {
  const first = banks.listBanks()[0];
  if (first) game.setBank(banks.loadBank(first.id), first.id);
} catch (e) { console.warn('Could not load default bank:', e.message); }

app.disable('x-powered-by');
app.set('trust proxy', 1); // one proxy hop (Render/Fly/Caddy): real client IP + https, not spoofable via X-Forwarded-For
app.use(express.json({ limit: '2mb' }));
app.use(express.static(path.join(__dirname, 'public'), { extensions: ['html'], maxAge: 0 } /* always revalidate, so updates show without a hard refresh */));
// Fonts are bundled (npm @fontsource/*) so themes look right even without internet at the venue.
app.use('/fonts', express.static(path.join(__dirname, 'node_modules', '@fontsource'), { maxAge: '7d' }));
app.use('/media', express.static(media.MEDIA_DIR, { maxAge: '1h', fallthrough: false, setHeaders: (res) => res.setHeader('X-Content-Type-Options', 'nosniff') }));
app.get('/api/look', (_req, res) => res.json(game.look));
app.get('/healthz', (_req, res) => res.json({ ok: true, players: game.players.size, phase: game.phase }));

// --- join URL + QR -------------------------------------------------------
function lanAddress() {
  for (const list of Object.values(os.networkInterfaces())) {
    for (const i of list || []) if (i.family === 'IPv4' && !i.internal) return i.address;
  }
  return null;
}
function joinUrl(req) {
  if (PUBLIC_URL) return PUBLIC_URL + '/';
  const proto = (req.headers['x-forwarded-proto'] || req.protocol || 'http').split(',')[0];
  let host = req.headers['x-forwarded-host'] || req.headers.host || `localhost:${PORT}`;
  // Phones can't reach "localhost" — swap in this machine's LAN IP when running locally.
  if (/^(localhost|127\.0\.0\.1|\[::1\])(:|$)/.test(host)) {
    const ip = lanAddress();
    if (ip) host = host.replace(/^(localhost|127\.0\.0\.1|\[::1\])/, ip);
  }
  return `${proto}://${host}/`;
}
app.get('/api/join-info', async (req, res) => {
  const url = joinUrl(req);
  const svg = await QRCode.toString(url, { type: 'svg', margin: 1, errorCorrectionLevel: 'M', color: { dark: '#0b0b1a', light: '#ffffff' } });
  res.json({ url, display: url.replace(/^https?:\/\//, '').replace(/\/$/, ''), svg });
});

// --- admin REST (editor + export) -----------------------------------------
// Brute-force protection: 8 wrong PINs from one address in 15 minutes locks that address out for 15 minutes.
const pinFails = new Map(); // ip -> { n, first, until }
function pinCheck(ip, pin) {
  const now = Date.now();
  const f = pinFails.get(ip) || { n: 0, first: now, until: 0 };
  if (f.until > now) return { ok: false, error: `Too many wrong PINs — try again in ${Math.ceil((f.until - now) / 60000)} min` };
  if (safeEqual(pin, ADMIN_PIN)) { pinFails.delete(ip); return { ok: true }; }
  if (now - f.first > 15 * 60000) { f.n = 0; f.first = now; }
  f.n += 1;
  if (f.n >= 8) f.until = now + 15 * 60000;
  pinFails.set(ip, f);
  return { ok: false, error: 'Wrong admin PIN' };
}
function requirePin(req, res, next) {
  const r = pinCheck(req.ip, req.headers['x-admin-pin'] || req.query.pin);
  if (!r.ok) return res.status(401).json({ error: r.error });
  next();
}
function safeEqual(a, b) {
  const x = Buffer.from(String(a || '')), y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}
app.get('/api/banks', requirePin, (_req, res) => res.json(banks.listBanks()));
app.get('/api/banks/:id', requirePin, (req, res) => {
  try { res.json(banks.readRawBank(req.params.id)); } catch { res.status(404).json({ error: 'Not found' }); }
});
app.post('/api/banks', requirePin, (req, res) => {
  try {
    const { bank, id, csv, title } = req.body || {};
    const saved = csv ? banks.saveBank(banks.bankFromCSV(csv, title), id || title) : banks.saveBank(bank, id);
    res.json({ id: saved.id, count: saved.bank.questions.length });
  } catch (e) { res.status(400).json({ error: e.message }); }
});
app.post('/api/validate', requirePin, (req, res) => {
  try {
    const b = req.body.csv ? banks.bankFromCSV(req.body.csv, req.body.title) : banks.normalizeBank(req.body.bank);
    res.json({ ok: true, bank: b });
  } catch (e) { res.status(400).json({ error: e.message }); }
});
// Image library. Upload body = raw image bytes, name in ?name=
app.get('/api/media', requirePin, (_req, res) => res.json(media.list()));
app.post('/api/media', requirePin, express.raw({ type: () => true, limit: '9mb' }), (req, res) => {
  try { const r = media.save(req.body, req.query.name); res.json({ ...r, url: media.resolve(r.name) }); }
  catch (e) { res.status(400).json({ error: e.message }); }
});
app.delete('/api/media/:name', requirePin, (req, res) => {
  const name = req.params.name;
  const used = banks.listBanks().filter((b) => { try { return JSON.stringify(banks.readRawBank(b.id)).includes(`"${name}"`); } catch { return false; } });
  if (used.length && req.query.force !== '1') return res.status(409).json({ error: `Used by: ${used.map((b) => b.title).join(', ')}`, used });
  media.remove(name); res.json({ ok: true });
});
app.get('/api/results.csv', requirePin, (_req, res) => {
  res.setHeader('Content-Type', 'text/csv');
  res.setHeader('Content-Disposition', `attachment; filename="hoot-results-${new Date().toISOString().slice(0, 10)}.csv"`);
  res.send(game.resultsCSV());
});

// --- sockets ---------------------------------------------------------------
const playerSockets = new Map(); // socket.id -> { playerId, lastSent }

function pushAll() {
  io.to('hosts').emit('host:state', game.hostView());
  for (const [sid, info] of playerSockets) {
    const s = io.sockets.sockets.get(sid);
    if (!s) { playerSockets.delete(sid); continue; }
    const view = game.playerView(info.playerId);
    const { serverNow, ...comparable } = view;
    const key = JSON.stringify(comparable);
    if (key !== info.lastSent) { info.lastSent = key; s.emit('player:state', view); }
  }
}
game.on('update', pushAll);
game.on('kicked', (id) => {
  for (const [sid, info] of playerSockets) {
    if (info.playerId === id) io.sockets.sockets.get(sid)?.emit('player:kicked');
  }
});

// Basic rate limit per socket so a stuck phone can't flood the server.
function limiter(socket, max = 20, windowMs = 5000) {
  let hits = [];
  return () => { const now = Date.now(); hits = hits.filter((t) => now - t < windowMs); hits.push(now); return hits.length <= max; };
}

io.on('connection', (socket) => {
  const ok = limiter(socket);

  // Players
  socket.on('player:join', ({ name, token } = {}, ack = () => {}) => {
    if (!ok()) return ack({ error: 'Slow down a little' });
    try {
      const { player } = game.join(name, token);
      for (const [sid, info] of playerSockets) if (info.playerId === player.id && sid !== socket.id) playerSockets.delete(sid);
      playerSockets.set(socket.id, { playerId: player.id, lastSent: null });
      socket.data.playerId = player.id;
      ack({ id: player.id, name: player.name, token: player.token });
      const view = game.playerView(player.id);
      playerSockets.get(socket.id).lastSent = JSON.stringify({ ...view, serverNow: undefined });
      socket.emit('player:state', view);
    } catch (e) { ack({ error: e.message, tokenInvalid: !!token }); }
  });
  socket.on('player:answer', ({ qIndex, answer } = {}, ack = () => {}) => {
    if (!ok()) return ack({ error: 'Slow down a little' });
    try { game.submitAnswer(socket.data.playerId, qIndex, answer); ack({ ok: true }); }
    catch (e) { ack({ error: e.message }); }
  });
  socket.on('player:leave', () => {
    if (socket.data.playerId) game.kick(socket.data.playerId);
  });

  // Host / remote
  socket.on('host:auth', ({ pin } = {}, ack = () => {}) => {
    if (!ok()) return ack({ error: 'Too many attempts' });
    const xff = String(socket.handshake.headers['x-forwarded-for'] || '').split(',').map((x) => x.trim()).filter(Boolean);
    const ip = xff.length ? xff[xff.length - 1] : socket.handshake.address; // the address our proxy saw
    const r = pinCheck(ip, pin);
    if (!r.ok) return ack({ error: r.error });
    socket.data.host = true;
    applySettings(settings); // re-read theme files so edits show up on refresh
    socket.join('hosts');
    ack({ ok: true, banks: banks.listBanks() });
    socket.emit('host:state', game.hostView());
  });
  socket.on('host:action', (msg = {}, ack = () => {}) => {
    if (!socket.data.host) return ack({ error: 'Not authorised' });
    try {
      switch (msg.type) {
        case 'next': game.next(); break;
        case 'reveal': game.reveal(); break;
        case 'goto': game.startQuestion(Number(msg.index)); break;
        case 'show': game.show(msg.view); break;
        case 'restart': game.reset(false); break; // same players, scores cleared
        case 'newSession': game.reset(true); break; // everyone out, new PIN
        case 'kick': game.kick(msg.id); break;
        case 'lock': game.locked = !!msg.locked; game.changed(); break;
        case 'hideWord': game.hiddenWords.add(msg.norm); game.changed(); break;
        case 'loadBank': game.setBank(banks.loadBank(msg.id), msg.id); break;
        case 'importBank': {
          const saved = msg.csv ? banks.saveBank(banks.bankFromCSV(msg.csv, msg.title), msg.title) : banks.saveBank(msg.bank);
          game.setBank(saved.bank, saved.id);
          return ack({ ok: true, banks: banks.listBanks() });
        }
        case 'setLook': applySettings(themes.saveSettings({ ...settings, ...msg.settings })); break;
        case 'listBanks': return ack({ ok: true, banks: banks.listBanks() });
        default: throw new Error('Unknown action');
      }
      ack({ ok: true });
    } catch (e) { ack({ error: e.message }); }
  });

  socket.on('disconnect', () => {
    const info = playerSockets.get(socket.id);
    playerSockets.delete(socket.id);
    if (info && ![...playerSockets.values()].some((x) => x.playerId === info.playerId)) game.setConnected(info.playerId, false);
  });
});

server.listen(PORT, () => {
  const ip = lanAddress();
  console.log(`\n🦉 Hoot is running`);
  console.log(`   Projector / host : http://localhost:${PORT}/host`);
  console.log(`   Phone remote     : http://localhost:${PORT}/remote`);
  console.log(`   Question editor  : http://localhost:${PORT}/editor`);
  console.log(`   Players join at  : ${PUBLIC_URL || (ip ? `http://${ip}:${PORT}` : `http://localhost:${PORT}`)}\n`);
});
