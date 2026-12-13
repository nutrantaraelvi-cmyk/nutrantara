#!/usr/bin/env bash
# Persiapan VPS baru (Ubuntu 22.04/24.04) untuk NUTRANTARA. Jalankan SEKALI sebagai root dari folder repo:
#   git clone <repo> /opt/nutrantara && cd /opt/nutrantara && bash deploy/siapkan-vps.sh
# Yang dikerjakan (aman diulang):
#   1. update sistem + update keamanan otomatis (unattended-upgrades)
#   2. Docker + plugin compose
#   3. user "nutrantara" (sudo + docker), kunci SSH root disalin ke user itu
#   4. firewall UFW: hanya SSH, 80, 443 (tcp+udp); fail2ban untuk SSH
#   5. login SSH pakai kata sandi dimatikan, HANYA bila kunci SSH sudah terpasang (agar tidak terkunci)
#   6. zona waktu Asia/Jakarta, berkas .env dari .env.example, jadwal cron cadangan harian & cek kesehatan
set -euo pipefail

[ "$(id -u)" = 0 ] || { echo "Jalankan sebagai root: sudo bash deploy/siapkan-vps.sh"; exit 1; }
APP_DIR="$(cd "$(dirname "$0")/.." && pwd)"
APP_USER="${APP_USER:-nutrantara}"
echo "== NUTRANTARA: menyiapkan VPS (folder aplikasi: $APP_DIR) =="

echo "-- 1. Update sistem"
export DEBIAN_FRONTEND=noninteractive
apt-get update -q
apt-get upgrade -yq
apt-get install -yq ca-certificates curl git ufw fail2ban unattended-upgrades gzip
cat > /etc/apt/apt.conf.d/20auto-upgrades <<'EOF'
APT::Periodic::Update-Package-Lists "1";
APT::Periodic::Unattended-Upgrade "1";
EOF

echo "-- 2. Docker"
if ! command -v docker >/dev/null 2>&1; then
  curl -fsSL https://get.docker.com | sh
fi
docker compose version >/dev/null || { echo "Plugin 'docker compose' tidak ada. Pasang docker-compose-plugin lalu ulangi."; exit 1; }
systemctl enable --now docker

echo "-- 3. User $APP_USER"
if ! id "$APP_USER" >/dev/null 2>&1; then
  adduser --disabled-password --gecos "" "$APP_USER"
fi
usermod -aG sudo,docker "$APP_USER"
if [ -s /root/.ssh/authorized_keys ] && [ ! -s "/home/$APP_USER/.ssh/authorized_keys" ]; then
  install -d -m 700 -o "$APP_USER" -g "$APP_USER" "/home/$APP_USER/.ssh"
  install -m 600 -o "$APP_USER" -g "$APP_USER" /root/.ssh/authorized_keys "/home/$APP_USER/.ssh/authorized_keys"
fi
chown -R "$APP_USER:$APP_USER" "$APP_DIR"
# git menolak repo milik user lain; root (cron) tetap boleh membacanya.
git config --system --add safe.directory "$APP_DIR" 2>/dev/null || true

echo "-- 4. Firewall & fail2ban"
ufw allow OpenSSH >/dev/null
ufw allow 80/tcp >/dev/null
ufw allow 443/tcp >/dev/null
ufw allow 443/udp >/dev/null
ufw --force enable >/dev/null
systemctl enable --now fail2ban
# Catatan: Docker hanya membuka port 80/443 (Caddy). Port 3000 server game tidak pernah dibuka ke internet.

echo "-- 5. SSH"
if [ -s "/home/$APP_USER/.ssh/authorized_keys" ]; then
  # Nama 00-: sshd memakai nilai PERTAMA yang ditemukan, dan 50-cloud-init.conf bisa menyalakan kata sandi.
  cat > /etc/ssh/sshd_config.d/00-nutrantara.conf <<'EOF'
PasswordAuthentication no
KbdInteractiveAuthentication no
PermitRootLogin prohibit-password
EOF
  systemctl reload ssh 2>/dev/null || systemctl reload sshd 2>/dev/null || true
  echo "   Login kata sandi SSH dimatikan (kunci SSH sudah terpasang)."
else
  echo "   ⚠ Belum ada kunci SSH. Login kata sandi TETAP aktif. Pasang kunci (lihat docs/DEPLOY_VPS.md) lalu jalankan skrip ini lagi."
fi

echo "-- 6. Zona waktu, .env, cron"
timedatectl set-timezone Asia/Jakarta 2>/dev/null || true
if [ ! -f "$APP_DIR/.env" ]; then
  cp "$APP_DIR/.env.example" "$APP_DIR/.env"
  PIN="$(openssl rand -base64 24 | tr -dc 'A-Za-z0-9' | cut -c1-16)"
  sed -i "s/^NUTRANTARA_ADMIN_PIN=.*/NUTRANTARA_ADMIN_PIN=$PIN/" "$APP_DIR/.env"
  chown "$APP_USER:$APP_USER" "$APP_DIR/.env"
  echo "   .env dibuat dengan PIN admin acak: $PIN  (CATAT di pengelola kata sandi, lalu isi DOMAIN di .env)"
fi
chmod 600 "$APP_DIR/.env"
install -d -m 750 /var/backups/nutrantara
cat > /etc/cron.d/nutrantara <<EOF
# NUTRANTARA: cadangan data kelas tiap hari 02.00 WIB, cek kesehatan tiap 5 menit.
SHELL=/bin/bash
PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin
0 2 * * * root bash $APP_DIR/deploy/cadangan.sh >> /var/log/nutrantara-cadangan.log 2>&1
*/5 * * * * root bash $APP_DIR/deploy/cek-sehat.sh >> /var/log/nutrantara-sehat.log 2>&1
EOF
cat > /etc/logrotate.d/nutrantara <<'EOF'
/var/log/nutrantara-*.log {
  weekly
  rotate 8
  compress
  missingok
  notifempty
}
EOF

echo
echo "== Selesai. Langkah berikutnya =="
echo "  1. nano $APP_DIR/.env     → isi DOMAIN dan PUBLIC_URL (DNS domain harus sudah mengarah ke IP VPS ini)"
echo "  2. cd $APP_DIR && docker compose up -d --build"
echo "  3. buka https://DOMAIN/health → \"ok\": true dan \"storage\": true"
echo "  Pindah dari Render: bash deploy/pulihkan.sh classroom.json"
