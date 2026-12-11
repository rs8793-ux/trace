#!/bin/sh
# Starts the public Trace server on Fly.io. The storage volume is mounted at /app/data.
set -e
cd /app
mkdir -p data/uploads
# Reference libraries and samples come from the image, so a redeploy updates them.
rm -rf data/libraries
cp -R seed-data/libraries data/libraries
cp seed-data/seed-works.json data/seed-works.json
if [ ! -f data/trace.db ]; then
  # First start of this version: the works made on the owner's computer (database + pictures + models)
  echo "Trace: unpacking the owner's works onto the volume"
  tar -xzf deploy/fly/works-snapshot.tar.gz -C data
fi
# Uploads and generated models live on the volume so they survive redeploys.
rm -rf public/uploads
ln -s /app/data/uploads public/uploads
exec node server/index.mjs
