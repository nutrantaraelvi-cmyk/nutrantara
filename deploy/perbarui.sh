#!/usr/bin/env bash
# Memperbarui game di VPS ke versi terbaru dari GitHub.
#   bash deploy/perbarui.sh        (bertanya dulu bila ada siswa yang sedang bermain)
#   bash deploy/perbarui.sh -y     (tanpa bertanya; dipakai alur GitHub Actions "Deploy VPS")
# Urutan: cadangan → git pull → build image baru (server lama tetap jalan) → ganti kontainer (jeda ±5 detik) → cek /health.
set -euo pipefail
APP_DIR="$(cd "$(dirname "$0")/.." && pwd)"
cd "$APP_DIR"
YES="${1:-}"

health() { docker compose exec -T nutrantara wget -qO- http://127.0.0.1:3000/health 2>/dev/null || true; }

ONLINE="$(health | sed -n 's/.*"players":\([0-9]*\).*/\1/p')"
if [ "${ONLINE:-0}" -gt 0 ] && [ "$YES" != "-y" ]; then
  read -r -p "$ONLINE siswa sedang bermain dan akan terputus beberapa detik. Lanjut? (y/N) " jawab
  [ "$jawab" = "y" ] || { echo "Dibatalkan."; exit 1; }
fi

OLD="$(git rev-parse --short HEAD)"
echo "-- Cadangan sebelum update"
bash deploy/cadangan.sh || echo "  (cadangan gagal, lanjut; cadangan otomatis server tetap ada)"
echo "-- Mengambil kode terbaru"
git pull --ff-only
NEW="$(git rev-parse --short HEAD)"
echo "-- Build image ($OLD → $NEW)"
docker compose build --pull nutrantara
echo "-- Mengganti kontainer"
docker compose up -d --remove-orphans

for _ in $(seq 1 30); do
  if health | grep -q '"storage":true'; then
    echo "Selesai: versi $NEW berjalan."
    docker image prune -f >/dev/null
    exit 0
  fi
  sleep 2
done
echo "⚠ Server versi $NEW belum sehat. Log: docker compose logs --tail=100 nutrantara"
echo "  Kembali ke versi sebelumnya: git checkout $OLD && docker compose up -d --build"
exit 1
