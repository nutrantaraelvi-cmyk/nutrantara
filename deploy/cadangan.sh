#!/usr/bin/env bash
# Cadangan data kelas NUTRANTARA ke luar kontainer (dan opsional ke luar VPS).
# Dijalankan cron tiap hari (lihat siapkan-vps.sh); bisa juga manual: bash deploy/cadangan.sh
#
# Pengaturan (opsional, di .env):
#   CADANGAN_DIR=/var/backups/nutrantara   folder cadangan di VPS
#   CADANGAN_HARI=30                       cadangan lebih tua dari ini dihapus
#   CADANGAN_REMOTE=gdrive:nutrantara      tujuan rclone di luar VPS (Google Drive, S3, dll.); kosong = tidak dikirim
#
# Server sendiri juga membuat cadangan tiap 30 menit DI DALAM volume (/data/backup). Itu tidak menolong bila
# VPS rusak atau terhapus, karena itu skrip ini menyalin ke luar.
set -euo pipefail
APP_DIR="$(cd "$(dirname "$0")/.." && pwd)"
cd "$APP_DIR"

conf() { grep -E "^$1=" .env 2>/dev/null | tail -n1 | cut -d= -f2- | tr -d '"'"'" || true; }
DEST="$(conf CADANGAN_DIR)"; DEST="${DEST:-/var/backups/nutrantara}"
DAYS="$(conf CADANGAN_HARI)"; DAYS="${DAYS:-30}"
REMOTE="$(conf CADANGAN_REMOTE)"

mkdir -p "$DEST"
chmod 750 "$DEST"
OUT="$DEST/classroom-$(date +%Y%m%d-%H%M%S).json.gz"
TMP="$OUT.tmp"
trap 'rm -f "$TMP"' EXIT

# Server menulis classroom.json lewat ganti-nama atomik, jadi membaca berkasnya selalu dapat versi utuh.
docker compose exec -T nutrantara cat /data/classroom.json | gzip -9 > "$TMP"
# Pastikan isinya JSON yang sah sebelum dianggap cadangan.
gunzip -c "$TMP" | docker compose exec -T nutrantara node -e '
  let s = ""; process.stdin.on("data", (d) => (s += d)).on("end", () => {
    const db = JSON.parse(s);
    if (!db || typeof db !== "object" || !db.players) throw new Error("bukan data kelas");
    console.log("akun:", Object.keys(db.players).length);
  });'
mv "$TMP" "$OUT"
chmod 640 "$OUT"
echo "[$(date '+%F %T')] cadangan: $OUT ($(du -h "$OUT" | cut -f1))"

find "$DEST" -name 'classroom-*.json.gz' -mtime +"$DAYS" -delete

if [ -n "$REMOTE" ]; then
  if command -v rclone >/dev/null 2>&1; then
    rclone copy "$OUT" "$REMOTE" && echo "  dikirim ke $REMOTE"
    rclone delete "$REMOTE" --min-age "${DAYS}d" --include 'classroom-*.json.gz' || true
  else
    echo "  ⚠ CADANGAN_REMOTE diisi tetapi rclone belum terpasang (lihat docs/DEPLOY_VPS.md)."
    exit 1
  fi
fi
