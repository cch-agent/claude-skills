// node --test doc-index/scripts/doc-index.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const SCRIPT = join(dirname(fileURLToPath(import.meta.url)), 'doc-index.mjs');

/** 建立暫存專案：files 為 { 相對路徑: 內容 }。 */
function project(files = {}) {
  const root = mkdtempSync(join(tmpdir(), 'doc-index-'));
  for (const [p, c] of Object.entries(files)) {
    mkdirSync(dirname(join(root, p)), { recursive: true });
    writeFileSync(join(root, p), c);
  }
  return root;
}
const run = (root, ...args) => {
  const r = spawnSync('node', [SCRIPT, ...args], { cwd: root, encoding: 'utf8' });
  return { code: r.status, out: r.stdout, err: r.stderr };
};
const wf = (fields) => `---\n${Object.entries(fields).map(([k, v]) => `${k}: ${v}`).join('\n')}\n---\n內文\n`;
const WORK = ['work', 'context/work'];

test('work：印出一行，含連結、status、branch、summary，且不寫檔', () => {
  const root = project({
    'context/progress.md': '# P\n',
    'context/work/a.md': wf({ status: 'doing', branch: 'feat/a', summary: '做A' })
  });
  const r = run(root, ...WORK);
  assert.equal(r.code, 0);
  assert.equal(r.out, '- [a](context/work/a.md) · doing · feat/a · 做A\n');
  assert.equal(readFileSync(join(root, 'context/progress.md'), 'utf8'), '# P\n');
  assert.ok(!existsSync(join(root, 'context/work/README.md')));
});

test('work：依檔名排序', () => {
  const root = project({
    'context/work/b.md': wf({ status: 'todo', summary: 'B' }),
    'context/work/a.md': wf({ status: 'todo', summary: 'A' })
  });
  const lines = run(root, ...WORK).out.trim().split('\n');
  assert.equal(lines.length, 2);
  assert.ok(lines[0].includes('work/a.md') && lines[1].includes('work/b.md'));
});

test('work：空目錄印「（沒有進行中項目）」exit 0', () => {
  const root = project();
  mkdirSync(join(root, 'context/work'), { recursive: true });
  const r = run(root, ...WORK);
  assert.equal(r.code, 0);
  assert.equal(r.out, '（沒有進行中項目）\n');
});

test('work：summary 缺、超過 60 字、status 不合法都警告；無 --check 時 exit 0', () => {
  const mk = (fields) => project({ 'context/work/a.md': wf(fields) });
  let r = run(mk({ status: 'todo' }), ...WORK);
  assert.equal(r.code, 0);
  assert.ok(r.err.includes('缺少 summary'));
  r = run(mk({ status: 'todo', summary: '字'.repeat(61) }), ...WORK);
  assert.equal(r.code, 0);
  assert.ok(r.err.includes('超過 60 字'));
  r = run(mk({ status: 'done', summary: 'A' }), ...WORK);
  assert.equal(r.code, 0);
  assert.ok(r.err.includes('status'));
  r = run(mk({ status: 'todo', summary: '字'.repeat(60) }), ...WORK);
  assert.equal(r.code, 0);
  assert.equal(r.err, '');
});

test('work --check：有警告 exit 1，沒有 exit 0', () => {
  const mk = (fields) => project({ 'context/work/a.md': wf(fields) });
  assert.equal(run(mk({ status: 'todo' }), ...WORK, '--check').code, 1);
  assert.equal(run(mk({ status: 'x', summary: 'A' }), ...WORK, '--check').code, 1);
  assert.equal(run(mk({ status: 'blocked', summary: 'A' }), ...WORK, '--check').code, 0);
});

test('work：branch 留空印 -', () => {
  const root = project({ 'context/work/a.md': '---\nstatus: todo\nbranch:\nsummary: A\n---\n' });
  const r = run(root, ...WORK);
  assert.equal(r.code, 0);
  assert.ok(r.out.includes('· todo · - · A'));
});

test('work：summary 跨多行 exit 2', () => {
  const root = project({ 'context/work/a.md': '---\nstatus: todo\nsummary: >\n  很長\n---\n' });
  assert.equal(run(root, ...WORK).code, 2);
});

test('work：舊用法（多給 progress 檔）exit 2 並說明不再寫入', () => {
  const root = project({ 'context/progress.md': '# P\n', 'context/work/a.md': wf({ status: 'todo', summary: 'A' }) });
  const r = run(root, ...WORK, 'context/progress.md');
  assert.equal(r.code, 2);
  assert.ok(r.err.includes('work 不再寫入 progress 檔，只印出清單'));
  assert.equal(readFileSync(join(root, 'context/progress.md'), 'utf8'), '# P\n');
});

test('usage 含 work，不含 status', () => {
  const r = run(project(), 'nope');
  assert.equal(r.code, 2);
  assert.ok(r.err.includes('work <dir> [--check]'));
  assert.ok(!r.err.includes('status'));
});
