// 按关键词找判断：返回命中的条目和指针，不返回正文。
// 用法：node find.mjs <关键词>

import fs from 'node:fs';
import path from 'node:path';

const FILE = path.join(process.env.DSH_MEMORY_V3_DIR || 'E:\\dsh-memory-v3', 'judgments.md');
const q = process.argv.slice(2).join(' ').trim();
if (!q) {
  console.log('用法: node find.mjs <关键词>');
  process.exit(0);
}
const text = fs.readFileSync(FILE, 'utf8');
const blocks = text.split(/^## /m).slice(1);
const hits = blocks.filter((b) => b.includes(q));
if (!hits.length) {
  console.log(`没找到「${q}」`);
  process.exit(0);
}
for (const b of hits) {
  const lines = b.split('\n').map((l) => l.trim()).filter(Boolean);
  console.log('## ' + lines[0]);
  for (const l of lines.slice(1)) {
    if (/^- (条件|判断|出处|状态)：/.test(l)) console.log('  ' + l);
  }
  console.log('');
}
console.log(`共 ${hits.length} 条。`);
