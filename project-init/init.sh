#!/bin/sh
# 把範本放進目前的 repo；只建立不存在的檔案。用法：init.sh solo|team
set -eu
MODE=${1:-}
case "$MODE" in solo|team) ;; *) echo "用法：init.sh solo|team" >&2; exit 2 ;; esac
SRC=$(cd "$(dirname "$0")" && pwd -P)/templates
cd "$(git rev-parse --show-toplevel)"
if [ "$MODE" = solo ]; then
  PUSH='`scripts/verify` 與另一個 agent 的 review 都通過後，直接推 main'
else
  PUSH='開 PR，CI 通過並由一位非作者核准後合併；開工前先把 issue 指派給自己'
fi
(cd "$SRC" && find . -type f ! -name .DS_Store | sed 's#^\./##' | sort) | while IFS= read -r f; do
  if [ -e "$f" ]; then echo "已存在，略過：$f"; continue; fi
  mkdir -p "$(dirname "$f")"
  awk -v p="$PUSH" '{ i = index($0, "{{PUSH}}"); if (i) $0 = substr($0, 1, i - 1) p substr($0, i + 8); print }' "$SRC/$f" > "$f"
  case "$f" in scripts/*|.githooks/*) chmod +x "$f" ;; esac
  echo "建立：$f"
done
sh scripts/setup
