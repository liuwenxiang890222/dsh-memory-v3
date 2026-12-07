// 会话落盘：把 DSH 的 jsonl.zstd 会话转成 v3 的原文 markdown（逐轮 + 段锚点）。
// 用法：node save.mjs
// 幂等：已归档且源文件未更新的会话会跳过；源更新了会重新生成。

import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const MEMORY_DIR = process.env.DSH_MEMORY_V3_DIR || 'E:\\dsh-memory-v3';
const DSH_HOME = process.env.DSH_HOME || 'E:\\dsh-home';
const DSH_ROOT = path.join(DSH_HOME, 'sessions');
const OUT_DIR = path.join(MEMORY_DIR, 'sessions');
const INDEX_PATH = path.join(OUT_DIR, 'index.json');
const SETTINGS_PATH = path.join(MEMORY_DIR, 'settings.json');
let SEG_SIZE = 10;
let SCOPE = 'all';
try {
  const s = JSON.parse(fs.readFileSync(SETTINGS_PATH, 'utf8'));
  if ([8, 10, 12].includes(Number(s?.save?.segmentRounds))) SEG_SIZE = Number(s.save.segmentRounds);
  if (s?.save?.scope === 'default-workspace') SCOPE = 'default-workspace';
} catch { /* 没有配置就用默认 */ }
const MAGIC = Buffer.from([0x28, 0xb5, 0x2f, 0xfd]);

function readFrames(file) {
  const buf = fs.readFileSync(file);
  const idxs = [];
  let i = 0;
  while ((i = buf.indexOf(MAGIC, i)) !== -1) { idxs.push(i); i += 4; }
  const parts = [];
  for (let k = 0; k < idxs.length; k++) {
    const start = idxs[k];
    const end = k + 1 < idxs.length ? idxs[k + 1] : buf.length;
    try { parts.push(zlib.zstdDecompressSync(buf.subarray(start, end))); } catch { /* skip bad frame */ }
  }
  return Buffer.concat(parts).toString('utf8');
}

function loadIndex() {
  try { return JSON.parse(fs.readFileSync(INDEX_PATH, 'utf8')); } catch { return {}; }
}

const pad2 = (n) => String(n).padStart(2, '0');
const fmtTime = (ts) => {
  const d = new Date(ts);
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
};
const sessionDate = (ts) => {
  const d = new Date(ts);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
};

function buildMarkdown(events, title) {
  const turns = [];
  let cur = null;
  for (const e of events) {
    if (e.type === 'turn/start') {
      cur = { turn: e.data.turn, time: e.time, items: [] };
      turns.push(cur);
      continue;
    }
    if (!cur) continue;
    if (e.type === 'user/message') {
      const parts = (e.data.content || []).filter((c) => c.type === 'text').map((c) => c.text);
      const text = parts
        .filter((t) => !t.includes('<system-reminder>'))
        .filter((t) => !t.trimStart().startsWith('Time sampled while preparing'))
        .join('\n').trim();
      if (text) cur.items.push({ kind: 'user', time: e.time, text });
    } else if (e.type === 'assistant/message') {
      const content = (e.data.message && e.data.message.content) || [];
      const text = content.filter((c) => c.type === 'text').map((c) => c.text).join('\n');
      if (text.trim()) cur.items.push({ kind: 'assistant', time: e.time, text });
    } else if (e.type === 'tool/call') {
      cur.items.push({ kind: 'tool', time: e.time, name: e.data.name, args: String(e.data.arguments || '').slice(0, 160) });
    } else if (e.type === 'tool/result') {
      const content = (e.data.message && e.data.message.content) || [];
      const text = content.filter((c) => c.type === 'text').map((c) => c.text).join('\n');
      const clipped = text.slice(0, 400) + (text.length > 400 ? `…（省略 ${text.length - 400} 字）` : '');
      cur.items.push({ kind: 'result', time: e.time, text: clipped });
    }
  }
  const kept = turns.filter((t) => t.items.some((i) => i.kind === 'user' || i.kind === 'assistant'));
  let buf = `# ${title}\n\n> 原始会话存档，逐轮。定位靠「文件 + 第几轮到第几轮」，段锚点见下。\n\n`;
  for (let i = 0; i < kept.length; i += SEG_SIZE) {
    const chunk = kept.slice(i, i + SEG_SIZE);
    buf += `<!-- seg: ${chunk[0].turn}-${chunk[chunk.length - 1].turn} -->\n\n`;
    for (const t of chunk) {
      buf += `## 第 ${t.turn} 轮\n\n`;
      for (const it of t.items) {
        if (it.kind === 'user') buf += `**你** ${fmtTime(it.time)}\n\n${it.text}\n\n`;
        else if (it.kind === 'assistant') buf += `**我** ${fmtTime(it.time)}\n\n${it.text}\n\n`;
        else if (it.kind === 'tool') buf += `> 工具 \`${it.name}\` ${it.args}\n>\n`;
        else if (it.kind === 'result') buf += `> 结果：${it.text.replace(/\n/g, '\n> ')}\n>\n`;
      }
      buf += `---\n\n`;
    }
  }
  return buf;
}

const index = loadIndex();
const found = [];
for (const ws of fs.readdirSync(DSH_ROOT, { withFileTypes: true })) {
  if (!ws.isDirectory()) continue;
  if (SCOPE === 'default-workspace' && !ws.name.includes('default-workspace')) continue;
  const wsDir = path.join(DSH_ROOT, ws.name);
  for (const s of fs.readdirSync(wsDir, { withFileTypes: true })) {
    if (!s.isDirectory() || !s.name.startsWith('session-')) continue;
    const z = path.join(wsDir, s.name, 'session.v4.jsonl.zstd');
    if (!fs.existsSync(z)) continue;
    found.push({ id: s.name, path: z, mtime: fs.statSync(z).mtimeMs });
  }
}
found.sort((a, b) => a.mtime - b.mtime);

let added = 0;
let updated = 0;
for (const item of found) {
  const known = index[item.id];
  const targetPath = known ? path.join(OUT_DIR, known) : null;
  if (targetPath && fs.existsSync(targetPath)) {
    const targetMtime = fs.statSync(targetPath).mtimeMs;
    if (item.mtime <= targetMtime) continue;
  }
  const raw = readFrames(item.path);
  let meta = null;
  const events = [];
  for (const line of raw.split('\n').filter(Boolean)) {
    try {
      const o = JSON.parse(line);
      if (o.type === 'session') meta = o;
      events.push(o);
    } catch { /* skip */ }
  }
  if (!meta || !meta.createdAt) continue;
  const date = sessionDate(meta.createdAt);
  let filename = known;
  if (!filename) {
    const used = Object.values(index).filter((f) => f.startsWith(date + '_')).length;
    filename = `${date}_${pad2(used + 1)}.md`;
  }
  const title = `${date} · 会话 ${filename.slice(date.length + 1, -3)}`;
  fs.writeFileSync(path.join(OUT_DIR, filename), buildMarkdown(events, title), 'utf8');
  index[item.id] = filename;
  if (known) { updated++; console.log(`~ ${filename}  (源更新，重新生成)`); }
  else { added++; console.log(`+ ${filename}  <- ${item.id.slice(0, 24)}`); }
}
fs.writeFileSync(INDEX_PATH, JSON.stringify(index, null, 2), 'utf8');
console.log(`\n新增 ${added}，更新 ${updated}，索引中共 ${Object.keys(index).length} 个会话。`);
