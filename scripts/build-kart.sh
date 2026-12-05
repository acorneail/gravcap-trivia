#!/bin/sh
# Builds the Grand Prix phone bundle (three.js + kart-src/*.js) into public/kart/phone.js.
# three.js 0.187 comes from the kart mockup's vendor folder (or set THREE=path/to/three.module.js).
cd "$(dirname "$0")/.." && npx esbuild kart-src/phone.js --bundle --minify --format=esm \
  --alias:three="${THREE:-/workspace/gravcap-kart-mockup/vendor/node_modules/three/build/three.module.js}" --outfile=public/kart/phone.js
