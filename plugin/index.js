// 记忆库 v3 · Host 侧：只做三件事——
// 1) 打开原文文件夹；2) 读写「整理时间」；3) 收「立即整理」的请求标记。
// 不展示、不解析、不修改任何记忆内容。

import { readFile, writeFile } from 'node:fs/promises'
import { appendFileSync, existsSync } from 'node:fs'
import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import { TriggerIndex } from './matcher.js'

// 注入上下文必须是一条完整 UserMessage：Agent 在 agent.ts:447 直接读 message.source.kind，
// 少了 source 整轮就抛 "Cannot read properties of undefined (reading 'kind')"
// —— 2026-12-13 那次整场会话连挂 10 轮就是缺这个字段。
// kind 用生产者自己的名字（MessageSourceMap 是可扩展的，未知 kind 一律按不透明内容处理）。
function contextMessage(text) {
  return {
    id: randomUUID(),
    role: 'user',
    content: [{ type: 'text', text }],
    source: { kind: 'memory-v3' },
  }
}

// 判断标题本身就以「J-0072 · 」开头，别再打一遍编号（2026-12-13 实测提示成了「J-0072 · J-0072 · …」）。
function hintLabel(best) {
  const title = String(best.title || '').replace(/^J-\d+\s*·\s*/, '')
  return `${best.num} · ${title}`
}


// ---------- 记忆库工具（2026-12-11 加） ----------
function findPython() {
  const fromEnv = String(process.env.DSH_MEMORY_V3_PYTHON || process.env.DSH_SIX_SENSES_PYTHON || '').trim()
  if (fromEnv) return fromEnv
  const local = process.env.LOCALAPPDATA || ''
  for (const ver of ['Python311', 'Python312', 'Python310']) {
    const candidate = path.join(local, 'Programs', 'Python', ver, 'python.exe')
    if (existsSync(candidate)) return candidate
  }
  return 'python'
}
const PY = findPython()

function runScript(script, args, timeoutMs = 120000) {
  return new Promise((resolve) => {
    let out = ''
    let err = ''
    let child
    try {
      child = spawn(PY, [script, ...args], {
        windowsHide: true,
        env: { ...process.env, PYTHONIOENCODING: 'utf-8', DSH_MEMORY_V3_DIR: DIR },
      })
    } catch (error) {
      return resolve({ code: -1, out: '', err: String(error?.message ?? error) })
    }
    child.stdout.on('data', (d) => { out += d.toString('utf8') })
    child.stderr.on('data', (d) => { err += d.toString('utf8') })
    const timer = setTimeout(() => { try { child.kill() } catch { /* 已退 */ } }, timeoutMs)
    child.on('close', (code) => { clearTimeout(timer); resolve({ code, out, err }) })
  })
}

function textTool({ name, description, parameters, execute }) {
  return {
    name,
    description,
    parameters,
    output: {
      schema: { type: 'string' },
      render: (_args, value) => [{ type: 'text', text: String(value) }],
    },
    timeoutMs: 180_000,
    execute,
  }
}

const require = createRequire(import.meta.url)
const PKG_DIR = path.dirname(fileURLToPath(import.meta.url))

let DIR = String(process.env.DSH_MEMORY_V3_DIR || '').trim() || path.resolve(PKG_DIR, '..')
const TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)$/
const liveAgents = []

const settingsFile = () => path.join(DIR, 'settings.json')
const requestFile = () => path.join(DIR, 'wrapup-request.json')

function wakeAgent() {
  for (let i = liveAgents.length - 1; i >= 0; i -= 1) {
    const agent = liveAgents[i]
    try {
      // 同样是完整 UserMessage：裸对象会让下一轮在读 source.kind 时炸掉。
      // 叫醒空闲的 agent 用 followup（排一个回合），inject 只是插进当前步。
      if (agent && typeof agent.followup === 'function') {
        agent.followup(contextMessage('整理记忆库'))
        return true
      }
      if (agent && typeof agent.inject === 'function') {
        agent.inject(contextMessage('整理记忆库'))
        return true
      }
    } catch { /* 试下一个 */ }
  }
  return false
}

async function readJson(file, fallback) {
  try { return JSON.parse(await readFile(file, 'utf8')) } catch { return fallback }
}

async function writeJson(file, value) {
  await writeFile(file, JSON.stringify(value, null, 2) + '\n', 'utf8')
}

function normalizeTimes(input) {
  const list = Array.isArray(input) ? input : []
  const times = list
    .map((t) => String(t ?? '').trim())
    .filter((t) => TIME_RE.test(t))
    .slice(0, 6)
  return times.length ? times : ['12:30', '18:30']
}

const ARRANGE_TITLE = '记忆库每日收尾'
const ARRANGE_PRESET = 'standard'
const ARRANGE_ZONE = 'Asia/Shanghai'

function arrangePrompt(dir) {
  return `记忆库整理（每天按设置的时间自动跑）。库在 \`${dir}\`，规矩先看库里的 \`README.md\`。

四步，都别拖：

1. 落盘：跑 \`${dir}\\tools\\save.mjs\`（node 不在 PATH 就把 DSH 自带的 node 目录加进 PATH），把没归档的会话写进 sessions。
2. 体检：跑 \`${dir}\\tools\\check.mjs\`，有问题先修（缺六要素、出处对不上、便签超四行）。
3. 收异常：读 \`${dir}\\staging\\alerts.md\`，带 \`[急]\` 的能修就修、修不了写一行「没修：原因」；处理完整段移到 \`staging\\alerts-archive\\<日期>-<时间>.md\`，留一个空文件。**不要删内容，只挪走。**
4. 补漏 + 同步：
   - 今天如果有「已经验过但没记下来」的判断，回填一行 \`- 验：\`（写清什么时候、什么数字）；有「被新事实推翻」的，直接改判断或标失效。
   - 跑 \`${dir}\\tools\\sync.mjs\` push 到坚果云；失败写一行「云端同步失败：原因」，**不重试**。
   - 最后 \`pet-say.mjs "整理完了：落盘 X 个会话，回填 Y 条验"\`，数字填真实的；桌宠没接就忽略。

**不要做**：不读全部原文提炼判断（那件事他当场做更准）、不改旧判断、不压缩、不写没失效条件的条目。
结束在会话里留三行：落盘几个会话、回填几条验、同步成功没。`
}

/** 按「分钟」分组：12:30 和 18:30 能合成一条 BYHOUR=12,18 的规则；分钟不同就各开一条。 */
function timeGroups(times) {
  const byMinute = new Map()
  for (const value of times) {
    const hit = /^(\d{2}):(\d{2})$/.exec(String(value))
    if (!hit) continue
    const minute = Number(hit[2])
    if (!byMinute.has(minute)) byMinute.set(minute, new Set())
    byMinute.get(minute).add(Number(hit[1]))
  }
  return [...byMinute.entries()]
    .map(([minute, hours]) => ({ minute, hours: [...hours].sort((a, b) => a - b) }))
    .filter((group) => group.hours.length > 0)
}

/** DTSTART 锚点：取这组时间里**最近的一次**（今天的 18:30 还没到就用今天，别拖到明天）。 */
function nextAnchor(hours, minute) {
  const now = new Date()
  let best = null
  for (const hour of hours) {
    const at = new Date(now.getFullYear(), now.getMonth(), now.getDate(), hour, minute, 0, 0)
    if (at.getTime() <= now.getTime()) at.setDate(at.getDate() + 1)
    if (!best || at.getTime() < best.getTime()) best = at
  }
  const pad = (n) => String(n).padStart(2, '0')
  return `${best.getFullYear()}${pad(best.getMonth() + 1)}${pad(best.getDate())}T${pad(best.getHours())}${pad(best.getMinutes())}00`
}

async function listTasks(svcCtx) {
  const page = await svcCtx.schedule.list({ limit: 500 })
  return Array.isArray(page?.items) ? page.items : []
}

/** 部署：登记工作区 + 按 settings 的时间挂整理任务；只在从来没部署过时创建。 */
async function ensureArrange(svcCtx) {
  try {
    await svcCtx.workspaceRegistry.create(DIR, '记忆库 v3')
  } catch (error) {
    console.warn('[dsh-memory-v3] 登记工作区失败：', error?.message || error)
  }

  try {
    const settings = await readJson(settingsFile(), {})
    const wrap = settings?.wrapUp ?? {}
    const stored = Array.isArray(wrap.scheduleIds) ? wrap.scheduleIds : null

    // 已经部署过：只核对任务还在不在，不重建 —— 用户手动删掉的任务不该被复活
    if (stored) {
      const alive = new Set((await listTasks(svcCtx)).map((task) => String(task.id)))
      const kept = stored.filter((id) => alive.has(String(id)))
      if (kept.length !== stored.length) {
        await writeJson(settingsFile(), { ...settings, wrapUp: { ...wrap, scheduleIds: kept } })
      }
      return
    }

    const groups = timeGroups(normalizeTimes(wrap.times))
    if (!groups.length) return
    const ids = []
    for (const group of groups) {
      const before = new Set((await listTasks(svcCtx)).map((task) => String(task.id)))
      await svcCtx.schedule.create({
        title: ARRANGE_TITLE,
        prompt: arrangePrompt(DIR),
        timing: {
          kind: 'rrule',
          rrule: `DTSTART;TZID=${ARRANGE_ZONE}:${nextAnchor(group.hours, group.minute)}\n` +
            `RRULE:FREQ=DAILY;BYHOUR=${group.hours.join(',')};BYMINUTE=${group.minute}`,
        },
        // 关键：新会话的 cwd 就是记忆库，写库不再需要额外提权
        target: { kind: 'new', create: { cwd: DIR, agentPreset: ARRANGE_PRESET } },
      })
      for (const task of await listTasks(svcCtx)) {
        if (!before.has(String(task.id))) ids.push(String(task.id))
      }
    }
    await writeJson(settingsFile(), { ...settings, wrapUp: { ...wrap, scheduleIds: ids } })
  } catch (error) {
    console.warn('[dsh-memory-v3] 挂整理任务失败：', error?.message || error)
  }
}

export function apply(ctx, config) {
  const configured = String(config?.memoryDir || process.env.DSH_MEMORY_V3_DIR || '').trim()
  if (configured) DIR = configured
  // —— 触发索引：拿每条判断的「条件」当触发词，消息进来时匹配 ——
  // 触发参数全部走 Config（见 cordis.patch.yml 的 trigger 段），别在代码里写死
  const trig = config?.trigger ?? {}
  const triggerEnabled = trig.enabled !== false
  const triggerOptions = {
    threshold: Number(trig.threshold ?? 0.35),
    strongIdf: Number(trig.strongIdf ?? 4.5),
  }
  const dedupe = trig.dedupePerSession !== false
  const maxPerSession = Number(trig.maxPerSession ?? 3)
  let triggerIndex = null
  if (triggerEnabled) {
    try {
      triggerIndex = new TriggerIndex(path.join(DIR, 'judgments.md'), triggerOptions)
    } catch (error) {
      console.warn('[dsh-memory-v3] 触发索引没建起来：', error?.message || error)
    }
  }
  const hinted = new Map()   // agentId -> Set(判断编号)
  const hintCount = new Map()

  // 根上直接监听：已有的 agent（agent/created 不会为它们再触发）也能收到
  const rootDispose = ctx.effect(() => {
    const off = ctx.on('agent/pre-step', async (payload, next) => {
      const decision = await next()
      if (!decision || decision.kind !== 'enter') return decision
      try {
        const hb = path.join(DIR, 'staging', 'prestep-heartbeat.tsv')
        try {
          const { existsSync, writeFileSync } = await import('node:fs')
          if (!existsSync(hb)) writeFileSync(hb, 'first-fire\t' + new Date().toISOString() + '\n', 'utf8')
        } catch { /* 心跳失败不影响 */ }
        if (!triggerIndex) return decision
        const msgs = decision.messages || []
        const last = [...msgs].reverse().find((m) => m && m.role === 'user')
        const text = (last?.content || [])
          .filter((c) => c && c.type === 'text')
          .map((c) => c.text)
          .join(' ')
          .trim()
        if (text.length < 6) return decision
        const best = triggerIndex.best(text, 1)[0]
        if (!best) return decision
        const key = String(payload?.agent?.id ?? 'unknown')
        if (!hinted.has(key)) hinted.set(key, new Set())
        const seen = hinted.get(key)
        if (dedupe && seen.has(best.num)) return decision
        if (maxPerSession > 0 && (hintCount.get(key) || 0) >= maxPerSession) return decision
        seen.add(best.num)
        hintCount.set(key, (hintCount.get(key) || 0) + 1)
        try {
          appendFileSync(path.join(DIR, 'staging', 'trigger-log.tsv'), [
            new Date().toISOString().slice(0, 19).replace('T', ' '), key, best.num,
            best.score.toFixed(3), String(best.title || '').slice(0, 40),
            text.slice(0, 40).replace(/[\t\n\r]/g, ' '),
          ].join('\t') + '\n', 'utf8')
        } catch { /* 日志失败不影响提示 */ }
        // 走 decision.messages，不改 inbox：之前用 agent.inject() 往 next-step 塞，
        // 会在回合进行中改动队列，实测第一轮必抛 "reading 'kind'"、重试才正常（12:28:21 turn 5）。
        const hint = contextMessage(
          `[记忆库提示] 这条可能相关：${hintLabel(best)}（只用一行提一下，要不要查由你判断）`,
        )
        return { ...decision, messages: [...msgs, hint] }
      } catch {
        return decision
      }
    })
    return () => { try { off() } catch { /* 已退 */ } }
  }, 'dsh-memory-v3: 根触发钩子')


  // 部署动作（只做一次）：把记忆库登记成一个 Workspace，并挂一条按时刻跑的整理任务。
  // 有它，定时整理的新会话 cwd 就是记忆库本身 —— 写库算份内事，不会再弹"提升到 full access"。
  if (config?.autoArrange !== false) {
    ctx.inject(['workspaceRegistry', 'schedule'], (svcCtx) => {
      void ensureArrange(svcCtx)
    })
  }

  ctx.on('agent/created', (agent) => {
    if (!agent || typeof agent.inject !== 'function') return
    liveAgents.push(agent)
    if (liveAgents.length > 6) liveAgents.shift()
  })

  ctx.inject(['webServer'], (webCtx) => {
    webCtx.effect(() => webCtx.webServer.register({
      kind: 'prefix',
      path: '/dsh-memory-v3',
      handler: async (req, res) => {
        const send = (status, payload) => {
          res.statusCode = status
          res.setHeader('content-type', 'application/json; charset=utf-8')
          res.setHeader('cache-control', 'no-store')
          res.end(JSON.stringify(payload))
        }
        const parsed = new URL(String(req.url ?? '/'), 'http://localhost')
        const pathname = parsed.pathname.replace(/\/+$/, '')

        try {
          if (pathname.endsWith('/settings')) {
            if (req.method === 'GET') {
              const s = await readJson(settingsFile(), {})
              return send(200, { ok: true, settings: { wrapUp: { times: normalizeTimes(s?.wrapUp?.times) } } })
            }
            if (req.method === 'POST') {
              const chunks = []
              for await (const chunk of req) chunks.push(chunk)
              const body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')
              const prev = await readJson(settingsFile(), {})
              const next = {
                ...prev,
                wrapUp: {
                  ...(prev.wrapUp || {}),
                  times: normalizeTimes(body?.wrapUp?.times),
                },
              }
              await writeJson(settingsFile(), next)
              return send(200, { ok: true, settings: { wrapUp: { times: next.wrapUp.times } } })
            }
            return send(405, { ok: false, error: '只支持 GET/POST' })
          }

          if (pathname.endsWith('/request')) {
            if (req.method !== 'POST') return send(405, { ok: false, error: '只支持 POST' })
            const at = Date.now()
            const woke = wakeAgent()
            if (!woke) await writeJson(requestFile(), { at, from: 'panel' })
            return send(200, { ok: true, mode: woke ? 'live' : 'queued', requestedAt: at })
          }

          if (pathname.endsWith('/diagram')) {
            if (req.method !== 'GET') return send(405, { ok: false, error: '只支持 GET' })
            try {
              const buf = await readFile(path.join(PKG_DIR, 'assets', 'diagram.png'))
              res.statusCode = 200
              res.setHeader('content-type', 'image/png')
              res.setHeader('cache-control', 'public, max-age=300')
              res.end(buf)
              return
            } catch {
              return send(404, { ok: false, error: '没有架构图' })
            }
          }

          if (pathname.endsWith('/open')) {
            if (req.method !== 'POST') return send(405, { ok: false, error: '只支持 POST' })
            const target = path.join(DIR, 'sessions')
            try {
              const { shell } = require('electron')
              if (shell && typeof shell.openPath === 'function') {
                const err = await shell.openPath(target)
                if (!err) return send(200, { ok: true, via: 'shell' })
              }
            } catch { /* 不是 Electron 进程就退回 explorer */ }
            try {
              const child = spawn('explorer.exe', [target], { detached: true, stdio: 'ignore' })
              child.unref()
              return send(200, { ok: true, via: 'explorer' })
            } catch (error) {
              return send(500, { ok: false, error: String(error?.message ?? error) })
            }
          }

          if (req.method !== 'GET') return send(405, { ok: false, error: '只支持 GET' })

          const settings = await readJson(settingsFile(), {})
          const request = await readJson(requestFile(), null)
          return send(200, {
            ok: true,
            dir: DIR,
            settings: { wrapUp: { times: normalizeTimes(settings?.wrapUp?.times) } },
            lastRun: String(settings?.wrapUp?.lastRun ?? ''),
            requestedAt: request?.at ? Number(request.at) : 0,
          })
        } catch (error) {
          return send(500, { ok: false, error: String(error?.message ?? error) })
        }
      },
    }), 'dsh-memory-v3: 状态路由')
  })
  // ---------- 三个记忆工具 ----------
  ctx.inject(['tools'], (toolCtx) => {
    toolCtx.tools.register(textTool({
      name: 'memory_query',
      description: '查判断库（judgments.md）。返回前几条的编号和标题，只给指针不给全文。问"我们之前定过什么/某件事的规则"时先用它。',
      parameters: {
        type: 'object',
        properties: {
          question: { type: 'string', description: '要查的问题，用自然语言即可' },
          k: { type: 'number', description: '返回几条，默认 6' },
        },
        required: ['question'],
      },
      execute: async (args) => {
        const q = String(args?.question ?? '').trim()
        if (!q) return '需要给一个 question'
        const r = await runScript(path.join(DIR, 'tools', 'query.py'), [q])
        if (r.code !== 0 && !r.out) return `查询失败：${(r.err || '').slice(0, 300)}`
        return r.out.trim() || '（没有结果）'
      },
    }))

    toolCtx.tools.register(textTool({
      name: 'memory_find_session',
      description: '在会话原文里找相关段落（翻旧账）。返回文件名、行号和摘要，不给全文。要读原文再接「文件+行号」去读。',
      parameters: {
        type: 'object',
        properties: {
          question: { type: 'string', description: '要查的问题或关键词' },
          k: { type: 'number', description: '返回几段，默认 5' },
        },
        required: ['question'],
      },
      execute: async (args) => {
        const q = String(args?.question ?? '').trim()
        if (!q) return '需要给一个 question'
        const r = await runScript(path.join(DIR, 'tools', 'find_session.py'), [q], 180000)
        if (r.code !== 0 && !r.out) return `检索失败：${(r.err || '').slice(0, 300)}`
        return r.out.trim() || '（没有结果）'
      },
    }))

    toolCtx.tools.register(textTool({
      name: 'memory_stats',
      description: '闭环统计：查询次数、平均耗时、标注数、使用率。想知道"记忆到底有没有用"时用它。',
      parameters: { type: 'object', properties: {} },
      execute: async () => {
        const r = await runScript(path.join(DIR, 'tools', 'loop_stats.py'), [])
        if (r.code !== 0 && !r.out) return `统计失败：${(r.err || '').slice(0, 300)}`
        return r.out.trim() || '（没有数据）'
      },
    }))

    toolCtx.tools.register(textTool({
      name: 'memory_mark_used',
      description: '标注一条判断有没有被用上：传编号 + yes/no + 备注。用于闭环的使用率统计。',
      parameters: {
        type: 'object',
        properties: {
          id: { type: 'string', description: '判断编号，如 J-0079' },
          used: { type: 'string', description: 'yes 或 no' },
          note: { type: 'string', description: '一句话说明' },
        },
        required: ['id', 'used'],
      },
      execute: async (args) => {
        const id = String(args?.id ?? '').trim()
        const used = String(args?.used ?? '').trim().toLowerCase() === 'yes' ? 'yes' : 'no'
        const note = String(args?.note ?? '').slice(0, 120)
        const r = await runScript(path.join(DIR, 'tools', 'mark_used.py'), [id, used, note])
        return (r.out || r.err || '').trim() || '已记录'
      },
    }))
  })

}
