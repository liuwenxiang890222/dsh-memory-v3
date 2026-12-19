# -*- coding: utf-8 -*-
"""tools/find_session.py —— 在会话原文里找相关段落
用法：python find_session.py "360 驱动删不掉"
输出：命中段落 + 文件 + 行号（只给指针，不给全文）
"""
import io, os, re, sys, glob
from collections import Counter
import numpy as np

MEMORY_DIR = os.environ.get("DSH_MEMORY_V3_DIR", r"E:\dsh-memory-v3")
SESS = os.path.join(MEMORY_DIR, "sessions")
STOP = ["怎么","什么","为什么","如何","多少","要不要","有没有","是不是","能不能",
        "时候","一下","可以","应该","需要","的话","我们","你们","还是","或者",
        "因为","所以","但是","而且","这个","那个","这种","那种","一个","一种"]

def clean(s):
    for w in STOP: s = s.replace(w, " ")
    return re.sub(r"[的了着吗呢吧啊呀哦嗯、，。；：？！\"'（）()\[\]`*#\-|]+", " ", s)

def grams(s):
    s = re.sub(r"\s+", "", s)
    return [s[i:i+2] for i in range(len(s)-1)] or ([s] if s else [])

def load_chunks(size=220, hop=110):
    chunks = []
    for f in sorted(glob.glob(os.path.join(SESS, "*.md"))):
        lines = io.open(f, encoding="utf-8", errors="ignore").read().splitlines()
        buf, start = "", 0
        for i, line in enumerate(lines, 1):
            if not line.strip():
                if len(buf) >= 60:
                    chunks.append((os.path.basename(f), start, buf[:size*3]))
                    buf, start = "", 0
                continue
            if not buf: start = i
            buf += line.strip() + " "
            while len(buf) >= size:
                chunks.append((os.path.basename(f), start, buf[:size]))
                buf = buf[hop:]; start = i
        if len(buf) >= 60: chunks.append((os.path.basename(f), start, buf[:size*3]))
    return chunks

class SessionIndex:
    def __init__(self):
        self.chunks = load_chunks()
        df = Counter()
        for _, _, t in self.chunks:
            for g in set(grams(clean(t))): df[g] += 1
        self.vocab = {g: i for i, (g, _) in enumerate(df.most_common(30000))}
        N = len(self.chunks)
        self.idf = np.array([np.log((N+1)/(df[g]+1))+1.0 for g in self.vocab], dtype=np.float32)
        M = np.zeros((N, len(self.vocab)), dtype=np.float32)
        for k, (_, _, t) in enumerate(self.chunks):
            for g in grams(clean(t)):
                j = self.vocab.get(g)
                if j is not None: M[k, j] += 1
        M *= self.idf
        M /= (np.linalg.norm(M, axis=1, keepdims=True)+1e-9)
        self.M = M

    def query(self, q, k=6):
        qv = np.zeros(len(self.vocab), dtype=np.float32)
        for g in grams(clean(q)):
            j = self.vocab.get(g)
            if j is not None: qv[j] += 1
        if qv.sum() == 0: return []
        qv *= self.idf; qv /= (np.linalg.norm(qv)+1e-9)
        sims = self.M @ qv
        order = np.argsort(-sims)[:k]
        return [(self.chunks[i][0], self.chunks[i][1], float(sims[i]), self.chunks[i][2]) for i in order if sims[i] > 0.03]

def _log(q, res, dt):
    import datetime
    path = os.path.join(MEMORY_DIR, "staging", "session-log.tsv")
    os.makedirs(os.path.dirname(path), exist_ok=True)
    stamp = datetime.datetime.now().strftime("%Y-%m-%d %H:%M:%S")
    hits = " | ".join(f"{f}:{ln}" for f, ln, s, _ in res[:3])
    with io.open(path, "a", encoding="utf-8") as fh:
        fh.write(f"{stamp}\t{dt*1000:.0f}ms\t{q}\t{len(res)}\t{hits}\n")

if __name__ == "__main__":
    import time
    q = " ".join(sys.argv[1:])
    t0 = time.time(); idx = SessionIndex(); res = idx.query(q, 6)
    _log(q, res, time.time() - t0)
    print(f"查询：{q}   （{len(idx.chunks)} 段，{time.time()-t0:.1f}s 建索引）")
    for f, line, s, text in res:
        print(f"\n  {s:.3f}  {f}:{line}")
        print(f"        {re.sub(chr(10),' ', text[:110])}")
