set -e
# Copy this folder to apps/web/node_modules/.cache/notif and run it from apps/web: bash node_modules/.cache/notif/run.sh
# It bundles entry.tsx (the scenes) with esbuild, builds the app CSS with Tailwind, and shoots each scene with headless Edge.
C=node_modules/.cache/notif
../../node_modules/.pnpm/esbuild@0.28.2/node_modules/esbuild/bin/esbuild $C/entry.tsx --bundle --platform=node --format=cjs --outfile=$C/render.cjs --jsx=automatic --external:react --external:react-dom --tsconfig=tsconfig.json --log-level=error --define:process.env.NODE_ENV='"production"'
node $C/render.cjs $C/out
node $C/css.cjs $C/out/app.css
node $C/shoot.mjs $C/out $C/shots > /dev/null
echo done
