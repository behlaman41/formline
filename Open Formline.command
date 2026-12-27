#!/bin/zsh -l
set -e
if ! command -v npm >/dev/null && [[ -s "$HOME/.nvm/nvm.sh" ]]; then
  source "$HOME/.nvm/nvm.sh"
fi
set -u
cd "${0:A:h}"
if ! command -v npm >/dev/null; then
  echo "Formline needs Node.js and npm. See README.md for setup."
  exit 1
fi
if [[ ! -x node_modules/.bin/vite ]]; then
  npm ci
fi
if [[ ! -f dist/sw.js || ! -f dist/index.html ]]; then
  npm run build
fi
echo "Keep this window open while using Formline. Press Control-C to stop."
exec npm run preview -- --host 127.0.0.1 --port 4173 --strictPort --open
