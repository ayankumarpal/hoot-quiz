// Image library: files live in data/media and are served at /media/<file>.
const fs = require('fs');
const path = require('path');

const MEDIA_DIR = require('./paths').dir('media');
const MAX_BYTES = 8 * 1024 * 1024;
const TYPES = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp' };

fs.mkdirSync(MEDIA_DIR, { recursive: true });

// Check the file really is the image type its name claims (blocks renamed HTML/SVG etc).
function sniff(buf) {
  if (buf.length < 12) return null;
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpg';
  if (buf.slice(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png';
  if (buf.slice(0, 4).toString('ascii') === 'GIF8') return 'gif';
  if (buf.slice(0, 4).toString('ascii') === 'RIFF' && buf.slice(8, 12).toString('ascii') === 'WEBP') return 'webp';
  return null;
}

function cleanName(name, ext) {
  const base = path.basename(String(name || 'image')).replace(/\.[^.]*$/, '')
    .normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'image';
  return `${base}.${ext}`;
}

function save(buf, originalName) {
  if (!buf || !buf.length) throw new Error('Empty file');
  if (buf.length > MAX_BYTES) throw new Error('Image is larger than 8 MB');
  const kind = sniff(buf);
  if (!kind) throw new Error('Not a JPG, PNG, GIF or WebP image');
  let name = cleanName(originalName, kind === 'jpg' ? 'jpg' : kind);
  // Same name + same bytes = reuse; same name + different bytes = add a suffix.
  let n = 2;
  while (fs.existsSync(path.join(MEDIA_DIR, name))) {
    if (fs.readFileSync(path.join(MEDIA_DIR, name)).equals(buf)) return { name, reused: true };
    name = name.replace(/(-\d+)?\.(\w+)$/, `-${n++}.$2`);
  }
  fs.writeFileSync(path.join(MEDIA_DIR, name), buf);
  return { name, reused: false };
}

function list() {
  return fs.readdirSync(MEDIA_DIR)
    .filter((f) => TYPES[f.split('.').pop().toLowerCase()])
    .map((f) => { const st = fs.statSync(path.join(MEDIA_DIR, f)); return { name: f, url: '/media/' + encodeURIComponent(f), bytes: st.size, mtime: st.mtimeMs }; })
    .sort((a, b) => b.mtime - a.mtime);
}

function remove(name) {
  const file = path.join(MEDIA_DIR, path.basename(String(name)));
  if (fs.existsSync(file)) fs.unlinkSync(file);
}

function exists(name) {
  return fs.existsSync(path.join(MEDIA_DIR, path.basename(String(name))));
}

// A question's image can be a library file name ("cat.jpg"), "/media/cat.jpg" or a full https URL.
function resolve(image) {
  if (!image) return '';
  const s = String(image).trim();
  if (/^https?:\/\//i.test(s)) return s;
  return '/media/' + encodeURIComponent(path.basename(s.replace(/^\/?media\//, '')));
}

module.exports = { MEDIA_DIR, save, list, remove, exists, resolve };
