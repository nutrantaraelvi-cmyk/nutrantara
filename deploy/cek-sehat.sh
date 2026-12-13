#!/usr/bin/env bash
# Cek kesehatan tiap 5 menit (cron dari siapkan-vps.sh). Docker hanya MENANDAI kontainer "unhealthy",
# tidak memulai ulang; skrip ini me-restart server game bila /health gagal 2 kali berturut-turut,
# dan mencatat peringatan bila data tidak bisa disimpan atau disk hampir penuh.
set -uo pipefail
APP_DIR="$(cd "$(dirname "$0")/.." && pwd)"
cd "$APP_DIR"
FLAG=/run/nutrantara-sehat-gagal
now() { date '+%F %T'; }

# Dihentikan sengaja (docker compose stop, pulihkan.sh)? Jangan dinyalakan diam-diam.
if ! docker compose ps --status running --services 2>/dev/null | grep -qx nutrantara; then
  rm -f "$FLAG"; exit 0
fi

OUT="$(timeout 10 docker compose exec -T nutrantara wget -qO- http://127.0.0.1:3000/health 2>/dev/null)"
if echo "$OUT" | grep -q '"ok":true'; then
  rm -f "$FLAG"
  echo "$OUT" | grep -q '"storage":true' || echo "[$(now)] ⚠ storage:false: progres siswa TIDAK tersimpan. Cek disk & izin volume."
  echo "$OUT" | grep -q '"recovery":null' || echo "[$(now)] ⚠ data kelas pernah dipulihkan dari cadangan saat mulai; periksa log."
else
  if [ -f "$FLAG" ]; then
    echo "[$(now)] /health gagal 2x berturut-turut: restart server game"
    docker compose restart nutrantara
    rm -f "$FLAG"
  else
    echo "[$(now)] /health gagal (cek lagi 5 menit lagi)"
    touch "$FLAG"
  fi
fi

USE="$(df --output=pcent / | tail -n1 | tr -dc '0-9')"
[ "${USE:-0}" -lt 90 ] || echo "[$(now)] ⚠ disk terpakai ${USE}%: hapus image lama (docker image prune -a) atau cadangan lama."
