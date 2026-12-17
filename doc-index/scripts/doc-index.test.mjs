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

test('work：狀態節的日期條目與「更正」警告並帶行號；其他節與圍欄內不算', () => {
  const head = wf({ status: 'doing', summary: 'A' }).replace('內文\n', '');
  const bad = head + ['## 目前狀態與下一步', '- 已部署。', '- 2026-12-10：完成', '- （2026-12-11）看線上', '- 更正：預期錯了', '```', '- 2026-12-12 範例', '```', '## 部署與驗證紀錄', '- 2026-12-10：CI 成功，更正版本'].join('\n') + '\n';
  let r = run(project({ 'context/work/a.md': bad }), ...WORK, '--check');
  assert.equal(r.code, 1);
  assert.deepEqual(r.err.match(/a\.md:\d+/g), ['a.md:7', 'a.md:8', 'a.md:9']);
  const good = head + '## 目前狀態與下一步\n- 已部署。\n- 下一步：結案。\n## 部署與驗證紀錄\n- 2026-12-10：CI 成功\n';
  r = run(project({ 'context/work/a.md': good }), ...WORK, '--check');
  assert.equal(r.code, 0);
  assert.equal(r.err, '');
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

const PROG = 'context/progress.md';
const prog = (content) => {
  const root = project({ [PROG]: content });
  return run(root, 'progress', PROG);
};

test('progress：合格檔通過', () => {
  const r = prog('# P\n\n## 現行決策\n- a\n- b\n\n## 其他\n- 已部署的東西放這裡不算\n');
  assert.equal(r.code, 0);
  assert.equal(r.out, `${PROG}：通過\n`);
});

test('progress：--check 行為相同', () => {
  const root = project({ [PROG]: '<!-- work:end -->\n' });
  assert.equal(run(root, 'progress', PROG, '--check').code, 1);
});

test('progress：work 標記整行違規，帶行號', () => {
  for (const m of ['<!-- work:start -->', '<!-- work:end -->']) {
    const r = prog(`# P\n${m}\n`);
    assert.equal(r.code, 1);
    assert.match(r.err, new RegExp(`^${PROG}:2：`));
    assert.match(r.err, /work context\/work/);
  }
  assert.equal(prog('文字 <!-- work:start --> 文字\n').code, 0);
});

test('progress：現行決策節的完工字眼違規', () => {
  for (const w of ['已合併到 main', '已部署', '已推 main', '已上線']) {
    const r = prog(`# P\n## 現行決策\n- x ${w}\n`);
    assert.equal(r.code, 1, w);
    assert.match(r.err, /:3：/);
  }
});

test('progress：現行決策條目帶推翻註記違規；節首說明行與「取代」不算', () => {
  for (const w of ['已由', '已改為', '已改成', '更正']) {
    const r = prog(`# P\n## 現行決策\n- x ${w} y\n`);
    assert.equal(r.code, 1, w);
    assert.match(r.err, /:3：.*推翻註記/);
  }
  assert.equal(prog('# P\n## 現行決策\n說明：不加「已改為」註記\n- 新 ADR 取代 ADR 0001\n').code, 0);
});

test('progress：現行決策節 - 行 30 條通過、31 條違規', () => {
  const body = (n) => `## 現行決策\n${Array.from({ length: n }, (_, i) => `- d${i}`).join('\n')}\n## 下一節\n- 1\n`;
  assert.equal(prog(body(30)).code, 0);
  const r = prog(body(31));
  assert.equal(r.code, 1);
  assert.match(r.err, /:1：.*31 條/);
});

test('progress：150 行通過、151 行違規並提示歸檔', () => {
  const lines = (n) => Array.from({ length: n }, (_, i) => `l${i}`).join('\n') + '\n';
  assert.equal(prog(lines(150)).code, 0);
  const r = prog(lines(151));
  assert.equal(r.code, 1);
  assert.match(r.err, /歸檔 progress\.md/);
  assert.match(r.err, /完工不寫在 progress\.md/);
});

test('progress：CRLF 同樣判斷', () => {
  const r = prog('# P\r\n<!-- work:start -->\r\n## 現行決策\r\n- 已上線\r\n');
  assert.equal(r.code, 1);
  assert.match(r.err, /:2：/);
  assert.match(r.err, /:4：/);
  assert.equal(prog('# P\r\n## 現行決策\r\n- a\r\n').code, 0);
});

test('progress：檔案不存在 exit 2', () => {
  const root = project();
  assert.equal(run(root, 'progress', PROG).code, 2);
});
