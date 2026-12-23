# Putting Hoot online: GitHub + AWS

Result: a permanent **https** link (e.g. `https://3-91-20-14.sslip.io`) that guests open from any phone, on mobile data or any Wi-Fi. Nothing runs on your laptop except the browser showing the projector screen.

Time: about 40 minutes the first time. Cost: one small AWS Lightsail server (Lightsail shows the monthly price when you pick the plan; delete it after the party to stop paying).

> **Why not AWS Amplify?** Amplify Hosting runs websites and short-lived server functions. Hoot needs a server that stays running and keeps a live connection open to every phone for the whole game, which Amplify can't do. (AWS App Runner can't either, and it no longer accepts new customers.) Lightsail is AWS's simple "always-on server" product, so it fits.

---

## Part 1: Put the code on GitHub (≈15 min)

1. Go to **github.com** and sign up (free), or sign in.
2. Click **+** (top right) → **New repository**.
   - **Repository name:** `hoot-quiz`
   - **Public** (needed for the one-line setup in Part 2). The repo contains no passwords: your admin PIN is entered on the server, never stored on GitHub. *(The quiz questions and answers will be visible to anyone who finds the repo; if that worries you, see "Private repo" at the end.)*
   - Leave "Add a README" **unticked**.
   - Click **Create repository**.
3. On the new, empty repository page, click the link **uploading an existing file**.
4. In Windows File Explorer, open `C:\Users\ayank\workbench\hoot`.
   - Press **Ctrl+A** to select everything, then **Ctrl+click** these to *deselect* them:
     - `node_modules` (large; the server downloads it itself)
     - `Claude outputs` (screenshots, not needed)
   - Drag the selection into the GitHub page's upload box.
5. Wait until every file has finished uploading (the list stops growing; about 60 files).
6. At the bottom, click **Commit changes**.
7. Check: the repository page now shows folders `data`, `deploy`, `public`, `scripts`, `src` and files such as `server.js` and `package.json`. Open the `deploy` folder: you should see `lightsail-setup.sh`.

Note your GitHub username. You need it in Part 2.

---

## Part 2: Create the server on AWS Lightsail (≈20 min)

1. Sign in to the **AWS Console** (console.aws.amazon.com), type **Lightsail** in the search bar, and open it.
2. Click **Create instance**.
   - **Region:** one near the party (e.g. *Virginia, us-east-1*).
   - **Platform:** Linux/Unix → **Blueprint:** *OS Only* → **Ubuntu 24.04 LTS**.
   - **Plan:** choose a **dual-stack** plan (with a public IPv4 address, *not* "IPv6-only"); the smallest is plenty for 50 players.
   - **Name:** `hoot` → **Create instance**. Wait until it shows **Running** (about a minute).
3. **Give it a fixed address** (important: your https link is built from it).
   - Open the instance → **Networking** tab → **Attach static IP** (or *Create static IP*) → attach it to `hoot`.
4. **Open the HTTPS port.** On the same **Networking** tab, under *IPv4 Firewall*, click **Add rule** → Application **HTTPS** (port 443) → **Create**. You should now see SSH (22), HTTP (80) and HTTPS (443).
5. **Run the setup.** Go to the **Connect** tab → **Connect using SSH**. A black terminal window opens in your browser.
   Paste this single line (Ctrl+V or Ctrl+Shift+V; if neither works, use the terminal window's clipboard button), after replacing **YOUR-GITHUB-NAME** (twice) and **YOUR-PIN** (8+ characters, your admin PIN for the host screen):

   ```
   curl -fsSL https://raw.githubusercontent.com/YOUR-GITHUB-NAME/hoot-quiz/main/deploy/lightsail-setup.sh | sudo bash -s -- https://github.com/YOUR-GITHUB-NAME/hoot-quiz.git YOUR-PIN
   ```

   Press **Enter**. It installs everything and takes about 3–5 minutes. It ends with:

   ```
   ▶ Done! 🎉
     Players:   https://3-91-20-14.sslip.io
     Projector: https://3-91-20-14.sslip.io/host
     Editor:    https://3-91-20-14.sslip.io/editor
   ```

   (Your numbers will differ. They're your static IP with dashes.)

6. Open the **Projector** link on your laptop. The very first visit can take ~30 seconds while the free HTTPS certificate is issued. Enter your PIN.

---

## Part 3: Test before the party (≈5 min)

1. On the host screen, open **⚙ → Theme & event**: set the event title, check the theme. Under **Game setup**, pick *20 Years Together · Anniversary Quiz*.
2. Turn **Wi-Fi off** on your phone (mobile data only) and scan the QR code. You should be able to join.
3. Press **Next** and answer a question or two. Then **⚙ → Game setup → Restart** to reset scores.
4. Upload your own pictures and edit "About the Couple" at the **Editor** link. Everything is saved on the server.

On the night, open the Projector link on the laptop connected to the projector, press **F11** for fullscreen, and keep the panes collapsed. Only the small Next button remains, or press **H** to hide even that.

---

## Later: updating, changing the PIN, cleaning up

**Update the app** (after I change something):
1. On GitHub, open your repository → **Add file → Upload files**, drag in the changed files *with their folders* (e.g. drag the whole `public` folder), then **Commit changes**.
2. In the Lightsail browser terminal, run:
   ```
   sudo bash /opt/hoot/deploy/update.sh
   ```
   Your question banks, pictures and settings are kept. They live on the server in `/var/lib/hoot`, separate from the code.

**Change the admin PIN:** in the terminal run `sudo nano /etc/hoot.env`, edit the `ADMIN_PIN=` line, press Ctrl+O, Enter, Ctrl+X, then `sudo systemctl restart hoot`.

**Use your own domain (optional):** add a DNS **A record** for e.g. `quiz.yourname.com` pointing to the static IP, then rerun the Part 2 setup command with the domain added at the end:
`… hoot-quiz.git YOUR-PIN quiz.yourname.com`

**After the party:** download results (**⚙ → Game setup → Export results**) and any banks you want to keep (Editor → **Download JSON**). Then, in Lightsail, **delete the instance** and **delete the static IP** so you stop being charged.

---

## Troubleshooting

| Problem | Fix |
|---|---|
| "This site can't be reached" | Check the HTTPS (443) rule in Lightsail → Networking. |
| Certificate / "not secure" warning in the first minute | Wait 30–60 seconds and reload; the certificate is being issued. Still failing: run `sudo journalctl -u caddy -n 50` and send me the output. |
| Setup command says `404` or "not found" | The repository isn't public, or the GitHub name in the command is misspelled. |
| Host page loads but nothing works | Run `sudo journalctl -u hoot -n 50` and send me the output. |
| Wrong PIN lockout | Eight wrong tries lock that device out for 15 minutes; wait, or try from another device. |
| The https address changed | A static IP wasn't attached before setup. Attach one (Part 2, step 3) and rerun the setup command. |

**Private repo:** keep the repo public while you run the setup, then switch it to private on GitHub (Settings → General → Danger zone → Change visibility). The server keeps working. To use `update.sh` later, make it public for a minute, or ask me to set it up with an access token.
