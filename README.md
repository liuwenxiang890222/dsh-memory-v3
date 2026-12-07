# 记忆库 v3

新会话只加载 `soul.md` + `note.md` 就能上线。

## 读的规矩（只搬成品，不搬原料）

1. **查判断走 `tools\find.mjs`**，它只回条目和指针。别让它贴全文，也别自己贴。
2. **要原文就按指针去读**（文件 + 第几轮），读完只留结论。**不在会话里复述原文**——复述一遍，窗口里就有两份，而且之后每一轮都要重发。
3. **够用就停，别降层**：便签（4 行）→ 判断（条目）→ 画像 → 原文 → legacy。每降一层，读的都该是位置，不是内容。
4. **同一个东西不读第二遍**。库就是为这个建的；不查就重读，等于把库白建。

> 这条不是洁癖：会话窗口是公摊面积，原料占一次，之后每轮都跟着占。

## 活的

- `judgments.md`：判断。一条 = 条件 → 判断 → 出处 → 失效 → 状态（候选 / 用过 / 验过 / 被推翻）。
- `portraits\`：画像，按人分，只记录不推理。
- `sessions\`：原文，一会话一文件，内部按轮次打锚点；指针 = 文件 + 第几轮到第几轮。
- `growth.md`：生长。每天收尾一节两行：`多了什么`（要能指回原文，指不出来写「没多」，空话不写）+ `闲话`（没用的东西都往这儿扔，不要求出处）。
- `fun.md`：好玩的话。与 judgments 并行的另一层——那边收「能用的判断」，这边收「值得再念一遍的话」。一条 = 原话 + 好在哪 + 出处，不要求有用。
- `settings.json`：整理方式（面板里改）。
- `tools\`：六个脚本。

## 封存的（只读，别碰）

- `sessions\legacy\`：老库的旧会话原文，40 个文件。
- `legacy\old-library\sessions-backup\`：更全的历史会话，126 个文件。
- `legacy\old-library\archive\`：三个更早的会话 zstd（蓝色大肥鱼、安装 SurfCore）。
- `legacy\old-library\source\`：老库的记忆存档，6 个文件。
- `legacy\old-library\staging\`、`handoffs\`、`projects\`、`history\`、`media\`、`wechat-instructions\`：旧的工作痕迹。
- `legacy\old-library\记忆.md`：20 条「结论 + 凭什么」。已摘「关于他」11 条进 `portraits\他.md`；剩下「关于我」9 条留在这里。

## 已删的

老库的派生视图（`derived\`）、v2 机制文档（INDEX / schema / 回忆协议 / 重建清单 / 准则）、各类 `.bak` —— 2026-12-04 删，共 35 个文件。

## 工具

- `tools\save.mjs`：会话落盘。读 `settings.json` 的 `save.scope` 和 `save.segmentRounds`；幂等。
- `tools\check.mjs`：体检。判断六要素、出处可查、便签四行、原文有锚点。
- `tools\find.mjs`：按关键词找判断，只回条目和指针。
- `tools\sync.mjs`：推/拉坚果云（见下）。
- `tools\pet-say.mjs`：让桌宠说一句话（写气泡 + 联动动作，不调模型不花钱）。
- `tools\watch.mjs`：耳朵。每 10 分钟（Windows 计划任务 `DSH-Memory-Watch`）查六件事：便签未收口、坚果云太久没同步、面板点了整理没跑、B 站预算用完、磁盘快满、会话卡在半路；另有每 6 小时一次体检。命中就写 `staging\alerts.md`，**不弹气泡、不出声**——这是他自己的闹钟，主人说了不用通知他。醒来时由 `AGENTS.md` 里那一行提示去看。
- `tools\watch-hidden.vbs`：让计划任务无窗口启动 `watch.mjs`。直接让计划任务跑 node.exe 会每十分钟闪一下控制台、抢走焦点，所以必须走 wscript 的隐藏窗口。
- 面板插件 `@local/dsh-memory-v3`：只读呈现判断 / 画像 / 原文 / 便签 / 体检；只有整理方式三个开关可改。

老插件 `dsh-memory`（海马体）已停用。

## 新机部署：改三处

1. **记忆库位置**——插件 `cordis.patch.yml` 里 `dsh-memory-v3` 的 `memoryDir`，装的时候填一次；或设环境变量 `DSH_MEMORY_V3_DIR`。
2. **DSH 会话目录**——脚本自动用环境变量 `DSH_HOME`，拼成 `$DSH_HOME\sessions`；没有就退回 `E:\dsh-home\sessions`。
3. **node**——脚本要用 node 跑，但不在 PATH 里也行，带完整路径调用。新机把 node 位置记进 `~/.dsh\AGENTS.md`。

## 自动整理怎么挂上的（2026-12-05）

插件加载时自己办两件事，不需要手工点：

- 把记忆库目录登记成一个 **Workspace**（标题「记忆库 v3」），幂等：已有就不重建。
- 建一条「记忆库每日收尾」定时任务，**目标会话的 cwd 就是记忆库**——写 `sessions\`、`judgments.md`、`settings.json` 都在工作区内，不用提权、不弹审批。

规矩：

- **时间写死 12:30 / 18:30**，不从面板改（改时间要绕一大圈，不划算）。
- 任务 id 记在 `settings.json` 的 `wrapUp.scheduleIds`：重载插件不会重复建；**你手动删掉任务，它也不会复活**（只有这条记录整个缺失时才会新建）。
- 新机部署时想换时间，改 `settings.json` 的 `wrapUp.times` 再删掉 `scheduleIds` 和旧任务，插件下次加载会按新时间重建。

工程规划：`E:\dsh-work\default-workspace\memory-v3-plan.md`。

## 云端备份（坚果云，2026-12-05 加）

`tools\sync.mjs` 单向同步：**云端永远是本地的一份副本**，不做双向合并，恢复时不会出现“两边各改一处”的冲突。

```
node tools\sync.mjs push     # 推有变化的文件（按 sha256 比对，没变的不传）；每天 18:30 那轮整理最后跑它
node tools\sync.mjs pull     # 按云端 _manifest.json 拉回缺的/不一样的（换机器恢复用）
node tools\sync.mjs status   # 看云端文件数和最后同步时间
```

- 云端目录：`https://dav.jianguoyun.com/dav/dsh-memory-v3/`（和老库的 `/dsh-memory/` 分开）
- 凭证：`E:\dsh-home\credentials\jianguoyun.json`（`user` / `password`，用环境变量 `DSH_NUTSTORE_CRED` 可换）
- 不传的：`legacy\`（历史归档，100MB 级）、`staging\`、`wrapup-request.json`、`.sync-state.json`
- 状态文件 `.sync-state.json` 记着每个文件上次推上去的哈希；本地删了文件，云端不会跟着删（只增不删，安全优先）
- 换机器恢复：装好插件 → `pull` → 库文件回来；`legacy\` 不在同步范围，需要单独拷

## 发布到 Gitee

`ash
node tools\publish.mjs          # 重建副本 → 提交 → 推送
node tools\publish.mjs --dry    # 只看要改什么，不提交
`

- 三份副本生成到 `E:\dsh-work\publish\`：库、六识、微信
- **不是复制完再删**：会话原文、画像、判断、配置、凭证、运行时状态，从一开始就不复制
- 凭证在 `E:\dsh-home\credentials\gitee.json`（`user` / `token`），**不在库里**，也不随库同步
- 远端是快照仓：允许强推，**只在本地改**；在 Gitee 网页上直接编辑会被下次脚本覆盖
