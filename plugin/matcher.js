// matcher.js v5 —— 覆盖率按全部查询双字算 + 必须有高稀有命中
import { readFileSync } from 'node:fs'
import path from 'node:path'

const STOP = ['怎么','什么','为什么','如何','多少','要不要','有没有','是不是','能不能',
  '时候','一下','可以','应该','需要','的话','我们','你们','还是','或者','因为','所以',
  '但是','而且','这个','那个','这种','那种','一个','一种']
function clean(s) {
  let t = String(s || '')
  for (const w of STOP) t = t.split(w).join(' ')
  return t.replace(/[\s的了吗呢吧啊呀哦嗯、，。；：？！"'（）()\[\]`*#\-|]+/g, ' ')
}
function grams(s) {
  const t = clean(s).replace(/\s+/g, '')
  const out = []
  for (let i = 0; i < t.length - 1; i += 1) out.push(t.slice(i, i + 2))
  return [...new Set(out)]
}
export function loadEntries(file) {
  const text = readFileSync(file, 'utf8')
  return text.split(/^## /m).slice(1).map((b) => {
    const lines = b.split('\n')
    const title = (lines[0] || '').trim()
    const body = lines.slice(1).join('\n')
    return {
      num: title.split('·')[0].trim(),
      title,
      cond: ((body.match(/- 条件：(.+)/) || [])[1] || '').trim(),
    }
  }).filter((e) => e.num && e.cond)
}
const UNKNOWN_IDF = 4.0     // 库外双字按中等权重算，没命中会稀释覆盖率
export class TriggerIndex {
  constructor(file, opts = {}) {
    this.entries = loadEntries(file)
    this.threshold = opts.threshold ?? 0.40
    this.strongIdf = opts.strongIdf ?? 4.5
    this.corpus = this.entries.map((e) => ({ ...e, g: grams(e.title + ' ' + e.title + ' ' + e.cond) }))
    const df = new Map()
    for (const e of this.corpus) for (const gg of new Set(e.g)) df.set(gg, (df.get(gg) || 0) + 1)
    const N = this.corpus.length
    this.idf = new Map()
    for (const [gg, c] of df) this.idf.set(gg, Math.log((N + 1) / (c + 1)) + 1)
    this.sets = this.corpus.map((e) => new Set(e.g))
  }
  best(text, limit = 2) {
    const q = grams(text)
    if (!q.length) return []
    const w = q.map((gg) => [gg, this.idf.get(gg) ?? UNKNOWN_IDF])
    const total = w.reduce((a, [, x]) => a + x, 0) || 1
    const scored = []
    for (let i = 0; i < this.sets.length; i += 1) {
      let hit = 0
      let strong = 0
      for (const [gg, x] of w) {
        if (this.sets[i].has(gg)) { hit += x; if (x >= this.strongIdf) strong += 1 }
      }
      if (strong < 1) continue
      const cov = hit / total
      if (cov >= this.threshold) scored.push({ ...this.entries[i], score: cov, strong })
    }
    scored.sort((a, b) => b.score - a.score)
    return scored.slice(0, limit)
  }
}
export const DEFAULT_JUDGE = path.join('E:\\dsh-memory-v3', 'judgments.md')