#!/usr/bin/env node
// 會持續增長的紀錄文件的索引工具（無相依套件，Node ≥ 18）。
//
//   doc-index.mjs adr [dir] [--check]
//     由 dir（預設 docs/adr）底下每篇 NNNN-*.md 的 frontmatter 與標題產生 dir/README.md。
//   doc-index.mjs toc <file> [--check]
//     把 file 內 <!-- toc:start --> 與 <!-- toc:end --> 之間換成 `##` 標題清單（附行號），
//     讓 AI 讀到 <!-- toc:end --> 為止，再用 offset 只讀需要的那一節。
//
//   doc-index.mjs work <dir> [--check]
//     讀 dir（context/work）底下每份 *.md 的 frontmatter（status、branch、summary），
//     依檔名排序，每份一行印到 stdout；不寫任何檔案（progress.md 不由工具改寫）。
//     「## 目前狀態與下一步」節有開頭是日期的條目或「更正」時警告。
//     summary 缺漏或超過 60 字、status 不是 todo／doing／blocked 會在 stderr 警告；
//     加 --check 時有警告即 exit 1。
//
//   doc-index.mjs progress <file> [--check]
//     檢查 context/progress.md 沒被完工紀錄撐大（--check 行為相同）：
//     整行 work:start／work:end 標記、「## 現行決策」節出現完工字眼、條目帶推翻註記或超過 30 條 `- `、全檔超過 150 行
//     都算違規；每條印到 stderr（<file>:<行號>：<訊息>），有違規 exit 1，否則印「<file>：通過」。
//
// --check：adr、toc 只比對不寫檔，索引過期時 exit 1；work 有警告時 exit 1。
// exit code：0 正常；1 --check 發現索引過期；2 錯誤（參數、檔案、標記、frontmatter 格式）。
import { readFileSync, writeFileSync, readdirSync, existsSync } from 'node:fs';
import { join, basename, relative } from 'node:path';

class UserError extends Error {}
const fail = (msg) => {
  throw new UserError(msg);
};

const norm = (s) => s.replace(/\r\n/g, '\n');

function readText(path) {
  try {
    return readFileSync(path, 'utf8');
  } catch (e) {
    if (e.code === 'ENOENT') fail(`找不到檔案：${path}`);
    fail(`無法讀取 ${path}：${e.message}`);
  }
}

/** 逐行標記是否位於程式碼圍欄內（含圍欄開閉行本身）。同符號且長度不小於開頭者才關閉。 */
function fenceMask(lines) {
  let open = null; // { ch, len }
  return lines.map((l) => {
    if (open) {
      const m = l.match(/^\s{0,3}(`{3,}|~{3,})\s*$/);
      if (m && m[1][0] === open.ch && m[1].length >= open.len) open = null;
      return true;
    }
    const m = l.match(/^\s{0,3}(`{3,}|~{3,})/);
    if (m) {
      open = { ch: m[1][0], len: m[1].length };
      return true;
    }
    return false;
  });
}

const unquote = (v) => {
  const m = v.match(/^(["'])(.*)\1$/);
  return (m ? m[2] : v).trim();
};

function frontmatter(text, name) {
  const m = text.match(/^---\n([\s\S]*?)\n---\n?/);
  if (!m) return { meta: {}, body: text };
  const meta = {};
  const fm = m[1].split('\n');
  fm.forEach((line, i) => {
    const kv = line.match(/^([\w-]+):\s*(.*)$/);
    if (kv) {
      const raw = kv[2].trim();
      if (/^[>|][+-]?\d*$/.test(raw) || /^\s+\S/.test(fm[i + 1] ?? '')) {
        fail(`${name}：frontmatter 的 ${kv[1]} 不可跨多行（請寫成單行，不要用 >、| 或縮排續行）`);
      }
      const v = unquote(raw);
      if (v) meta[kv[1]] = v;
    }
  });
  return { meta, body: text.slice(m[0].length) };
}

const cell = (s) => s.replace(/\|/g, '\\|').replace(/\s+/g, ' ').trim();

/** 沒寫 summary 時退而取第一段的第一句，最多 60 字。圍欄內容與引用、清單、表格等段落不取。 */
function fallbackSummary(lines) {
  const mask = fenceMask(lines);
  const text = lines.map((l, i) => (mask[i] ? '' : l)).join('\n');
  const skip = /^(>|```|~~~|-|\*|\||<!--)/;
  const para =
    text
      .split(/\n\s*\n/)
      .map((p) => p.trim())
      .find((p) => p && !p.startsWith('#') && !skip.test(p)) ?? '';
  // 英文標點後要接空白才算句尾，避免切到網址與版本號（players.pokemon-card.com、8.0.0）
  const first = para.split(/(?<=[。！？])|(?<=[.!?])(?=\s)/)[0] ?? '';
  return first.length > 60 ? first.slice(0, 59) + '…' : first;
}

function adrIndex(dir) {
  let names;
  try {
    names = readdirSync(dir);
  } catch (e) {
    if (e.code === 'ENOENT') fail(`找不到目錄：${dir}`);
    fail(`無法讀取目錄 ${dir}：${e.message}`);
  }
  const files = names.filter((f) => /^\d{4}-.*\.md$/.test(f)).sort();
  const rows = files.map((f) => {
    const { meta, body } = frontmatter(norm(readText(join(dir, f))), f);
    const bl = body.split('\n');
    const mask = fenceMask(bl);
    const ti = bl.findIndex((l, i) => !mask[i] && /^#\s+(.+)$/.test(l));
    const title = ti >= 0 ? bl[ti].replace(/^#\s+/, '').trim() : f;
    const rest = ti >= 0 ? bl.filter((_, i) => i !== ti) : bl;
    const status = meta['superseded-by'] ? `已被 ${meta['superseded-by']} 取代` : (meta.status ?? '');
    if (!meta.summary) console.error(`警告：${f} 缺少 summary，改用第一段的第一句`);
    const summary = meta.summary || fallbackSummary(rest);
    return `| ${f.slice(0, 4)} | [${cell(title)}](${f}) | ${cell(status)} | ${cell(summary)} |`;
  });
  return [
    '# ADR 索引',
    '',
    '<!-- 由 doc-index.mjs adr 產生，請勿手改；改 ADR 的 frontmatter（summary、status、superseded-by）後重跑。 -->',
    '',
    '| # | 標題 | 狀態 | 摘要 |',
    '|---|------|------|------|',
    ...rows,
    ''
  ].join('\n');
}

const START = '<!-- toc:start -->';
const END = '<!-- toc:end -->';

function renderToc(lines, s, e, headings) {
  const toc = headings.map((h) => `- L${h.line} ${h.text}`);
  return [...lines.slice(0, s + 1), ...toc, ...lines.slice(e)];
}

/** 整行（忽略行尾空白）等於 mark 的第一行索引，找不到為 -1。 */
function markerIndex(lines, mark) {
  return lines.findIndex((l) => l.trimEnd() === mark);
}

/** raw 為原檔內容；回傳換成新目錄後的內容，換行風格（LF／CRLF）與原檔相同。 */
function withToc(raw) {
  const eol = raw.includes('\r\n') ? '\r\n' : '\n';
  const lines = norm(raw).split('\n');
  const s = markerIndex(lines, START);
  const e = markerIndex(lines, END);
  if (s < 0) fail(`找不到 ${START} 標記`);
  if (e < 0) fail(`找不到 ${END} 標記`);
  if (e < s) fail(`標記順序錯誤：${END} 在 ${START} 之前`);
  const scan = (ls) => {
    const mask = fenceMask(ls);
    const out = [];
    ls.forEach((l, i) => {
      const m = !mask[i] && l.match(/^##\s+(.+)$/);
      if (m) out.push({ line: i + 1, text: m[1].trim() });
    });
    return out;
  };
  // 目錄本身的行數會推移後面標題的行號：先放佔位，再以最終位置重算一次（標題數不變，行數不變）。
  const draft = renderToc(lines, s, e, scan(lines).map((h) => ({ ...h, line: 0 })));
  const ds = draft.findIndex((l) => l.trimEnd() === START);
  const de = draft.findIndex((l) => l.trimEnd() === END);
  return renderToc(draft, ds, de, scan(draft)).join('\n').replace(/\n/g, eol);
}

const WORK_STATUS = ['todo', 'doing', 'blocked'];

const WORK_STATUS_HEADING = '## 目前狀態與下一步';

/** 「目前狀態與下一步」節中，開頭是日期的條目或含「更正」的行號（圍欄內不算）。 */
function statusLogLines(text) {
  const lines = text.split('\n');
  const fence = fenceMask(lines);
  const out = [];
  let inStatus = false;
  lines.forEach((l, i) => {
    if (fence[i]) return;
    if (l.startsWith('## ')) inStatus = l.trim() === WORK_STATUS_HEADING;
    else if (inStatus && (/^\s*[-*]\s*(\(|（)?\d{4}-\d{2}-\d{2}/.test(l) || l.includes('更正'))) out.push(i + 1);
  });
  return out;
}

/** 回傳 { rows, warned }：每份 work 檔一行；警告印到 stderr。 */
function workRows(dir) {
  let names;
  try {
    names = readdirSync(dir);
  } catch (e) {
    if (e.code === 'ENOENT') fail(`找不到目錄：${dir}`);
    fail(`無法讀取目錄 ${dir}：${e.message}`);
  }
  let warned = false;
  const warn = (msg) => {
    warned = true;
    console.error(`警告：${msg}`);
  };
  const rel = relative(process.cwd(), dir).split('\\').join('/');
  const rows = names
    .filter((f) => f.endsWith('.md'))
    .sort()
    .map((f) => {
      const text = norm(readText(join(dir, f)));
      const { meta } = frontmatter(text, f);
      for (const n of statusLogLines(text)) {
        warn(`${f}:${n} 的「目前狀態與下一步」有帶日期的條目或「更正」；這節每次整節改寫，紀錄寫在「部署與驗證紀錄」節`);
      }
      if (!meta.summary) warn(`${f} 缺少 summary`);
      else if ([...meta.summary].length > 60) warn(`${f} 的 summary 超過 60 字`);
      if (!WORK_STATUS.includes(meta.status ?? '')) {
        warn(`${f} 的 status「${meta.status ?? ''}」不是 ${WORK_STATUS.join('／')}`);
      }
      const link = rel && rel !== '.' ? `${rel}/${f}` : f;
      const field = (v) => cell(v ?? '') || '-';
      return `- [${f.slice(0, -3)}](${link}) · ${field(meta.status)} · ${field(meta.branch)} · ${field(meta.summary)}`;
    });
  return { rows, warned };
}

const PROGRESS_MAX_LINES = 150;
const DECISION_MAX_ITEMS = 30;
const DONE_WORDS = ['已合併到 main', '已部署', '已推 main', '已上線'];
const SUPERSEDE_WORDS = ['已由', '已改為', '已改成', '更正'];

/** 回傳違規清單 [{ line, msg }]。 */
function progressViolations(text) {
  const lines = norm(text).split('\n');
  if (lines.length && lines[lines.length - 1] === '') lines.pop();
  const out = [];
  lines.forEach((l, i) => {
    const t = l.trim();
    if (t === '<!-- work:start -->' || t === '<!-- work:end -->') {
      out.push({ line: i + 1, msg: `不要放 ${t}；進行中清單改用 doc-index.mjs work context/work 現場印出` });
    }
  });
  const start = lines.findIndex((l) => /^##\s+現行決策\s*$/.test(l));
  if (start >= 0) {
    let end = lines.findIndex((l, i) => i > start && /^##\s/.test(l));
    if (end < 0) end = lines.length;
    let items = 0;
    for (let i = start + 1; i < end; i++) {
      const hit = DONE_WORDS.find((w) => lines[i].includes(w));
      if (hit) out.push({ line: i + 1, msg: `「現行決策」不記完工（含「${hit}」）；完工記在 tracker 或 git log` });
      const sw = lines[i].startsWith('- ') && SUPERSEDE_WORDS.find((w) => lines[i].includes(w));
      if (sw) out.push({ line: i + 1, msg: `「現行決策」不加推翻註記（含「${sw}」）；把這行改寫成現在的規則或刪掉，舊版本看 git` });
      if (lines[i].startsWith('- ')) items++;
    }
    if (items > DECISION_MAX_ITEMS) {
      out.push({ line: start + 1, msg: `「現行決策」有 ${items} 條，超過 ${DECISION_MAX_ITEMS} 條；已失效的刪除、已寫成 ADR 的改成一行加連結` });
    }
  }
  if (lines.length > PROGRESS_MAX_LINES) {
    out.push({
      line: PROGRESS_MAX_LINES + 1,
      msg: `全檔 ${lines.length} 行，超過 ${PROGRESS_MAX_LINES} 行；請在這個任務結束前，照 doc-index「歸檔 progress.md」把已完成段落搬到 progress-archive.md。完工不寫在 progress.md`
    });
  }
  return out;
}

function main() {
  const argv = process.argv.slice(2);
  const [cmd, ...rest] = argv;
  const usage = `用法：${basename(process.argv[1])} adr [dir] [--check] | toc <file> [--check] | work <dir> [--check] | progress <file> [--check]`;
  const check = rest.includes('--check');
  const flags = rest.filter((a) => a.startsWith('-') && a !== '--check');
  if (flags.length) fail(`未知的參數：${flags.join(' ')}\n${usage}`);
  const args = rest.filter((a) => !a.startsWith('-'));
  if (rest.filter((a) => a === '--check').length > 1) fail(`--check 重複\n${usage}`);

  const emit = (path, next, prev) => {
    if (prev === next) return console.log(`${path}：已是最新`);
    if (check) {
      console.error(`${path}：索引過期，請執行 doc-index.mjs 更新`);
      process.exit(1);
    }
    writeFileSync(path, next);
    console.log(`${path}：已更新`);
  };

  if (cmd === 'adr') {
    if (args.length > 1) fail(`多餘的參數：${args.slice(1).join(' ')}\n${usage}`);
    const dir = args[0] ?? 'docs/adr';
    const out = join(dir, 'README.md');
    const next = adrIndex(dir);
    emit(out, next, existsSync(out) ? readText(out) : null);
  } else if (cmd === 'toc') {
    if (args.length < 1) fail(`缺少檔案參數\n${usage}`);
    if (args.length > 1) fail(`多餘的參數：${args.slice(1).join(' ')}\n${usage}`);
    const raw = readText(args[0]);
    emit(args[0], withToc(raw), raw);
  } else if (cmd === 'work') {
    if (args.length < 1) fail(`缺少參數：work <dir>\n${usage}`);
    if (args.length > 1) fail(`work 不再寫入 progress 檔，只印出清單；多餘的參數：${args.slice(1).join(' ')}\n${usage}`);
    const { rows, warned } = workRows(args[0]);
    console.log(rows.length ? rows.join('\n') : '（沒有進行中項目）');
    if (check && warned) process.exit(1);
  } else if (cmd === 'progress') {
    if (args.length < 1) fail(`缺少檔案參數\n${usage}`);
    if (args.length > 1) fail(`多餘的參數：${args.slice(1).join(' ')}\n${usage}`);
    const vs = progressViolations(readText(args[0]));
    if (vs.length) {
      for (const v of vs) console.error(`${args[0]}:${v.line}：${v.msg}`);
      process.exit(1);
    }
    console.log(`${args[0]}：通過`);
  } else {
    fail(usage);
  }
}

try {
  main();
} catch (e) {
  console.error(e instanceof UserError ? e.message : `錯誤：${e.message}`);
  process.exit(2);
}
