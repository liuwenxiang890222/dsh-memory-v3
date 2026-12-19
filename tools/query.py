# -*- coding: utf-8 -*-
"""query.py v2：去疑问词 + 标题加权 + 低分兜底"""
import io, os, re, sys
from collections import Counter
import numpy as np

JUDGE = os.environ.get("JUDGMENTS", os.path.join(os.environ.get("DSH_MEMORY_V3_DIR", r"E:\dsh-memory-v3"), "judgments.md"))
STOP = ["怎么","什么","为什么","如何","多少","要不要","有没有","是不是","能不能",
        "时候","一下","可以","应该","需要","的话","这样","那样","我们","你们",
        "的时候","之后","之前","还是","或者","以及","因为","所以","但是","而且",
        "这个","那个","这种","那种","一个","一种","就是","不是","没有","已经"]

def clean(s):
    for w in STOP: s = s.replace(w, " ")
    s = re.sub(r"[的了着吗呢吧啊呀哦嗯、，。；：？！\"'（）()\[\]`*#\-]+", " ", s)
    return s

def grams(s):
    s = re.sub(r"\s+", "", s)
    if not s: return []
    return [s[i:i+2] for i in range(len(s)-1)] or [s]

USAGE = os.path.join(os.path.dirname(JUDGE), "staging", "usage-stats.json")
_REC_TAU_DAYS = 30.0      # 近因衰减：30 天减到 1/e
_FREQ_CAP = 20            # 频次封顶

def _usage_weight(num):
    """时间权重：最近用过的、用得多的，抬一点。没有记录就返回 1.0"""
    try:
        import json, datetime
        stats = json.load(io.open(USAGE, encoding="utf-8"))
    except Exception:
        return 1.0
    rec = stats.get(num)
    if not rec:
        return 1.0
    try:
        last = datetime.date.fromisoformat(rec.get("last") or "")
        days = max(0, (datetime.date.today() - last).days)
    except Exception:
        days = 365
    import math
    recency = math.exp(-days / _REC_TAU_DAYS)              # 0..1
    freq = min(1.0, math.log1p(rec.get("count", 0)) / math.log1p(_FREQ_CAP))
    return 1.0 + 0.25 * recency + 0.15 * freq


def load_blocks():
    text = io.open(JUDGE, encoding="utf-8-sig").read()
    out = []
    for b in re.split(r"^## ", text, flags=re.M)[1:]:
        lines = b.splitlines()
        title = lines[0].strip()
        # 只索引「条件」和「判断」。出处/失效/状态/验 这四行是元数据，
        # 里面的字样（"第 828 轮"、"怎么做/几步/参数"）会把无关判断顶上来。
        # 注意「验（补充，2026-12-13）：…」这种写法：标记后面跟的是括号不是冒号。
        body = [l for l in lines[1:] if not re.match(r"^\s*-\s*(出处|失效|状态|验)[（(：:]", l)]
        out.append((title.split("·")[0].strip(), title, "\n".join(body)))
    return out

class Index:
    TITLE_W = 2.0
    def __init__(self):
        self.blocks = load_blocks()
        df = Counter()
        for _, title, body in self.blocks:
            for g in set(grams(clean(title)) + grams(clean(body))): df[g] += 1
        self.vocab = {g: i for i, (g, _) in enumerate(df.most_common(20000))}
        N = len(self.blocks)
        self.idf = np.array([np.log((N+1)/(df[g]+1))+1.0 for g in self.vocab], dtype=np.float32)
        M = np.zeros((N, len(self.vocab)), dtype=np.float32)
        for k, (_, title, body) in enumerate(self.blocks):
            for g in grams(clean(title)):
                j = self.vocab.get(g)
                if j is not None: M[k, j] += self.TITLE_W
            for g in grams(clean(body)):
                j = self.vocab.get(g)
                if j is not None: M[k, j] += 1
        M *= self.idf
        M /= (np.linalg.norm(M, axis=1, keepdims=True)+1e-9)
        self.M = M

    def _sims(self, qv):
        return self.M @ qv

    def query(self, q, k=10):
        qv = np.zeros(len(self.vocab), dtype=np.float32)
        for g in grams(clean(q)):
            j = self.vocab.get(g)
            if j is not None: qv[j] += 1
        if qv.sum() == 0: return []
        qv *= self.idf; qv /= (np.linalg.norm(qv)+1e-9)
        sims = self._sims(qv)
        # 时间权重：词面相似 × (1 + 近因 + 频次)
        sims = np.array([sims[i] * _usage_weight(self.blocks[i][0]) for i in range(len(sims))], dtype=np.float32)
        order = np.argsort(-sims)[:k]
        res = [(self.blocks[i][0], self.blocks[i][1], float(sims[i])) for i in order if sims[i] > 0.01]
        # 兜底：最高分太低时，退回原始（不清洗）问法再查一次
        if (not res) or res[0][2] < 0.08:
            qv2 = np.zeros(len(self.vocab), dtype=np.float32)
            for g in grams(re.sub(r"\s+","",q)):
                j = self.vocab.get(g)
                if j is not None: qv2[j] += 1
            if qv2.sum() > 0:
                qv2 *= self.idf; qv2 /= (np.linalg.norm(qv2)+1e-9)
                sims2 = self._sims(qv2)
                o2 = np.argsort(-sims2)[:k]
                res2 = [(self.blocks[i][0], self.blocks[i][1], float(sims2[i])) for i in o2 if sims2[i] > 0.01]
                if res2 and (not res or res2[0][2] > res[0][2]): res = res2
        return res

def _log(q, res, dt):
    import datetime
    path = os.path.join(os.path.dirname(JUDGE), "staging", "query-log.tsv")
    os.makedirs(os.path.dirname(path), exist_ok=True)
    stamp = datetime.datetime.now().strftime("%Y-%m-%d %H:%M:%S")
    hits = " | ".join(f"{num}({sc:.2f})" for num, _, sc in res[:3])
    with io.open(path, "a", encoding="utf-8") as f:
        f.write(f"{stamp}\t{dt*1000:.0f}ms\t{q}\t{len(res)}\t{hits}\n")

if __name__ == "__main__":
    import time
    q = " ".join(sys.argv[1:])
    t0 = time.time()
    idx = Index(); res = idx.query(q, 10)
    dt = time.time() - t0
    _log(q, res, dt)
    print(f"查询：{q}")
    for num, title, sc in res:
        print(f"  {sc:.3f}  {title[:52]}")
