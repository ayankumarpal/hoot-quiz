// Visual themes (data/themes/*.json) and the saved look-and-feel settings (data/settings.json).
const fs = require('fs');
const path = require('path');
const media = require('./media');

const paths = require('./paths');
const THEME_DIR = paths.dir('themes');
const SETTINGS_FILE = path.join(paths.DATA_DIR, 'settings.json');
const DEFAULT_THEME = 'anniversary-burgundy';

function listThemes() {
  fs.mkdirSync(THEME_DIR, { recursive: true });
  return fs.readdirSync(THEME_DIR).filter((f) => f.endsWith('.json')).map((f) => {
    try { const t = JSON.parse(fs.readFileSync(path.join(THEME_DIR, f), 'utf8')); return { id: f.replace(/\.json$/, ''), name: t.name || f, description: t.description || '' }; }
    catch { return null; }
  }).filter(Boolean).sort((a, b) => a.name.localeCompare(b.name));
}

// Re-read on every call so edits to a theme file show up after a page refresh, no restart needed.
function loadTheme(id) {
  const file = path.join(THEME_DIR, path.basename(String(id || DEFAULT_THEME)) + '.json');
  try {
    const t = JSON.parse(fs.readFileSync(file, 'utf8'));
    t.id = path.basename(file, '.json');
    return t;
  } catch {
    if (id !== DEFAULT_THEME) return loadTheme(DEFAULT_THEME);
    return { id: 'fallback', name: 'Fallback', colors: {}, fonts: {}, motion: 'calm' };
  }
}

const DEFAULTS = { themeId: DEFAULT_THEME, eventTitle: '', eventSubtitle: '', logo: '' };
function loadSettings() {
  try { return { ...DEFAULTS, ...JSON.parse(fs.readFileSync(SETTINGS_FILE, 'utf8')) }; } catch { return { ...DEFAULTS }; }
}
function saveSettings(s) {
  const clean = {
    themeId: path.basename(String(s.themeId || DEFAULT_THEME)),
    eventTitle: String(s.eventTitle || '').trim().slice(0, 60),
    eventSubtitle: String(s.eventSubtitle || '').trim().slice(0, 80),
    logo: String(s.logo || '').trim().slice(0, 120),
  };
  fs.writeFileSync(SETTINGS_FILE, JSON.stringify(clean, null, 2));
  return clean;
}

// logo setting: "" = theme default, "none" = no logo, an image file from the library, a /path, or short text/emoji.
function resolveLogo(setting, theme) {
  const v = setting === '' ? theme.logo || '' : setting;
  if (!v || v === 'none') return null;
  if (/^\//.test(v) || /^https?:\/\//i.test(v)) return { type: 'image', url: v };
  if (/\.(jpe?g|png|gif|webp)$/i.test(v)) return media.exists(v) ? { type: 'image', url: media.resolve(v) } : null;
  return { type: 'text', text: v.slice(0, 4) };
}

module.exports = { listThemes, loadTheme, loadSettings, saveSettings, resolveLogo };
