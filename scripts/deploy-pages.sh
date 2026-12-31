#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")/.."
npm run build

TMP_DIR=$(mktemp -d)
trap 'rm -rf "$TMP_DIR"' EXIT

cp -R dist/. "$TMP_DIR/"
touch "$TMP_DIR/.nojekyll"

cd "$TMP_DIR"
git init -b gh-pages >/dev/null
git add -A
git commit -m "deploy: update GitHub Pages build" >/dev/null

REPO_URL=$(git -C "$OLDPWD" remote get-url origin)
git remote add origin "$REPO_URL"
git push --force origin gh-pages
echo "Deployed dist/ to gh-pages branch."
