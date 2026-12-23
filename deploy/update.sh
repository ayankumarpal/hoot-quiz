#!/usr/bin/env bash
# Pull the latest code from GitHub and restart. Run on the server:  sudo bash /opt/hoot/deploy/update.sh
# Your question banks, images and settings live in /var/lib/hoot and are not touched.
set -euo pipefail
cd /opt/hoot
sudo -u hoot git pull --ff-only
sudo -u hoot npm ci --omit=dev --no-audit --no-fund
systemctl restart hoot
echo "Updated and restarted."
