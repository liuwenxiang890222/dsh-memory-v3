// 让桌宠说一句话（带语音），带排队：几条一起发也不会互相掐断。
// 用法：node pet-say.mjs "文本" [时长毫秒] [--bubble]
//   --bubble  只弹气泡、不出声（适合频繁的聊天提醒）
//
// 走桌宠的 HTTP 通道 POST /dsh-pet-7340/broadcast：只写气泡，不调模型、不花钱。
// 端口从 DSH_WEB_URL 读（DSH 注入给工具进程），换端口、重启都不用改脚本。
//
// 排队：一条消息 = 队列目录里的一个文件（不同进程各写各的，不会覆盖）。
// 谁抢到锁谁负责把队列按顺序发完；没抢到的等自己那条被消费掉就退出。
// 锁超过 90 秒没更新当上一个进程死了，直接抢。

import { mkdir, open, readdir, readFile, stat, unlink, writeFile } from 'node:fs/promises'
import path from 'node:path'
import os from 'node:os'

const args = process.argv.slice(2)
const bubbleOnly = args.includes('--bubble')
const rest = args.filter((arg) => arg !== '--bubble')
const text = (rest[0] || '').trim()
const duration = Number(rest[1] || 8000)
const base = (process.env.DSH_WEB_URL || 'http://127.0.0.1:12823').replace(/\/+$/, '')

const QUEUE_DIR = path.join(os.tmpdir(), 'dsh-pet-say-queue.d')
const LOCK = path.join(os.tmpdir(), 'dsh-pet-say-queue.lock')
const STALE_MS = 90_000

if (!text) {
  console.log('用法：node pet-say.mjs "要说的话" [时长毫秒] [--bubble]')
  process.exit(0)
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const id = `${String(Date.now()).padStart(13, '0')}-${Math.random().toString(36).slice(2, 8)}`

/**
 * 一句念完要多久。
 *
 * 不能只看字数：每句还有一次在线合成（约 1～2 秒）才开始出声，而新的一句话会立刻
 * 掐掉正在播的那句（桌宠的 speak 里先 stopAutoAudio）。所以给足余量：
 * 固定 2.5 秒（合成 + 起播）+ 每字 240ms + 600ms 收尾。
 * 宁可两句之间空一拍，也别让后一句顶掉前一句。
 */
const speakMs = (item) => 2500 + item.text.length * 240 + 600

async function post(item) {
  const body = JSON.stringify({ text: item.text, duration: item.duration, anim: true, speak: item.speak })
  for (const surface of ['desktop', 'web', 'any']) {
    try {
      const res = await fetch(`${base}/dsh-pet-7340/broadcast?pet=main&surface=${surface}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body,
        signal: AbortSignal.timeout(8000),
      })
      const data = await res.json().catch(() => ({}))
      if (res.ok && data.ok !== false) return true
    } catch { /* 换下一个 surface 再试 */ }
  }
  return false
}

async function acquire() {
  for (let i = 0; i < 300; i += 1) {
    try {
      const handle = await open(LOCK, 'wx')
      await handle.writeFile(String(process.pid))
      await handle.close()
      return true
    } catch (error) {
      if (error?.code !== 'EEXIST') throw error
      try {
        const info = await stat(LOCK)
        if (Date.now() - info.mtimeMs > STALE_MS) {
          await unlink(LOCK).catch(() => {})
          continue
        }
      } catch { continue }
      await sleep(150)
    }
  }
  return false
}

const myFile = path.join(QUEUE_DIR, `${id}.json`)

async function drain() {
  let sent = 0
  let failed = 0
  try {
    for (;;) {
      const names = (await readdir(QUEUE_DIR).catch(() => [])).filter((n) => n.endsWith('.json')).sort()
      if (!names.length) break
      const file = path.join(QUEUE_DIR, names[0])
      let item
      try {
        item = JSON.parse(await readFile(file, 'utf8'))
      } catch {
        await unlink(file).catch(() => {})
        continue
      }
      const ok = await post(item)
      ok ? (sent += 1) : (failed += 1)
      await unlink(file).catch(() => {})
      await sleep(item.speak ? speakMs(item) : 120)
    }
  } finally {
    await unlink(LOCK).catch(() => {})
  }
  return { sent, failed }
}

await mkdir(QUEUE_DIR, { recursive: true })
await writeFile(myFile, JSON.stringify({ id, text, duration: Number.isFinite(duration) ? duration : 8000, speak: !bubbleOnly }), 'utf8')

const deadline = Date.now() + 60_000
for (;;) {
  if (await acquire()) {
    const { sent, failed } = await drain()
    if (sent) console.log(`桌宠收到 ${sent} 条${failed ? `，${failed} 条没接` : ''}（排队发完）`)
    if (!sent) process.exitCode = 1
    break
  }
  if (!(await stat(myFile).catch(() => null))) break // 被前面那位发掉了
  if (Date.now() > deadline) {
    console.log('排队超时，没发出去')
    process.exitCode = 1
    break
  }
  await sleep(200)
}
