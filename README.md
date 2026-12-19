# 记忆库 v3（dsh-memory-v3）

给 **DeepSeek Harness (DSH)** 的长期记忆：不是把聊天记录全塞回去，而是把「判断」压缩成能查的条目，需要时再按指针翻原文。

> 这个仓库只包含**模板、工具、面板**。真实会话、画像、判断、便签都**不在**仓库里——由使用它的人自己写下来。

## 里面有什么

```
dsh-memory-v3/
  soul.template.md       # 灵魂锚点模板（新会话只加载 soul.md + note.md）
  note.template.md       # 便签模板（4 行以内）
  judgments.template.md  # 判断模板：条件→判断→出处→失效→状态
  growth.template.md / fun.template.md
  tools/
    query.py             # 按自然语言问题查判断（TF-IDF，返回编号+标题）
    find_session.py      # 按问题翻原文（返回文件+行号+摘要）
    find.mjs             # 按关键词找判断
    save.mjs             # 把 DSH 会话落盘到 sessions/
    check.mjs            # 体检
    ...                  # 其他维护脚本（可选）
  plugin/                # 可选的 DSH 面板插件 @local/dsh-memory-v3
  DEPLOY.md              # 新机部署说明书（按它做）
```

## 一分钟看懂用法

1. 先读 `soul.md` + `note.md`（个人身份、规则、当前便签）；它们是「上线成本」。
2. 需要细节时，跑 `python tools/query.py "问题"` 查判断，只拿编号/标题。
3. 要原文按 `sources` 指针找 `sessions/`（`find_session.py` 只回文件+行号+摘要）。
4. 用完觉得某条判断有用 → `mark_used.py`；没有「验」的条目定期 review。

核心原则：**只搬成品，不搬原料**；同一份内容不只读第二遍。

## 安装

完整步骤、依赖和验收见 [DEPLOY.md](DEPLOY.md)。最短版：

```powershell
git clone https://gitee.com/liuwenxiang890222/dsh-memory-v3.git C:\dsh-memory-v3
cd C:\dsh-memory-v3
python -m pip install -r requirements.txt
# 按 DEPLOY.md 复制模板、设置 DSH_MEMORY_V3_DIR；再到 DSH Plugins 里安装 .\plugin
```

## 边界（如实说）

- 记忆质量靠你写下的判断与出处；工具只做检索/体检，不替你思考。
- `query.py` 是字符 bigram TF-IDF 的轻量检索，不是向量数据库，不保证语义召回；实测数据见 DEPLOY/README 的说明。
- 面板是只读呈现 + 三个整理选项；不改你的判断/原文。
- 可选维护脚本 `watch.mjs`/`sync.mjs` 有本机环境默认值；不配也能用核心。

## 更多

- [DEPLOY.md](DEPLOY.md)：从零部署（Windows + DSH + Python）
- `plugin/docs/DETAIL.md`：面板说明
- 来源与设计：这套东西从「只装 soul+note 就能上线」一路长出来；实测与来历留在本地原库，不在公开快照里。
