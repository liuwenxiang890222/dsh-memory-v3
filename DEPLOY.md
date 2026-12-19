# 记忆库 v3 · 新机部署说明书

> 给 agent 的执行手册：按顺序做。目标：在一台全新 Windows 机器上，把记忆库（库目录 + DSH 可选面板 + 工具）完整装好、验证通过。

## 0. 前置

- **Windows 10/11 x64**、**DeepSeek Harness Desktop (DSH)** 能正常打开、已有 profile（一般 `%USERPROFILE%\.dsh\profiles\desktop`）。
- **Python 3.11 x64**（`python --version` 能跑）。Node 可直接用 DSH 自带的。
- **Git**。
- 这个仓库**不含任何个人记忆**：没有 `soul.md`、`note.md`、`judgments.md`、`sessions/`（只有 *.template.md）。你从零写自己的。

## 1. 取仓库并装依赖

```powershell
git clone https://gitee.com/liuwenxiang890222/dsh-memory-v3.git C:\dsh-memory-v3
cd C:\dsh-memory-v3
python -m pip install -r requirements.txt
```

（GitHub 镜像若已有：`https://github.com/liuwenxiang890222/dsh-memory-v3.git`。路径可改，下文 `$REPO = (Get-Location).Path`。）

## 2. 设环境变量（Shell 与 DSH 进程都要能看见）

```powershell
$repo = (Get-Location).Path
[Environment]::SetEnvironmentVariable('DSH_MEMORY_V3_DIR', $repo, 'User')
[Environment]::SetEnvironmentVariable('DSH_MEMORY_V3_PYTHON', (Get-Command python).Source, 'User')
# 若 DSH 没自动给 DSH_HOME，再设（通常是 %USERPROFILE%\.dsh，别猜成别的）:
# [Environment]::SetEnvironmentVariable('DSH_HOME', "$env:USERPROFILE\.dsh", 'User')
```

设完**重启 DSH**（User 环境变量要新进程才读到）；临时测试可在当前 PowerShell 用 `$env:DSH_MEMORY_V3_DIR = $repo`。

- `DSH_MEMORY_V3_DIR`：所有工具与插件找库的根。旧工具的默认是 `E:\dsh-memory-v3`，现在都优先读这个变量；不设也能在默认位置工作。
- `DSH_MEMORY_V3_PYTHON`：插件用它给 `tools/*.py` 起进程；没设会尝试 `%LOCALAPPDATA%\Programs\Python\Python311|312|310\python.exe`，最后回退 PATH 的 `python`。
- DSH 的 session 原文在 `$DSH_HOME\sessions`（一般 `%USERPROFILE%\.dsh\sessions`）；`save.mjs` 用它落盘。DSH 自己会设 `DSH_HOME`；在外部终端跑时手动设成同一路径。

## 3. 从模板建自己的记忆文件（这些是私人数据，已被 .gitignore 挡住）

```powershell
foreach ($n in @('soul','note','judgments','fun','growth')) {
  if (-not (Test-Path "$n.md")) { Copy-Item "$n.template.md" "$n.md" }
}
New-Item -ItemType Directory -Force sessions, portraits, staging | Out-Null
```

写你自己的 `soul.md` / `note.md`（这是新会话唯一要加载的两份）。判断/原文/画像越用越写。`settings.json` 由面板或你手动给，不是必须先有。

## 4. 安装可选面板插件（@local/dsh-memory-v3）

**推荐做法**：在 DSH 会话里让 agent 调 `plugin_manager`：

```json
{"action":"install_bundle","target":"C:\\dsh-memory-v3\\plugin"}
```

注意 target 是 **repo 里的 `plugin` 子目录**，不是 repo 根。没有 plugin_manager 工具时，用 DSH 的 Plugins 页 → Add plugin / 添加插件 → 选 `C:\dsh-memory-v3\plugin`。不要手动改 profile 的 package.json/cordis.patch.yml。

公开副本的 `plugin\cordis.patch.yml` 里 `memoryDir` 已留空 = 自动用 `plugin` 的上一级（仓库根）。如果你把 `plugin` 拷贝到别处或想换库目录，把 `memoryDir` 设成绝对路径，或者依赖第 2 步的 `DSH_MEMORY_V3_DIR`。

插件启用后会尝试：登记一个名为「记忆库 v3」的 Workspace；按 `settings.json` 的 `wrapUp.times` 创建每日整理任务（缺省有默认时间），并在 `settings.json` 记下 `scheduleIds`（幂等；不要重复建）。没有 `schedule`/`workspaceRegistry` 服务时会跳过，不致命。

## 5. 验收（一条条做，别只看 panels）

新会话里让 agent 调（或自己在 PowerShell 跑）：

1. **面板**：插件卡出现，能看到判断/便签/画像/原文的只读入口（空库时就是空）。
2. **查判断**：
   ```powershell
   python tools\query.py "一个你想问的问题"
   node tools\find.mjs 关键词
   ```
   应返回编号/标题/命中分数，而不是整篇正文。
3. **翻原文**（先有 sessions 数据才有效）：
   `python tools\find_session.py "问题"` → 文件+行号+摘要。
4. **落盘**（有 DSH 会话后）：`node tools\save.mjs` → `sessions\` 出现 markdown。
5. **体检**：`node tools\check.mjs` 退出码 0 = 过。
6. **DSH 工具**（装了 plugin 后）：新会话中应有 `memory_query`、`memory_find_session`、`memory_stats`、`memory_mark_used` 等；调一次 `memory_stats` 看 JSON。
7. **幂等**：重载插件/重开 DSH 不应重复创建 workspace 或整理任务。

## 6. 可选 / 不挡住核心的

- `tools\sync.mjs`：坚果云单向同步；需要 `DSH_NUTSTORE_CRED` 指向自己的凭证 JSON，没凭证别跑。
- `tools\watch.mjs` + `watch-hidden.vbs`：定时检查（可做成计划任务）。里面还有本机旧默认路径（如 Bili 进程 cwd）；不配也能用核心检索。
- `tools\publish.mjs` **不在公开仓库**（那是维护者自己的发布脚本）；公开副本的更新由维护者重生成。
- `legacy/`（历史原文）、`portraits` 等隐私永远不进公开仓库；`.gitignore` 已忽略 `soul.md`、`note.md`、`judgments.md`、`fun.md`、`growth.md`、`sessions/`、`portraits/`、`staging/`、`legacy/`。

## 7. 常见问题

- `query.py` 说找不到文件：确认 `$env:DSH_MEMORY_V3_DIR` 指向 repo 根，且 `judgments.md` 存在（你从模板复制并填过）。
- `memory_*` 工具不见：确认真装的是 `plugin` 子目录、DSH 重启过；`plugin_manager list_plugins` 搜 `dsh-memory-v3`。
- Python 被写死路径：本仓库版本已改成环境变量/自动发现；若手工改了其它副本，设 `DSH_MEMORY_V3_PYTHON`。
- 面板空白：公开副本带全了 `plugin/locale`、`plugin/docs`、`plugin/assets`、`matcher.js`；若你删了，重新 clone。
- 不要在真实个人目录里把 `.gitignore` 删掉再提交：你的记忆不该进公共仓库。

## 8. 数据安全

公开仓库只应看到模板和工具。把自己的 `soul.md`/`note.md`/`judgments.md`/`sessions/` 保留在本地；要备份用私有仓库或自己的云。提交前 `git status --ignored` 确认这些文件被忽略。
