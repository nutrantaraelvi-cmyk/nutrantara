#!/usr/bin/env bash
# Memasang berkas data kelas ke server: untuk PINDAH DARI RENDER atau MEMULIHKAN cadangan.
#   bash deploy/pulihkan.sh classroom.json
#   bash deploy/pulihkan.sh /var/backups/nutrantara/classroom-20261210-020000.json.gz
# Data yang sedang dipakai disimpan dulu sebagai cadangan, jadi langkah ini bisa dibatalkan
# dengan memulihkan cadangan itu. Jalankan saat tidak ada kelas yang bermain.
set -euo pipefail
APP_DIR="$(cd "$(dirname "$0")/.." && pwd)"
SRC="${1:?Pakai: bash deploy/pulihkan.sh <classroom.json atau .json.gz>}"
[ -f "$SRC" ] || { echo "Berkas tidak ditemukan: $SRC"; exit 1; }
SRC="$(cd "$(dirname "$SRC")" && pwd)/$(basename "$SRC")"
cd "$APP_DIR"

WORK="$(mktemp -d)"; trap 'rm -rf "$WORK"' EXIT
case "$SRC" in
  *.gz) gunzip -c "$SRC" > "$WORK/classroom.json" ;;
  *)    cp "$SRC" "$WORK/classroom.json" ;;
esac

# Periksa isinya dengan Node di image game (VPS tidak perlu Node terpasang).
docker compose run --rm -T --no-deps --entrypoint node nutrantara -e '
  let s = ""; process.stdin.on("data", (d) => (s += d)).on("end", () => {
    const db = JSON.parse(s);
    if (!db || typeof db !== "object" || Array.isArray(db) || !db.players) throw new Error("bukan data kelas NUTRANTARA");
    console.log("Berkas sah. Akun siswa:", Object.keys(db.players).length,
      "| regu:", Object.keys(db.teams || {}).length, "| akun staf:", Object.keys(db.staff || {}).length);
  });' < "$WORK/classroom.json"

read -r -p "Ganti data kelas di server dengan berkas ini? Ketik YA: " jawab
[ "$jawab" = "YA" ] || { echo "Dibatalkan."; exit 1; }

if docker compose ps --status running --services 2>/dev/null | grep -qx nutrantara; then
  echo "-- Menyimpan data yang sedang dipakai"
  bash deploy/cadangan.sh || echo "  (cadangan gagal; data lama tetap ada di /data/backup dalam volume)"
fi

echo "-- Menghentikan server (ia menyimpan data saat berhenti, jadi harus berhenti SEBELUM berkas diganti)"
docker compose up -d --no-start nutrantara
docker compose stop nutrantara
docker compose cp "$WORK/classroom.json" nutrantara:/data/classroom.json
docker compose up -d
echo "-- Menunggu server siap"
for _ in $(seq 1 30); do
  if docker compose exec -T nutrantara wget -qO- http://127.0.0.1:3000/health 2>/dev/null | grep -q '"storage":true'; then
    docker compose exec -T nutrantara wget -qO- http://127.0.0.1:3000/health; echo
    echo "Selesai. Siswa masuk dengan akun dan kata sandi lama."
    exit 0
  fi
  sleep 2
done
echo "⚠ Server belum sehat. Lihat: docker compose logs --tail=100 nutrantara"; exit 1
