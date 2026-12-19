#!/usr/bin/env bash
# One-time provisioning for a host with an existing k-stolu.service and HTTPS.
# Run as root: bash install.sh https://your.site < release_key.pub
set -euo pipefail

site=${1:?HTTPS URL required}
[[ $site =~ ^https://[a-zA-Z0-9.-]+$ ]]
read -r type key _
[[ $type == ssh-ed25519 && $key =~ ^[a-zA-Z0-9+/=]+$ ]]
test "$(id -u)" = 0
test "$(systemctl show -p User --value k-stolu)" = kstolu
systemctl is-active --quiet k-stolu
test -x /opt/k-stolu/.venv/bin/python
test -f /opt/k-stolu/frontend/dist/index.html
test -f /opt/k-stolu/recipes/catalog.yaml
test -f "$(dirname "$0")/receive.py"
command -v visudo >/dev/null
test ! -e /opt/k-stolu-cd
test ! -e /etc/systemd/system/k-stolu.service.d/release.conf
test ! -e /etc/sudoers.d/k-stolu-release
test ! -e /etc/k-stolu-site
test ! -e /usr/local/lib/k-stolu/receive.py
test ! -e /var/lib/kstolu-release
if id kstolu-release >/dev/null 2>&1; then
  echo "Release user already exists." >&2
  exit 1
fi

useradd --system --user-group --home-dir /var/lib/kstolu-release --no-create-home --shell /bin/sh kstolu-release
install -d -o root -g root -m 755 /var/lib/kstolu-release/.ssh /usr/local/lib/k-stolu
install -o root -g root -m 644 "$(dirname "$0")/receive.py" /usr/local/lib/k-stolu/receive.py
printf '%s\n' "$site" > /etc/k-stolu-site
install -d -o kstolu-release -g kstolu-release -m 755 /opt/k-stolu-cd /opt/k-stolu-cd/releases
ln -s /opt/k-stolu /opt/k-stolu-cd/current

install -d -m 755 /etc/systemd/system/k-stolu.service.d
cat > /etc/systemd/system/k-stolu.service.d/release.conf <<'UNIT'
[Service]
WorkingDirectory=/opt/k-stolu-cd/current
ExecStart=
ExecStart=/opt/k-stolu-cd/current/.venv/bin/python -m uvicorn backend.main:app --host 127.0.0.1 --port 8000 --proxy-headers
UNIT
systemctl daemon-reload

rule=$(mktemp)
trap 'rm -f -- "$rule"' EXIT
echo 'kstolu-release ALL=(root) NOPASSWD: /usr/bin/systemctl restart k-stolu.service' > "$rule"
visudo -cf "$rule"
install -m 440 -o root -g root "$rule" /etc/sudoers.d/k-stolu-release
printf 'restrict,command="/usr/bin/python3 -I /usr/local/lib/k-stolu/receive.py" %s %s\n' "$type" "$key" > /var/lib/kstolu-release/.ssh/authorized_keys
chmod 644 /var/lib/kstolu-release/.ssh/authorized_keys
systemctl is-active k-stolu
