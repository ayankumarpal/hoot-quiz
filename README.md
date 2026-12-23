# 🦉 Hoot — a Kahoot-style party quiz

Players scan a QR code, type a name, get a unique player ID and answer on their phones.
The host screen is designed for a **circular projection**: everything sits inside a centred circle, the countdown runs around its rim, and the operator controls live in the corners (which fall off a round screen).

| Page | Who | What |
|---|---|---|
| `/` | Players (phones) | Join with a name → get an ID → answer questions |
| `/host` | Projector | Join QR, questions, reveal, leaderboard, quick facts, word cloud, podium + operator controls |
| `/remote` | Host's phone (optional) | The same controls, so you can run the show from the floor |
| `/editor` | Host | Build or import question banks |

Question types: **2 choices** (incl. True/False), **4 choices**, **single-word answer** (fuzzy match on case/accents/punctuation, several accepted spellings), and **word poll** (no right answer, feeds the word cloud). Per question: time limit, normal/double/no points, an optional quick fact and an optional image URL. Banks hold up to 100 questions (20–50 is the sweet spot).

Scoring is Kahoot-like: a correct answer earns 500–1000 points depending on speed, plus a +100 streak bonus per consecutive correct answer (max +500); double-point questions multiply that.

---

## Run it locally (5 minutes)

Requires Node.js 18+. Run `npm install` again whenever `package.json` changes (the theme update added bundled fonts).

```powershell
cd C:\Users\ayank\workbench\hoot
npm install
$env:ADMIN_PIN="2468"; npm start          # PowerShell
# set ADMIN_PIN=2468 && npm start         # cmd.exe
```

Open `http://localhost:3000/host`, enter the PIN, put the browser in fullscreen (F11 or the Fullscreen button) on the projector output.

When you run it on your laptop the QR code automatically uses your laptop's LAN address, so phones on the **same Wi-Fi** can join. (Some venue/guest Wi-Fi networks block device-to-device traffic — if phones can't connect, use a phone hotspot or host it in the cloud.)

**Try it with fake players:** in a second terminal run `npm run bots` — 50 bots join and answer randomly.

## Running a game

1. `/host` → enter PIN. The default bank loads automatically; switch banks under **Game setup**.
2. Players scan the QR, enter a name, and see their player ID (e.g. `JU2W`). Their name pops up on screen. Phones that drop or refresh rejoin automatically with the same ID and score.
3. Press **Next** (or Space) to step through: question → reveal → leaderboard → next question … → podium. When everyone has answered, the question closes early.
4. At any point jump to **Leaderboard (L)**, **Quick facts (F)**, **Word cloud (W)**, **Podium (P)** or back to the **Join screen (J)**.
5. Click a name in the player list to remove someone; click a word in the word cloud to hide it. **Lock joining** stops late arrivals. **Export results** downloads a CSV.

Controls start **collapsed**, so nothing but the quiz reaches the projector: a faint **Next ▸** button sits in the bottom-right corner, with **⚙** next to it to open the full control pane (**C**), and **👥** in the bottom-left corner opens the player list (**V**). Each pane has a ✕ to collapse it again, **Esc** closes both, and **H** hides even the corner buttons (press H again to get them back). Open/closed state is remembered on that computer. You can also run everything from your phone at `/remote` and keep the projector completely clean.

## Question banks

Banks are JSON files in `data/banks/`. Create them in `/editor`, or import JSON/CSV from the editor or the host's Game setup menu.

CSV columns (see `data/template.csv`):

```
type,question,choice1,choice2,choice3,choice4,correct,time,points,fact
choice,Which planet is known as the Red Planet?,Venus,Mars,Jupiter,Mercury,2,20,1,Iron oxide makes it red
tf,Octopuses have three hearts.,True,False,,,1,15,1,
word,Capital city of Japan?,,,,,Tokyo|Tokio,20,1,
word,Describe tonight in one word,,,,,,30,0,
```

- `correct` for choices is 1–4 (or `1|3` for several right answers); for `word` it's accepted answers separated by `|`; empty = poll.
- `points`: 0 none, 1 normal, 2 double. `time` in seconds (5–240), blank = the bank default.

JSON shape:

```json
{ "title": "My quiz", "defaultTime": 20, "questions": [
  { "type": "choice", "text": "…", "choices": ["A","B","C","D"], "correct": 1, "fact": "…" },
  { "type": "tf", "text": "…", "correct": 0 },
  { "type": "word", "text": "…", "answers": ["Paris"] },
  { "type": "word", "text": "One word for tonight?", "answers": [] }
]}
```

## Themes & event branding

On `/host` (or `/remote`), open **Theme & event** in the controls:

- **Theme**: switches the projector, every phone and the remote instantly. Included:
  - **Anniversary · Burgundy & Gold** (default): deep wine, antique gold, Playfair Display headings
  - **Midnight & Champagne**: navy and champagne, Cormorant Garamond
  - **Emerald & Gold**: emerald green and warm gold, Libre Baskerville
  - **Ivory & Rose Gold (light)**: a light theme with rose-gold accents, Lora
  - **Classic Party (bright)**: the original playful game-show look
- **Event title / subtitle**: e.g. *Raj & Meera · 25 Years* / *Silver Anniversary Quiz*. Shown on the join screen, on phones before joining, and on the final podium.
- **Logo**: leave blank for the theme's default (the elegant themes have none), `none`, a symbol such as `♥` or `💍`, or the name of an image from the editor's image library (e.g. a monogram or the couple's photo).

The choice is saved in `data/settings.json`, so it survives restarts. The elegant themes use calm motion: gentle fades instead of bouncing tiles, and falling gold sparkles instead of a confetti burst on the podium. Fonts are bundled with the app (`@fontsource` packages), so they look right even without internet at the venue.

**Make your own theme:** copy any file in `data/themes/`, rename it (e.g. `data/themes/our-silver.json`), and edit it. It appears in the Theme list the next time the host page is opened.

| Field | Meaning |
|---|---|
| `name`, `description` | Shown in the theme picker |
| `fonts.display` / `fonts.body` | Font names for headings and text. `fonts.files` lists bundled font CSS (`playfair-display/700.css` → `node_modules/@fontsource/playfair-display/700.css`). For any other Google font, add `"google": "family=Great+Vibes&family=Lato:wght@400;700"` (this needs internet). |
| `motion` | `calm` or `lively` |
| `light` | `true` for light backgrounds |
| `ornament` | Small symbol around subtitles, e.g. `✦` |
| `logo` | Default logo for the theme (same options as above) |
| `colors.bg0/bg1/bg2` | Background gradient: centre → middle → edge |
| `colors.glow1/glow2` | Soft colour glows in the background |
| `colors.ink`, `muted` | Main and secondary text colour |
| `colors.accent`, `accentInk` | Highlight colour (timer ring, first place, buttons) and the text on top of it |
| `colors.c0`–`c3` | The four answer tiles (▲ ◆ ● ■) |
| `colors.good`, `bad` | Correct / wrong |
| `colors.panel`, `panelStrong`, `panelDeep` | Card and pill backgrounds |
| `colors.silver`, `bronze` | 2nd and 3rd place podium blocks (1st uses `accent`) |
| `confetti` | Colours of the podium sparkles/confetti |

## Picture questions

Any question type can have a picture. On the projector it sits in the middle of the circle, between the question and the answer tiles.

**Getting your images in**

1. Open `/editor` → **🖼 Images**.
2. Click **Upload a folder** and pick your folder, or drag the folder or files onto the box. JPG, PNG, GIF and WebP all work. Big phone photos are shrunk to 1600 px in the browser before upload, so a 5 MB photo becomes roughly 150–300 KB. iPhone HEIC photos only convert in Safari; elsewhere, export them as JPG first.
3. Either tick images and press **Make questions from selected**, which adds one question per picture in folder order so you only fill in the text and answers, or click the **+ Picture** slot on any question and choose one. You can also drop an image file straight onto a question card.

**Per-question picture options**

| Option | What it does | Example in *Picture Round* |
|---|---|---|
| Picture | Shown with the question | all questions |
| Reveal picture | Swaps in when the answer is revealed: great for close-ups, before/after, "where is this?" | Q1: close-up of a pizza → the whole pizza |
| Also show on phones (on by default) | Untick to keep the picture on the big screen only, so players must look up | Q2: counting stars |

During a question, press **Z** (or click the picture) on the host screen to blow it up to fill the circle; press Z again to go back. On phones, players tap the picture to see it full screen.

The included **Picture Round** bank (`data/banks/picture-round.json`) demonstrates each pattern: close-up → reveal, count the objects (big screen only), read a chart, identify a flag, true/false on a shape, odd one out (double points), and a picture poll that ends in a word cloud.

**CSV with pictures:** upload the images first, then add `image` and `reveal_image` columns that hold the file names as shown in the library:

```
type,question,choice1,choice2,choice3,choice4,correct,time,points,fact,image,reveal_image
choice,Which country's flag is this?,South Korea,Bangladesh,Japan,Palau,3,15,1,,mystery-flag.jpg,
word,Guess the close-up! What food is this?,,,,,pizza|pepperoni pizza,25,1,,pizza-closeup.jpg,pizza-full.jpg
```

Uploaded file names are tidied (`My Photo 01.JPG` → `my-photo-01.jpg`); the library shows the final name. Saving a bank that points to a missing image gives an error naming the question. An image a bank still uses can't be deleted without confirming.

Images live in `data/media/`. When you move Hoot to a server, copy `data/banks/` **and** `data/media/` together.

## Configuration

| Variable | Default | Purpose |
|---|---|---|
| `ADMIN_PIN` | `1234` | Unlocks host, remote, editor and export. **Set this.** |
| `PORT` | `3000` | Listening port |
| `PUBLIC_URL` | auto | URL the QR code points to, e.g. `https://quiz.example.com` (on Render this is detected automatically) |
| `MAX_PLAYERS` | `200` | Join cap |
| `BLOCKED_WORDS` | built-in list | Comma list filtered from names and word-cloud answers |
| `DATA_DIR` | `./data` | Where banks, images, themes and settings are stored (point it at a persistent disk in the cloud) |

---

## Hosting

**Step-by-step guide: [DEPLOY.md](DEPLOY.md)** (GitHub + AWS Lightsail, with a one-command setup script in `deploy/`).

Hoot is **one Node.js process with WebSockets (Socket.IO)** and keeps the live game in memory. That decides where it can run:

- Run **one instance only** (no auto-scaling to 2+). 50 players is a tiny load — the smallest instance size is plenty.
- The host must allow long-lived WebSocket connections.
- Question banks (`data/banks/`) and images (`data/media/`) are saved on disk. On container platforms with throwaway disks, commit both folders to the repo, or mount a persistent volume at `/app/data`, so they survive redeploys.

### Deploy to Render (recommended): a public https link, no Wi-Fi needed

The repo includes `render.yaml`, which sets everything up: an always-on Starter instance ($7/month), a 1 GB disk ($0.25/month) for your banks, images and settings, and a health check. After the party you can **suspend** the service in Render so it stops billing.

1. **Put the code on GitHub.** Create a free account at github.com → **New repository** (e.g. `hoot-quiz`, private is fine) → *uploading an existing file*. Drag in everything from this folder **except `node_modules`** (keep the `data`, `public`, `src` and `scripts` folders plus `server.js`, `package.json`, `package-lock.json`, `render.yaml`, `Dockerfile`) → **Commit changes**.
2. **Create the service.** Sign in at render.com with GitHub → **New → Blueprint** → choose the repo. When asked for `ADMIN_PIN`, enter something long (8+ digits or a passphrase). Add a card for the Starter plan → **Apply**. The first build takes a few minutes.
3. **Open it.** Your site is `https://hoot-quiz.onrender.com` (or a similar name Render shows). Open `/host` on the projector laptop and sign in with your PIN. The QR code automatically points to the https address, so guests can join on mobile data from anywhere.
4. **Add your own pictures and questions on the live site** via `https://…/editor`. They're saved on the Render disk and survive restarts and redeploys.

Notes
- The banks, images and themes in the repo are copied to the disk on first start only. Later changes made through the live editor are never overwritten by a redeploy. To push an updated bank from your PC, use **Import JSON/CSV** in the live editor.
- The server refuses to start in the cloud without `ADMIN_PIN`. Eight wrong PINs from one address lock that address out for 15 minutes.
- Optional: in Render → Settings → Custom Domains you can use your own address (e.g. `quiz.yourname.com`).
- The free plan works for a quick test, but it sleeps after 15 idle minutes, has no disk (uploaded images vanish on restart) and can restart at any time. Don't use it for the party itself.

### About AWS Amplify

Amplify Hosting serves static sites and SSR apps; it doesn't run a long-lived WebSocket server, so it can't host Hoot as-is. Making it work on Amplify would mean re-architecting the realtime layer onto AppSync subscriptions or API Gateway WebSockets + Lambda + DynamoDB — doable, but a lot more moving parts for a party game. AWS App Runner is also out: it doesn't support WebSockets and stopped accepting new customers in April 2026.

### Recommended options

| Option | Effort | Cost (approx.) | Notes |
|---|---|---|---|
| **Your laptop on the venue Wi-Fi** | none | free | Works out of the box; QR uses your LAN IP. Needs a Wi-Fi that allows device-to-device traffic. |
| **AWS Lightsail instance** | low | a few $/month | Simplest AWS route. One small Linux VM + Node + Caddy for HTTPS. |
| **AWS Elastic Beanstalk (Node.js)** | low–medium | small instance + load balancer | Upload a zip; the Application Load Balancer supports WebSockets. Set instance count min=max=1. |
| **Render** (see above) | lowest | ~$7/month, suspend after | `render.yaml` included. Railway and Fly.io also work with the Dockerfile; set `DATA_DIR` to a mounted volume. |

#### Lightsail (recommended for AWS)

1. Create a Lightsail instance (Ubuntu, smallest plan) and open ports 80 and 443 in its firewall. Attach a static IP and point a DNS name at it (e.g. `quiz.example.com`).
2. On the instance:
   ```bash
   curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash - && sudo apt-get install -y nodejs caddy git
   git clone <your repo> hoot && cd hoot && npm ci --omit=dev
   sudo npm i -g pm2
   ADMIN_PIN=2468 PUBLIC_URL=https://quiz.example.com pm2 start server.js --name hoot && pm2 save && pm2 startup
   ```
3. `/etc/caddy/Caddyfile`:
   ```
   quiz.example.com {
     reverse_proxy localhost:3000
   }
   ```
   then `sudo systemctl reload caddy`. Caddy fetches HTTPS certificates automatically and proxies WebSockets.

#### Elastic Beanstalk

Zip the folder (without `node_modules`), create a Node.js environment, set `ADMIN_PIN` and `PUBLIC_URL` as environment properties, and set the capacity to a single instance (or min=max=1 behind the load balancer). If you ever run more than one instance you'd need sticky sessions plus a Socket.IO Redis adapter and shared game state — not worth it at this size.

#### Docker anywhere

```bash
docker build -t hoot .
docker run -p 3000:3000 -e ADMIN_PIN=2468 -e PUBLIC_URL=https://quiz.example.com -v $(pwd)/data:/app/data hoot
```

## Project layout

```
server.js            Express + Socket.IO server, admin API, QR endpoint
src/game.js          Game engine: phases, timer, scoring, stats, word counts
src/bank.js          Bank validation, CSV import, load/save
src/media.js         Image library: upload checks, naming, /media URLs
src/themes.js        Theme files, saved event settings, logo handling
src/paths.js         DATA_DIR handling + first-start copy of bundled data
render.yaml          One-click Render deployment (Blueprint)
public/host.html     Projector view (+ css/host.css, js/host.js)
public/remote.html   Phone remote (reuses host.js)
public/index.html    Player page (+ css/play.css, js/play.js)
public/editor.html   Question editor
data/banks/          Question banks (JSON)
data/media/          Uploaded images
data/themes/         Theme definitions (JSON)
data/settings.json   Current theme + event title (created when you change them)
scripts/bots.js      Load-test bots
```
