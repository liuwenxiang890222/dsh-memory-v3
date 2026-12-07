// 记忆库 → 坚果云（WebDAV）：只做单向推送，云端永远是本地的一份副本。
// 用法：node sync.mjs [push|pull|status]    默认 push
//
//   push    把有变化的文件推上去（按 sha256 比对，没变的不传），最后写 _manifest.json
//   pull    按云端 _manifest.json 拉回本地缺的 / 不一样的（换机器恢复用）
//   status  只读云端清单，看最后同步时间、文件数
//
// 环境变量：
//   DSH_MEMORY_V3_DIR   库目录（默认 E:\dsh-memory-v3）
//   DSH_NUTSTORE_CRED   凭证文件（默认 E:\dsh-home\credentials\jianguoyun.json）
//   DSH_NUTSTORE_DIR    云端目录（默认 <dav>/dsh-memory-v3）

import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { mkdir, readdir, readFile, stat, writeFile } from 'node:fs/promises'
import path from 'node:path'

const ROOT = process.env.DSH_MEMORY_V3_DIR || 'E:\\dsh-memory-v3'
const CRED_FILE = process.env.DSH_NUTSTORE_CRED || 'E:\\dsh-home\\credentials\\jianguoyun.json'
const STATE_FILE = path.join(ROOT, '.sync-state.json')
const MANIFEST = '_manifest.json'

/** 不进云端的目录：legacy 是历史归档（100MB 级），没必要每次跟着传。 */
const SKIP_DIRS = new Set(['legacy', 'node_modules', '.git', 'staging'])
const SKIP_FILES = new Set(['.sync-state.json', 'wrapup-request.json'])
const MAX_BYTES = 20 * 1024 * 1024

const sha256 = (buffer) => createHash('sha256').update(buffer).digest('hex')

async function readJson(file, fallback) {
  try {
    return JSON.parse(await readFile(file, 'utf8'))
  } catch {
    return fallback
  }
}

function credentials() {
  const raw = JSON.parse(readFileSync(CRED_FILE, 'utf8'))
  const user = String(raw.user || '').trim()
  const password = String(raw.password || '').trim()
  if (!user || !password) throw new Error(`凭证文件里缺 user / password：${CRED_FILE}`)
  const dav = String(raw.dav || 'https://dav.jianguoyun.com/dav/').trim().replace(/\/+$/, '')
  const dir = String(process.env.DSH_NUTSTORE_DIR || 'dsh-memory-v3').replace(/^\/+|\/+$/g, '')
  return { user, password, base: `${dav}/${dir}` }
}

const auth = ({ user, password }) => `Basic ${Buffer.from(`${user}:${password}`, 'utf8').toString('base64')}`
const encodePath = (rel) => rel.split('/').map(encodeURIComponent).join('/')

async function dav(method, cred, rel, body) {
  const url = `${cred.base}/${rel ? encodePath(rel) : ''}`
  const res = await fetch(url, {
    method,
    headers: { authorization: auth(cred) },
    body,
  })
  return res
}

async function ensureDir(cred, relDir) {
  if (!relDir) return
  const parts = relDir.split('/')
  let walked = ''
  for (const part of parts) {
    walked = walked ? `${walked}/${part}` : part
    const res = await dav('MKCOL', cred, walked)
    // 405 = 已存在；201 = 新建；301/302 由 fetch 跟随；其余只报一次不中断
    if (![201, 204, 301, 302, 405].includes(res.status)) {
      throw new Error(`建目录失败 ${walked}: HTTP ${res.status}`)
    }
  }
}

async function walk(dir, rel = '', out = []) {
  const entries = await readdir(dir, { withFileTypes: true })
  for (const entry of entries) {
    const nextRel = rel ? `${rel}/${entry.name}` : entry.name
    if (entry.isDirectory()) {
      if (SKIP_DIRS.has(entry.name)) continue
      await walk(path.join(dir, entry.name), nextRel, out)
      continue
    }
    if (!entry.isFile() || SKIP_FILES.has(entry.name)) continue
    const info = await stat(path.join(dir, entry.name))
    if (info.size > MAX_BYTES) continue
    out.push({ rel: nextRel, size: info.size })
  }
  return out
}

async function push(cred) {
  // 先确保云端根目录在：很多 WebDAV（含坚果云）父目录不存在时 PUT 直接 409。
  const rootRes = await dav('MKCOL', cred, '')
  if (![201, 204, 301, 302, 405].includes(rootRes.status)) {
    throw new Error(`建云端目录失败 ${cred.base}: HTTP ${rootRes.status}`)
  }
  const state = await readJson(STATE_FILE, { files: {} })
  const known = state.files || {}
  const files = await walk(ROOT)
  const manifest = []
  let put = 0
  let skipped = 0
  const failed = []

  for (const file of files) {
    const full = path.join(ROOT, file.rel)
    let body
    try {
      body = await readFile(full)
    } catch (error) {
      failed.push(`${file.rel}（读不到：${error.message}）`)
      continue
    }
    const digest = sha256(body)
    manifest.push({ path: file.rel, sha: digest, size: body.length })
    if (known[file.rel] === digest) {
      skipped += 1
      continue
    }
    try {
      await ensureDir(cred, path.posix.dirname(file.rel) === '.' ? '' : path.posix.dirname(file.rel))
      const res = await dav('PUT', cred, file.rel, body)
      if (![200, 201, 204].includes(res.status)) throw new Error(`HTTP ${res.status}`)
      known[file.rel] = digest
      put += 1
    } catch (error) {
      failed.push(`${file.rel}（${error.message}）`)
    }
  }

  const payload = {
    updatedAt: new Date().toISOString(),
    root: ROOT,
    files: manifest,
  }
  const res = await dav('PUT', cred, MANIFEST, Buffer.from(JSON.stringify(payload, null, 2), 'utf8'))
  if (![200, 201, 204].includes(res.status)) failed.push(`${MANIFEST}（HTTP ${res.status}）`)

  await writeFile(STATE_FILE, JSON.stringify({ base: cred.base, updatedAt: payload.updatedAt, files: known }, null, 2), 'utf8')
  return { put, skipped, failed, total: manifest.length }
}

async function pull(cred) {
  const res = await dav('GET', cred, MANIFEST)
  if (res.status === 404) return { pulled: 0, skipped: 0, failed: [], note: '云端还没有清单，先跑一次 push' }
  if (!res.ok) return { pulled: 0, skipped: 0, failed: [`拉清单失败 HTTP ${res.status}`] }
  const manifest = await res.json()
  const known = (await readJson(STATE_FILE, { files: {} })).files || {}
  let pulled = 0
  let skipped = 0
  const failed = []
  for (const entry of manifest.files || []) {
    const full = path.join(ROOT, entry.path)
    let local = null
    try {
      local = await readFile(full)
    } catch {
      local = null
    }
    if (local && sha256(local) === entry.sha) {
      skipped += 1
      continue
    }
    try {
      const fileRes = await dav('GET', cred, entry.path)
      if (!fileRes.ok) throw new Error(`HTTP ${fileRes.status}`)
      const body = Buffer.from(await fileRes.arrayBuffer())
      await mkdir(path.dirname(full), { recursive: true })
      await writeFile(full, body)
      known[entry.path] = sha256(body)
      pulled += 1
    } catch (error) {
      failed.push(`${entry.path}（${error.message}）`)
    }
  }
  await writeFile(STATE_FILE, JSON.stringify({ base: cred.base, updatedAt: new Date().toISOString(), files: known }, null, 2), 'utf8')
  return { pulled, skipped, failed, uploadedAt: manifest.updatedAt }
}

async function status(cred) {
  const res = await dav('GET', cred, MANIFEST)
  if (!res.ok) return { ok: false, status: res.status }
  const manifest = await res.json()
  return { ok: true, updatedAt: manifest.updatedAt, files: (manifest.files || []).length, base: cred.base }
}

const command = (process.argv[2] || 'push').toLowerCase()
const cred = credentials()

if (command === 'push') {
  const out = await push(cred)
  console.log(`推送完成：新传 ${out.put} 个，跳过 ${out.skipped} 个，共 ${out.total} 个文件`)
  if (out.failed.length) {
    console.log(`失败 ${out.failed.length} 个：`)
    for (const item of out.failed) console.log(`  - ${item}`)
    process.exitCode = 1
  }
} else if (command === 'pull') {
  const out = await pull(cred)
  console.log(`拉取完成：新拉 ${out.pulled} 个，跳过 ${out.skipped} 个${out.note ? `（${out.note}）` : ''}`)
  if (out.failed.length) {
    console.log(`失败 ${out.failed.length} 个：`)
    for (const item of out.failed) console.log(`  - ${item}`)
    process.exitCode = 1
  }
} else if (command === 'status') {
  const out = await status(cred)
  console.log(out.ok
    ? `云端：${out.files} 个文件，最后同步 ${out.updatedAt}\n地址：${out.base}`
    : `读不到云端清单（HTTP ${out.status}）`)
} else {
  console.log('用法：node sync.mjs [push|pull|status]')
}
