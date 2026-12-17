#!/usr/bin/env node
// Claude Code PostToolUse hook：agent 改到 context/progress.md 時跑 doc-index 的 progress 檢查。
// 違規 → stderr 寫原因並 exit 2（回給 agent）；其他任何狀況（非 progress.md、JSON 壞掉、
// 檔案不存在、檢查腳本出錯）一律 exit 0，不擋正常工作。
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

try {
  const input = JSON.parse(readFileSync(0, 'utf8'));
  const path = input?.tool_input?.file_path;
  if (typeof path !== 'string' || !path.replaceAll('\\', '/').endsWith('/context/progress.md')) process.exit(0);
  const script = join(dirname(fileURLToPath(import.meta.url)), '..', 'scripts', 'doc-index.mjs');
  const r = spawnSync(process.execPath, [script, 'progress', path], { encoding: 'utf8' });
  if (r.status === 1) {
    process.stderr.write(r.stderr);
    process.stderr.write('progress.md 只放目標、流程、仍有效的決策與目前狀態；完工記在 tracker 或 git log\n');
    process.exit(2);
  }
} catch {
  // fail-open
}
process.exit(0);
