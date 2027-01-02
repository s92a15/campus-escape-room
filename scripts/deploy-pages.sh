#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")/.."

# 正式站必須帶 Supabase 設定建置，否則會變成本機示範模式（AI 不呼叫模型）。
# 設定放在 .env.local（gitignore，不進版控）或環境變數，缺一就中止部署。
if [ -z "${VITE_SUPABASE_URL:-}" ] && ! grep -qs '^VITE_SUPABASE_URL=..*' .env.local; then
  echo "ERROR: VITE_SUPABASE_URL 未設定（.env.local 或環境變數），中止部署，避免正式站變示範模式。" >&2
  exit 1
fi
if [ -z "${VITE_SUPABASE_ANON_KEY:-}" ] && ! grep -qs '^VITE_SUPABASE_ANON_KEY=..*' .env.local; then
  echo "ERROR: VITE_SUPABASE_ANON_KEY 未設定（.env.local 或環境變數），中止部署，避免正式站變示範模式。" >&2
  exit 1
fi

npm run build

# 建置後驗證 bundle 真的帶了 Supabase 設定與逐字版預設提示詞，缺了就不推。
grep -rqs 'supabase\.co' dist/assets/ || { echo "ERROR: dist bundle 沒有 Supabase 設定，中止部署。" >&2; exit 1; }
grep -rqs '嚴格錨定（防腦補與幽靈道具）' dist/assets/ || { echo "ERROR: dist bundle 沒有逐字版預設提示詞，中止部署。" >&2; exit 1; }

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
