#!/bin/bash
# Prepares the SOLSTICE server and switches it to a release. Runs as root through AWS
# Systems Manager on every deploy (scripts/deploy-aws.mjs); running it again is harmless.
#
#   bootstrap.sh <release-dir> <public-ip> <site-origin> <data-volume-id> [google-client-id]
set -euo pipefail

RELEASE=$1
PUBLIC_IP=$2
SITE_ORIGIN=$3
DATA_VOLUME=$4
GOOGLE_CLIENT_ID=${5:-}
NODE_VERSION=v24.16.0
DATA=/var/lib/solstice
export DEBIAN_FRONTEND=noninteractive

log() { echo "[bootstrap] $*"; }

# --- Memory headroom and bounded logs -------------------------------------------------
if ! swapon --show | grep -q /swapfile; then
  log 'adding 1 GB swap'
  fallocate -l 1G /swapfile && chmod 600 /swapfile && mkswap /swapfile >/dev/null && swapon /swapfile
  grep -q '^/swapfile' /etc/fstab || echo '/swapfile none swap sw 0 0' >>/etc/fstab
fi
mkdir -p /etc/systemd/journald.conf.d
printf '[Journal]\nSystemMaxUse=200M\n' >/etc/systemd/journald.conf.d/solstice.conf

# --- Packages: coturn for the voice relay ---------------------------------------------
if ! command -v turnserver >/dev/null || ! command -v sqlite3 >/dev/null; then
  log 'installing coturn and sqlite3'
  # Keep coturn from starting with its default settings before ours are written below.
  printf '#!/bin/sh\nexit 101\n' >/usr/sbin/policy-rc.d && chmod 755 /usr/sbin/policy-rc.d
  trap 'rm -f /usr/sbin/policy-rc.d' EXIT
  apt-get update -q
  apt-get install -y -q coturn sqlite3
  rm -f /usr/sbin/policy-rc.d
  systemctl stop coturn 2>/dev/null || true
fi

# --- Node.js, verified against the official checksums ---------------------------------
if [ "$(/opt/node/bin/node --version 2>/dev/null)" != "$NODE_VERSION" ]; then
  log "installing Node $NODE_VERSION"
  work=$(mktemp -d)
  file="node-$NODE_VERSION-linux-arm64.tar.xz"
  curl -fsSL "https://nodejs.org/dist/$NODE_VERSION/$file" -o "$work/$file"
  curl -fsSL "https://nodejs.org/dist/$NODE_VERSION/SHASUMS256.txt" -o "$work/SHASUMS256.txt"
  (cd "$work" && grep " $file\$" SHASUMS256.txt | sha256sum -c --quiet -)
  rm -rf /opt/node && mkdir -p /opt/node
  tar -xJf "$work/$file" -C /opt/node --strip-components=1
  rm -rf "$work"
fi

# --- The save disk ---------------------------------------------------------------------
device="/dev/disk/by-id/nvme-Amazon_Elastic_Block_Store_${DATA_VOLUME//-/}"
for _ in $(seq 60); do [ -e "$device" ] && break; sleep 1; done
[ -e "$device" ] || { echo "save disk $DATA_VOLUME is not attached" >&2; exit 1; }
if [ -z "$(blkid -o value -s TYPE "$device" || true)" ]; then
  log 'formatting the new save disk'
  mkfs.ext4 -q -L solstice-saves "$device"
fi
uuid=$(blkid -o value -s UUID "$device")
mkdir -p "$DATA"
grep -q "$uuid" /etc/fstab || echo "UUID=$uuid $DATA ext4 defaults,nofail 0 2" >>/etc/fstab
mountpoint -q "$DATA" || mount "$DATA"

id solstice >/dev/null 2>&1 || useradd --system --home-dir "$DATA" --shell /usr/sbin/nologin solstice
chown solstice:solstice "$DATA" && chmod 750 "$DATA"

# --- Configuration and secrets (the relay secret never leaves this machine) -------------
install -d -m 750 -o root -g solstice /etc/solstice
[ -s /etc/solstice/turn-secret ] || (umask 077 && openssl rand -hex 32 >/etc/solstice/turn-secret)
secret=$(cat /etc/solstice/turn-secret)
if [ -z "$GOOGLE_CLIENT_ID" ] && [ -f /etc/solstice/solstice.env ]; then
  GOOGLE_CLIENT_ID=$(sed -n 's/^GOOGLE_CLIENT_ID=//p' /etc/solstice/solstice.env)
fi
token=$(curl -fsS -X PUT http://169.254.169.254/latest/api/token -H 'X-aws-ec2-metadata-token-ttl-seconds: 60')
PRIVATE_IP=$(curl -fsS -H "X-aws-ec2-metadata-token: $token" http://169.254.169.254/latest/meta-data/local-ipv4)

env_file=$(mktemp)
cat >"$env_file" <<EOF
PORT=8787
HOST=0.0.0.0
DATABASE=$DATA/solstice.db
COOKIE_SECURE=1
TRUST_PROXY=1
ALLOWED_ORIGINS=$SITE_ORIGIN
GOOGLE_CLIENT_ID=$GOOGLE_CLIENT_ID
ICE_SERVERS='[{"urls":"stun:$PUBLIC_IP:3478"}]'
TURN_URLS=turn:$PUBLIC_IP:3478?transport=udp,turn:$PUBLIC_IP:3478?transport=tcp
TURN_SECRET=$secret
EOF
install -m 640 -o root -g solstice "$env_file" /etc/solstice/solstice.env
rm -f "$env_file"

# --- Voice relay ------------------------------------------------------------------------
turn_conf=$(mktemp)
cat >"$turn_conf" <<EOF
# Managed by SOLSTICE deploy/aws/bootstrap.sh
listening-port=3478
listening-ip=$PRIVATE_IP
relay-ip=$PRIVATE_IP
external-ip=$PUBLIC_IP/$PRIVATE_IP
min-port=49160
max-port=49400
realm=solstice
fingerprint
use-auth-secret
static-auth-secret=$secret
no-tls
no-dtls
no-cli
no-tcp-relay
no-multicast-peers
stale-nonce=600
user-quota=12
total-quota=300
max-bps=64000
# Never relay into private networks or this machine (except relay-to-relay hairpin).
allowed-peer-ip=$PRIVATE_IP
denied-peer-ip=0.0.0.0-0.255.255.255
denied-peer-ip=10.0.0.0-10.255.255.255
denied-peer-ip=100.64.0.0-100.127.255.255
denied-peer-ip=127.0.0.0-127.255.255.255
denied-peer-ip=169.254.0.0-169.254.255.255
denied-peer-ip=172.16.0.0-172.31.255.255
denied-peer-ip=192.0.0.0-192.0.0.255
denied-peer-ip=192.168.0.0-192.168.255.255
denied-peer-ip=198.18.0.0-198.19.255.255
denied-peer-ip=224.0.0.0-255.255.255.255
denied-peer-ip=::1
denied-peer-ip=fc00::-fdff:ffff:ffff:ffff:ffff:ffff:ffff:ffff
denied-peer-ip=fe80::-febf:ffff:ffff:ffff:ffff:ffff:ffff:ffff
syslog
simple-log
EOF
if ! cmp -s "$turn_conf" /etc/turnserver.conf; then
  install -m 640 -o root -g turnserver "$turn_conf" /etc/turnserver.conf
  [ -f /etc/default/coturn ] && sed -i 's/^#\?TURNSERVER_ENABLED=.*/TURNSERVER_ENABLED=1/' /etc/default/coturn
  systemctl enable coturn >/dev/null 2>&1
  systemctl restart coturn
fi
rm -f "$turn_conf"

# --- The game server ----------------------------------------------------------------------
cat >/etc/systemd/system/solstice.service <<'EOF'
[Unit]
Description=SOLSTICE game server
After=network-online.target
Wants=network-online.target
RequiresMountsFor=/var/lib/solstice

[Service]
User=solstice
Group=solstice
WorkingDirectory=/opt/solstice/current
EnvironmentFile=/etc/solstice/solstice.env
ExecStart=/opt/node/bin/node server/index.ts
Restart=always
RestartSec=2
LimitNOFILE=65536
MemoryMax=1200M
NoNewPrivileges=yes
ProtectSystem=strict
ReadWritePaths=/var/lib/solstice
ProtectHome=yes
PrivateTmp=yes
PrivateDevices=yes
ProtectKernelTunables=yes
ProtectKernelModules=yes
ProtectControlGroups=yes
RestrictAddressFamilies=AF_INET AF_INET6 AF_UNIX
LockPersonality=yes

[Install]
WantedBy=multi-user.target
EOF
systemctl daemon-reload
systemctl enable solstice >/dev/null 2>&1

log "switching to $(basename "$RELEASE")"
ln -sfn "$RELEASE" /opt/solstice/current
systemctl restart solstice
for _ in $(seq 30); do
  if curl -fsS http://127.0.0.1:8787/health >/dev/null 2>&1; then
    log "healthy: $(curl -fsS http://127.0.0.1:8787/health)"
    # Keep the three newest releases.
    ls -1dt /opt/solstice/releases/* | tail -n +4 | xargs -r rm -rf
    exit 0
  fi
  sleep 1
done
journalctl -u solstice -n 40 --no-pager >&2
echo 'the game server did not become healthy' >&2
exit 1
