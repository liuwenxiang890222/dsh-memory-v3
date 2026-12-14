#!/usr/bin/env node
/**
 * 发布流程：库 / 六识 / 微信插件 → Gitee
 *
 * 用法：node publish.mjs [--dry]
 *
 *   --dry   只生成副本、看要改什么，不 commit 也不 push
 *
 * 做的事：
 *   1. 从本地目录生成「可发布副本」到 E:\dsh-work\publish\<名字>
 *   2. 剔除个人数据与运行时状态（不是复制完再删，而是根本不复制）
 *   3. git add / commit / push
 *
 * 凭证：E:\dsh-home\credentials\gitee.json
 *   { "user": "liuwenxiang890222", "token": "..." }
 *   令牌只在本进程里拼进 URL，推完就把 remote 改回干净地址。
 *
 * 为什么不在原目录上 push：原目录里有真实对话、画像、凭证。
 * 仓库是给人看的，那些东西不该进。
 */
import { execFileSync } from 'node:child_process'
import { chmodSync, cpSync, existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { readdirSync } from 'node:fs'

const readFileSyncSafe = (d) => { try { return readdirSync(d) } catch { return [] } }

const LIB = 'E:\\dsh-memory-v3'
const WORK = 'E:\\dsh-work\\default-workspace'
const OUT = 'E:\\dsh-work\\publish'
const CRED = 'E:\\dsh-home\\credentials\\gitee.json'
const DRY = process.argv.includes('--dry')

const SKIP_DIRS = new Set(['__pycache__', 'node_modules', '.git', 'dist', 'installers', 'logs', 'out', 'screenshots'])
const SKIP_FILES = new Set([
  'plugin-state.json', 'allow.json', 'personas.json', 'setup.json', 'reminder-state.json',
  '.sync-state.json', 'settings.json', 'wrapup-request.json',
  // 微信桥自己写的运行时状态：热键开关、当天抓到的价格。不进仓库。
  'hotkey.status.json', 'pricing.json',
])

const TEMPLATES = {
  'soul.template.md': '# 灵魂锚点（模板）',
  'note.template.md': '# 便签（模板）',
  'judgments.template.md': '# 判断（模板）',
  'fun.template.md': '# 闲话（模板）',
  'growth.template.md': '# 成长（模板）',
}

const GITIGNORE = `# 运行时与个人数据，不进仓库
__pycache__/
*.pyc
node_modules/
dist/
installers/
logs/
*.log
*.zip
*.bak-*
plugin-state.json
allow.json
personas.json
setup.json
reminder-state.json
.sync-state.json
settings.json
wrapup-request.json
hotkey.status.json
pricing.json
credentials*
.env
`

const NOTE = `# 这是可发布副本

由 \`tools/publish.mjs\` 生成，**个人数据已剔除**：会话原文、画像、判断、便签、配置、凭证、运行时状态、日志，全都不在这里。

原目录里有真实对话和凭证；仓库是给人看的，那些东西不该进。

## 更新方法

\`\`\`bash
node tools/publish.mjs
\`\`\`
`

/** 按白名单 + 黑名单复制一棵目录树 */
function copyTree(src, dst, { keepDirs = null } = {}) {
  mkdirSync(dst, { recursive: true })
  cpSync(src, dst, {
    recursive: true,
    dereference: false,
    filter: (from) => {
      const base = path.basename(from)
      if (SKIP_DIRS.has(base) || SKIP_FILES.has(base)) return false
      if (base.endsWith('.bak') || /\.bak-\d+$/.test(base)) return false
      if (base.endsWith('.log')) return false
      if (keepDirs && from !== src) {
        const rel = path.relative(src, from)
        const top = rel.split(path.sep)[0]
        if (!keepDirs.has(top) && !keepDirs.has(rel)) return false
      }
      return true
    },
  })
}

function copyFiles(srcDir, dstDir, names) {
  for (const name of names) {
    const from = path.join(srcDir, name)
    if (existsSync(from)) cpSync(from, path.join(dstDir, name))
  }
}

/** git 把 .git/objects 下的文件设成只读，Windows 上 rmSync 会 EPERM；先摘掉只读位。 */
function clearReadonly(dir) {
  if (!existsSync(dir)) return
  const walk = (p) => {
    let st
    try { st = statSync(p) } catch { return }
    if (st.isDirectory()) {
      let entries = []
      try { entries = readdirSync(p) } catch { return }
      for (const entry of entries) walk(path.join(p, entry))
      try { chmodSync(p, 0o777) } catch { /* 忽略 */ }
    } else {
      try { chmodSync(p, 0o666) } catch { /* 忽略 */ }
    }
  }
  walk(dir)
}

function fresh(dir) {
  // .git 原地不动，只清掉工作区文件：副本要能接着上次的提交走，
  // 而且整体删目录会撞上 .git/objects 的只读位（Windows 上 EPERM）。
  mkdirSync(dir, { recursive: true })
  for (const entry of readdirSync(dir)) {
    if (entry === '.git') continue
    const target = path.join(dir, entry)
    clearReadonly(target)
    rmSync(target, { recursive: true, force: true })
  }
}

/** 生成三个副本 */
function build() {
  // 1) 库：只有结构、工具、模板
  const lib = path.join(OUT, 'dsh-memory-v3')
  fresh(lib)
  copyFiles(LIB, lib, ['README.md', '能力清单.md', '闭环度量.md', '更新记录.md'])

// 插件封装：把那几个 Python 工具包成 DSH 工具（别人装了能直接调用，不用敲命令）
const panelSrc = path.join(WORK, 'dsh-memory-v3-panel')
const panelDst = path.join(lib, 'plugin')
if (existsSync(panelSrc)) {
  mkdirSync(panelDst, { recursive: true })
  copyFiles(panelSrc, panelDst, ['index.js', 'client.js', 'matcher.js', 'package.json', 'cordis.patch.yml', 'icon.svg'])
}
  copyTree(path.join(LIB, 'tools'), path.join(lib, 'tools'))
  for (const [name, title] of Object.entries(TEMPLATES)) {
    writeFileSync(path.join(lib, name), `${title}\n\n> 这里是空的。真正的文件不进仓库。\n`, 'utf8')
  }

  // 2) 六识
  const sixSrc = path.join(WORK, 'dsh-six-senses')
  const six = path.join(OUT, 'dsh-six-senses')
  fresh(six)
  copyFiles(sixSrc, six, ['index.js', 'client.js', 'package.json', 'cordis.patch.yml'])
  for (const dir of ['sidecar', 'docs', 'locale', 'tools']) {
    if (existsSync(path.join(sixSrc, dir))) copyTree(path.join(sixSrc, dir), path.join(six, dir))
  }

  // 3) 微信
  const wxSrc = path.join(WORK, 'dsh-wechat')
  const wx = path.join(OUT, 'dsh-wechat')
  fresh(wx)
  copyFiles(wxSrc, wx, ['index.js', 'client.js', 'package.json', 'cordis.patch.yml', 'README.md'])
  for (const dir of ['sidecar', 'docs', 'locale', 'assets']) {
    if (existsSync(path.join(wxSrc, dir))) copyTree(path.join(wxSrc, dir), path.join(wx, dir))
  }

  // 公开仓的隐私替换：把真实账号名换掉，保留说明性文字
  // 替换表放在库外（E:\dsh-home\credentials\redact.json），脚本本身要能公开
  const REDACT = (() => {
    try {
      const raw = JSON.parse(readFileSync('E:\\dsh-home\\credentials\\redact.json', 'utf8'))
      return Array.isArray(raw.pairs) ? raw.pairs : []
    } catch {
      return []
    }
  })()
  for (const [find, repl] of REDACT) {
    for (const dir of [wx, six, lib]) {
      const walk = (d) => {
        for (const entry of readFileSyncSafe(d)) {
          const full = path.join(d, entry)
          if (existsSync(full) && !entry.includes('.')) walk(full)
          else if (/\.(md|js|json|py|yml)$/.test(entry)) {
            const text = readFileSync(full, 'utf8')
            if (text.includes(find)) writeFileSync(full, text.split(find).join(repl), 'utf8')
          }
        }
      }
      try { walk(dir) } catch { /* ignore */ }
    }
  }

  for (const dir of [lib, six, wx]) {
    writeFileSync(path.join(dir, '.gitignore'), GITIGNORE, 'utf8')
    const note = path.join(dir, 'PUBLISH-NOTE.md')
    if (!existsSync(note)) writeFileSync(note, NOTE, 'utf8')
  }
  return [lib, six, wx]
}

function git(dir, args, env = {}) {
  return execFileSync('git', args, {
    cwd: dir,
    stdio: ['ignore', 'pipe', 'pipe'],
    encoding: 'utf8',
    env: { ...process.env, ...env },
  }).trim()
}

function loadCred() {
  if (!existsSync(CRED)) throw new Error(`缺少 Gitee 凭证：${CRED}`)
  const data = JSON.parse(readFileSync(CRED, 'utf8'))
  const user = String(data.user ?? '').trim()
  const token = String(data.token ?? '').trim()
  if (!user || !token) throw new Error('凭证文件里缺 user / token')
  return { user, token }
}

function publish(dir, repo, cred) {
  // 先暂存再判断有没有改动——空仓库直接 commit 会失败
  git(dir, ['init', '-q'])
  git(dir, ['add', '-A'])
  let staged = true
  try {
    git(dir, ['diff', '--cached', '--quiet'])
    staged = false
  } catch {
    staged = true
  }
  if (!staged) return { repo, pushed: false, reason: '没有改动' }
  if (DRY) return { repo, pushed: false, reason: '试运行：有改动，未提交' }

  git(dir, ['-c', 'user.name=liuhao', '-c', 'user.email=liuhao@local', 'commit', '-q', '-m', `publish ${new Date().toISOString().slice(0, 10)}`])
  const clean = `https://gitee.com/${cred.user}/${repo}.git`
  const branch = git(dir, ['rev-parse', '--abbrev-ref', 'HEAD'])
  try { git(dir, ['remote', 'remove', 'origin']) } catch { /* 还没有远端 */ }
  git(dir, ['remote', 'add', 'origin', `https://${cred.user}:${cred.token}@gitee.com/${cred.user}/${repo}.git`])
  try {
    // 快照仓：远端永远以本地这份为准。所以允许强推——
    // 前提是只在本地改，不要在 Gitee 网页上直接编辑，否则会被覆盖。
    git(dir, ['push', '-u', 'origin', branch, '--force'])
  } finally {
    // 令牌只活在这一次 push 里
    try { git(dir, ['remote', 'set-url', 'origin', clean]) } catch { /* ignore */ }
  }
  return { repo, pushed: true }
}

const [lib, six, wx] = build()
if (!DRY) {
  const cred = loadCred()
  for (const [dir, repo] of [[lib, 'dsh-memory-v3'], [six, 'dsh-six-senses'], [wx, 'dsh-wechat']]) {
    const r = publish(dir, repo, cred)
    console.log(`${r.repo}: ${r.pushed ? '已推送' : r.reason}`)
  }
} else {
  console.log('试运行：副本已重建，未提交、未推送。')
  for (const dir of [lib, six, wx]) console.log(' ', dir)
}
