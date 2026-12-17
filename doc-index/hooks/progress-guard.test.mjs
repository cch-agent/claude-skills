// node --test doc-index/hooks/progress-guard.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const HOOK = join(dirname(fileURLToPath(import.meta.url)), 'progress-guard.mjs');
const hook = (stdin) => spawnSync(process.execPath, [HOOK], { input: stdin, encoding: 'utf8' });
const mk = (rel, content) => {
  const p = join(mkdtempSync(join(tmpdir(), 'pg-')), rel);
  mkdirSync(dirname(p), { recursive: true });
  writeFileSync(p, content);
  return p;
};
const payload = (file_path) => JSON.stringify({ tool_name: 'Edit', tool_input: { file_path } });

test('非 progress 路徑：exit 0', () => {
  const p = mk('context/other.md', '<!-- work:start -->\n');
  assert.equal(hook(payload(p)).status, 0);
  const q = mk('docs/progress.md', '<!-- work:start -->\n');
  assert.equal(hook(payload(q)).status, 0);
});

test('合格的 progress.md：exit 0', () => {
  const p = mk('context/progress.md', '# P\n- 目標\n');
  const r = hook(payload(p));
  assert.equal(r.status, 0);
  assert.equal(r.stderr, '');
});

test('違規：exit 2，stderr 含原因與提示', () => {
  const p = mk('context/progress.md', '# P\n<!-- work:start -->\n');
  const r = hook(payload(p));
  assert.equal(r.status, 2);
  assert.match(r.stderr, /work:start/);
  assert.match(r.stderr, /完工記在 tracker 或 git log/);
});

test('壞 JSON、空輸入、檔案不存在：exit 0', () => {
  assert.equal(hook('not json').status, 0);
  assert.equal(hook('').status, 0);
  const gone = join(mkdtempSync(join(tmpdir(), 'pg-')), 'context/progress.md');
  assert.equal(hook(payload(gone)).status, 0);
  assert.equal(hook(JSON.stringify({ tool_input: {} })).status, 0);
});
