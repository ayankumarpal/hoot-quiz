// Where Hoot keeps its editable data (banks, images, themes, settings).
// Locally that's ./data. In the cloud, set DATA_DIR to a persistent disk (e.g. /var/data on Render);
// on first start the bundled examples are copied there, without ever overwriting your own files.
const fs = require('fs');
const path = require('path');

const BUNDLED = path.join(__dirname, '..', 'data');
const DATA_DIR = path.resolve(process.env.DATA_DIR || BUNDLED);

function seed(sub) {
  const from = path.join(BUNDLED, sub), to = path.join(DATA_DIR, sub);
  fs.mkdirSync(to, { recursive: true });
  if (from === to || !fs.existsSync(from)) return;
  for (const f of fs.readdirSync(from)) {
    const dest = path.join(to, f);
    if (!fs.existsSync(dest) && fs.statSync(path.join(from, f)).isFile()) fs.copyFileSync(path.join(from, f), dest);
  }
}
['banks', 'media', 'themes'].forEach(seed);

module.exports = { DATA_DIR, dir: (sub) => path.join(DATA_DIR, sub) };
