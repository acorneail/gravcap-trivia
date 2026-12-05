#!/bin/sh
# Builds the GravCap 8-Ball phone bundle (three.js + felt-src/*.js) into public/felt/phone.js. three.js comes from the kart mockup's vendor folder (or set THREE=path/to/three.module.js).
cd "$(dirname "$0")/.." && npx esbuild felt-src/phone.js --bundle --minify --format=esm \
  --alias:three="${THREE:-/workspace/gravcap-kart-mockup/vendor/node_modules/three/build/three.module.js}" --outfile=public/felt/phone.js
