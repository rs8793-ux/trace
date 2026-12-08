#!/bin/sh
# Starts the public Trace server on Fly.io. The storage volume is mounted at /app/data.
set -e
cd /app
if [ ! -f data/trace.sqlite ]; then
  # A new, empty volume: unpack the starting library (art databases and the chosen reports).
  echo "Trace: unpacking the starting library onto the new volume"
  tar -xzf deploy/seed.tar.gz -C data
else
  # Later starts keep the database and everyone's uploads; only the reference files are refreshed from the image.
  tar -xzf deploy/seed.tar.gz -C data \
    catalog.json reference-catalog.json imported-catalog.json terms.json source-registry.json knowledge-seed.json \
    component-profiles.json sensor-profiles.json technique-profiles.json 2>/dev/null || true
fi
exec node server/index.mjs --port "${PORT:-8080}"
