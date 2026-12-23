#!/usr/bin/env bash
# Hoot — one-shot setup for a fresh AWS Lightsail Ubuntu instance.
# Installs Node.js + Caddy (automatic HTTPS), downloads Hoot from GitHub and runs it as a service.
#
# Run in the Lightsail browser terminal (replace the three values):
#   curl -fsSL https://raw.githubusercontent.com/YOUR-NAME/hoot-quiz/main/deploy/lightsail-setup.sh | sudo bash -s -- https://github.com/YOUR-NAME/hoot-quiz.git YOUR-PIN
# Optional 3rd value: your own domain (e.g. quiz.example.com) once its DNS points at this server.
set -euo pipefail

REPO="${1:?Usage: lightsail-setup.sh <github-repo-url> <admin-pin> [domain]}"
PIN="${2:?Give an admin PIN (8+ characters recommended)}"
APP=/opt/hoot
DATA=/var/lib/hoot

say() { printf '\n\033[1;35m▶ %s\033[0m\n' "$*"; }

[ "$(id -u)" = 0 ] || { echo "Run with sudo"; exit 1; }
[ "${#PIN}" -ge 6 ] || { echo "PIN must be at least 6 characters"; exit 1; }

IP=$(curl -fsS https://checkip.amazonaws.com | tr -d '[:space:]')
HOST="${3:-$(echo "$IP" | tr . -).sslip.io}"   # sslip.io gives every IP a free hostname, so HTTPS works without buying a domain

say "Installing system packages"
export DEBIAN_FRONTEND=noninteractive
apt-get update -y
apt-get install -y curl git ca-certificates gnupg

if ! command -v node >/dev/null || [ "$(node -p 'process.versions.node.split(".")[0]')" -lt 20 ]; then
  say "Installing Node.js 22"
  curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
  apt-get install -y nodejs
fi

if ! command -v caddy >/dev/null; then
  say "Installing Caddy (HTTPS web server)"
  if ! apt-get install -y caddy; then
    curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' | gpg --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
    curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' -o /etc/apt/sources.list.d/caddy-stable.list
    apt-get update -y && apt-get install -y caddy
  fi
fi

say "Downloading Hoot from $REPO"
id hoot >/dev/null 2>&1 || useradd --system --home "$APP" --shell /usr/sbin/nologin hoot
if [ -d "$APP/.git" ]; then git -C "$APP" pull --ff-only; else rm -rf "$APP"; git clone --depth 1 "$REPO" "$APP"; fi
cd "$APP" && npm ci --omit=dev --no-audit --no-fund
mkdir -p "$DATA"
chown -R hoot:hoot "$APP" "$DATA"

say "Saving settings"
cat > /etc/hoot.env <<ENV
ADMIN_PIN=$PIN
DATA_DIR=$DATA
PUBLIC_URL=https://$HOST
PORT=3000
NODE_ENV=production
ENV
chmod 600 /etc/hoot.env

cat > /etc/systemd/system/hoot.service <<'UNIT'
[Unit]
Description=Hoot party quiz
After=network-online.target

[Service]
EnvironmentFile=/etc/hoot.env
WorkingDirectory=/opt/hoot
ExecStart=/usr/bin/node server.js
User=hoot
Restart=always
RestartSec=2

[Install]
WantedBy=multi-user.target
UNIT

cat > /etc/caddy/Caddyfile <<CADDY
$HOST {
  encode gzip
  reverse_proxy 127.0.0.1:3000
}
CADDY

say "Starting Hoot"
systemctl daemon-reload
systemctl enable --now hoot
systemctl restart hoot
systemctl reload caddy || systemctl restart caddy

sleep 3
if curl -fsS http://127.0.0.1:3000/healthz >/dev/null; then
  say "Done! 🎉"
  echo "  Players:   https://$HOST"
  echo "  Projector: https://$HOST/host"
  echo "  Editor:    https://$HOST/editor"
  echo "(The HTTPS certificate is issued on the first visit — allow ~30 seconds. Make sure port 443 is open in the Lightsail Networking tab.)"
else
  echo "Hoot didn't start. Logs:"; journalctl -u hoot -n 40 --no-pager; exit 1
fi
