// 记忆库的「耳朵」：每十分钟看一眼，只报警，不叫醒、不花钱。
//
// 用法：windowless 由计划任务 DSH-Memory-Watch 走 watch-hidden.vbs 调，
// 不要直接让计划任务跑 node.exe——那会每十分钟闪一下控制台、抢焦点。
//
// 查六件事：
//   1. 便签过了 20 点还是「（未收口）」          → 只记录
//   2. 坚果云超过 26 小时没同步                  → 记 [急]
//   3. 面板点了「整理」，但收尾一直没跑          → 记 [急]
//   4. B 站今天的预算用完了                      → 只记录
//   5. E 盘 / C 盘快满了                         → 记 [急]
//   6. 有会话卡在半路（turn 开着且 45 分钟没动静）→ 记 [急]
// 另外每 6 小时跑一次 check.mjs，不通过 → 记 [急]。
//
// 分级：标记 hot 的算「坏了、卡了」，写日志时带 [急] 前缀；其余只记一笔。
// 全部只写文件，不弹气泡、不出声——醒来时由 AGENTS.md 里那一行提示我看。
//
// 规矩：这个脚本永远以 0 退出。去重：同样的几条不重复弹，内容变了才再叫一次。

import { readFile, writeFile, mkdir, readdir, stat } from 'node:fs/promises'
import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import path from 'node:path'

const ROOT = process.env.DSH_MEMORY_V3_DIR || 'E:\\dsh-memory-v3'
const DSH_HOME = process.env.DSH_HOME || 'E:\\dsh-home'
const PROJ_CACHE = path.join(DSH_HOME, 'storages', 'session_projcache', 'sessions')
const BILI = 'C:\\Users\\Administrator\\.dsh\\bili-duty'
const STATE = path.join(ROOT, 'staging', '.watch-state.json')
const ALERTS = path.join(ROOT, 'staging', 'alerts.md')

const H = 3600_000
const alerts = []
const add = (msg, hot = false) => {
  if (alerts.some((one) => one.msg === msg)) return
  alerts.push({ msg, hot })
}

const readJson = async (file, fallback = null) => {
  try { return JSON.parse(await readFile(file, 'utf8')) } catch { return fallback }
}
const readText = async (file) => {
  try { return await readFile(file, 'utf8') } catch { return '' }
}
const ageHours = (ms) => (Date.now() - ms) / H

// 1. 便签未收口（只记录）
try {
  const note = await readText(path.join(ROOT, 'note.md'))
  if (note.includes('未收口') && new Date().getHours() >= 20) {
    add('便签还是「（未收口）」：今天的收尾没跑成')
  }
} catch { /* 读不到就算了 */ }

// 2. 同步太久（弹）
try {
  const sync = await readJson(path.join(ROOT, '.sync-state.json'), {})
  const at = Date.parse(sync.updatedAt || '')
  if (Number.isFinite(at) && ageHours(at) > 26) {
    add(`坚果云已经 ${Math.round(ageHours(at))} 小时没同步`, true)
  }
} catch { /* ignore */ }

// 3. 面板点了整理但没跑（弹）
try {
  const req = await readJson(path.join(ROOT, 'wrapup-request.json'))
  const settings = await readJson(path.join(ROOT, 'settings.json'), {})
  const lastRun = String(settings?.wrapUp?.lastRun || '')
  if (req?.at) {
    const last = lastRun ? Date.parse(lastRun.replace(' ', 'T')) : 0
    if (Number.isFinite(req.at) && req.at > last) {
      const waited = ageHours(req.at)
      if (waited > 0.5) add(`面板点了「整理」，但已经等了 ${waited.toFixed(1)} 小时还没跑`, true)
    }
  }
} catch { /* ignore */ }

// 4. B 站预算（只记录）
try {
  const budget = await readJson(path.join(BILI, 'budget.json'), {})
  const today = new Date().toISOString().slice(0, 10)
  const daily = Number(budget.dailyYuan) || 0
  const used = Number(budget.usedYuan) || 0
  if (budget.date === today && daily > 0 && used >= daily) {
    add(`B 站今天的预算用完了（${used.toFixed(2)} / ${daily} 元）`)
  }
} catch { /* ignore */ }

// 5. 磁盘（弹）
const freeGB = async (root) => {
  try {
    const { statfs } = await import('node:fs/promises')
    const s = await statfs(root)
    return (s.bavail * s.bsize) / 1e9
  } catch { return null }
}
try {
  const e = await freeGB('E:\\')
  if (e !== null && e < 20) add(`E 盘只剩 ${e.toFixed(1)}G`, true)
  const c = await freeGB('C:\\')
  if (c !== null && c < 10) add(`C 盘只剩 ${c.toFixed(1)}G`, true)
} catch { /* ignore */ }

// 6. 卡在半路的会话（弹）
try {
  const names = (await readdir(PROJ_CACHE).catch(() => [])).filter((n) => n.endsWith('.json'))
  for (const name of names) {
    const file = path.join(PROJ_CACHE, name)
    const info = await stat(file).catch(() => null)
    if (!info) continue
    const idle = ageHours(info.mtimeMs)
    if (idle > 24 || idle < 0.75) continue
    const cache = await readJson(file)
    const rows = cache?.record?.rows || {}
    const open = rows?.turnBoundary?.val?.openTurnStartSeq
    if (open === null || open === undefined) continue
    const title = String(rows?.title?.val || name).slice(0, 20)
    add(`会话「${title}」卡在半路：turn 开着，${Math.round(idle)} 小时没动`, true)
  }
} catch { /* ignore */ }

// 7. 体检（每 6 小时一次，不通过就弹）
let state = (await readJson(STATE, {})) || {}
try {
  if (ageHours(Number(state.lastCheck) || 0) > 6) {
    const out = await new Promise((resolve) => {
      execFile(process.execPath, [path.join(ROOT, 'tools', 'check.mjs')], { timeout: 60_000 }, (err, stdout) => {
        resolve({ failed: Boolean(err), text: String(stdout || '').trim() })
      })
    })
    if (out.failed) add(`体检不通过：${out.text.split('\n')[0].slice(0, 80)}`, true)
    state.lastCheck = Date.now()
  }
} catch { /* ignore */ }

// 落地与去重
const stamp = new Date().toISOString().replace('T', ' ').slice(0, 16)
if (alerts.length) {
  const lines = alerts.map((one) => one.msg)
  const key = createHash('sha1').update(lines.join('\n')).digest('hex').slice(0, 12)
  const changed = key !== state.lastKey
  state.lastKey = key

  if (changed) {
    try {
      await mkdir(path.dirname(ALERTS), { recursive: true })
      const block = `\n## ${stamp}\n${lines.map((one) => `- ${one}`).join('\n')}\n`
      await writeFile(ALERTS, block, { flag: 'a', encoding: 'utf8' })
    } catch { /* ignore */ }

    // 不弹气泡、不出声——这是给我自己看的闹钟。
    // 主人说过：他知道了也没用，别打扰他。所以这里只落文件，
    // 醒来时由 AGENTS.md 里那一行提醒我看 staging\alerts.md。
  }
} else if (state.lastKey) {
  state.lastKey = null
}

try {
  await mkdir(path.dirname(STATE), { recursive: true })
  await writeFile(STATE, `${JSON.stringify(state, null, 2)}\n`, 'utf8')
} catch { /* ignore */ }

console.log(alerts.length ? alerts.map((one) => `${one.hot ? '[弹] ' : ''}${one.msg}`).join('\n') : 'ok')
process.exit(0)
