// 记忆库体检：判断六要素、出处可查、便签四行、原文有锚点。
// 用法：node check.mjs     退出码 0 = 通过，1 = 有问题。

import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.env.DSH_MEMORY_V3_DIR || 'E:\\dsh-memory-v3';
const JUDGE = path.join(ROOT, 'judgments.md');
const NOTE = path.join(ROOT, 'note.md');
const problems = [];

// 1. 判断
const jtext = fs.readFileSync(JUDGE, 'utf8');
const blocks = jtext.split(/^## /m).slice(1);
const VALID = ['候选', '用过', '验过', '被推翻'];
for (const block of blocks) {
  const head = block.split('\n')[0].trim();
  const id = head.split('·')[0].trim();
  for (const k of ['条件', '判断', '出处', '失效', '状态']) {
    if (!new RegExp(`- ${k}：`).test(block)) problems.push(`${id} 缺「${k}」`);
  }
  const m = block.match(/- 状态：(.+)/);
  if (m && !VALID.includes(m[1].trim())) problems.push(`${id} 状态值不合法：${m[1].trim()}`);
  const src = block.match(/- 出处：sessions\/([^\s]+\.md)\s*第\s*([^\n]+)/);
  if (src) {
    const f = path.join(ROOT, 'sessions', src[1]);
    if (!fs.existsSync(f)) {
      problems.push(`${id} 出处文件不存在：${src[1]}`);
    } else {
      const text = fs.readFileSync(f, 'utf8');
      const nums = [...src[2].matchAll(/\d+/g)].map((x) => +x[0]);
      for (const n of nums) {
        if (!text.includes(`## 第 ${n} 轮`)) {
          problems.push(`${id} 出处 ${src[1]} 里没有第 ${n} 轮`);
          break;
        }
      }
    }
  } else if (/- 出处：sessions\//.test(block)) {
    problems.push(`${id} sessions 出处格式不对（要写成 sessions/xxx.md 第 a–b 轮）`);
  }
}

// 2. 便签
const ntext = fs.readFileSync(NOTE, 'utf8');
for (const k of ['和谁', '什么时间', '干了什么', '到什么进度']) {
  if (!new RegExp(`- ${k}：`).test(ntext)) problems.push(`便签缺「${k}」`);
}
const noteItems = ntext.split('\n').filter((l) => l.trim().startsWith('- '));
if (noteItems.length !== 4) problems.push(`便签不是四行（现在 ${noteItems.length} 行）`);

// 3. 原文锚点
const dir = path.join(ROOT, 'sessions');
for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.md'))) {
  const text = fs.readFileSync(path.join(dir, f), 'utf8');
  if (!/<!-- seg: \d+-\d+ -->/.test(text)) problems.push(`${f} 没有段锚点`);
}

if (problems.length) {
  console.log(`✗ ${problems.length} 个问题：`);
  for (const p of problems) console.log('  - ' + p);
  process.exitCode = 1;
} else {
  console.log('✓ 体检通过：判断六要素齐、出处可查、便签四行、原文有锚点。');
}
