#!/bin/sh
# Builds the GravCap Lanes phone bundle (three.js + bowl-src/*.js) into public/bowl/phone.js.
# three.js 0.187 comes from the kart mockup's vendor folder (or set THREE=path/to/three.module.js).
cd "$(dirname "$0")/.." && npx esbuild bowl-src/phone.js --bundle --minify --format=esm \
  --alias:three="${THREE:-/workspace/gravcap-kart-mockup/vendor/node_modules/three/build/three.module.js}" --outfile=public/bowl/phone.js
