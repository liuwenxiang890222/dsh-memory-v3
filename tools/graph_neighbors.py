# -*- coding: utf-8 -*-
"""tools/graph_neighbors.py —— 只需机械边：同会话 + 轮次接近
用法：python graph_neighbors.py J-0086 [--hops 2]
不写任何文件，每次从 judgments.md 现算（不会产生僵尸边）
"""
import io, os, re, sys
from collections import defaultdict

JUDGE = os.path.join(os.environ.get("DSH_MEMORY_V3_DIR", r"E:\dsh-memory-v3"), "judgments.md")
MAX_GAP = 30          # 同一会话里轮次差 ≤ 30 才算一条边

def load():
    text = io.open(JUDGE, encoding="utf-8").read()
    out = []
    for b in re.split(r"^## ", text, flags=re.M)[1:]:
        lines = b.splitlines()
        title = lines[0].strip()
        num = title.split("·")[0].strip()
        body = "\n".join(lines[1:])
        m = re.search(r"(\d{4}-\d{2}-\d{2}_\d+)\.md", body)
        sess = m.group(1) if m else None
        rounds = re.findall(r"第\s*(\d+)\s*[–\-~]?\s*(\d+)?\s*轮", body)
        lo = hi = None
        if rounds:
            a, bb = rounds[0]
            lo = int(a); hi = int(bb) if bb else lo
        if lo is None:
            m2 = re.search(r"(\d{1,3})\s*[–\-]\s*(\d{1,3})\s*轮", body)
            if m2: lo, hi = int(m2.group(1)), int(m2.group(2))
        if hi is None: hi = lo
        out.append({"num": num, "title": title, "sess": sess, "lo": lo, "hi": hi})
    return out

def build_edges(items):
    """同会话 + 轮次区间接近 → 连边，权重 = 轮次间距"""
    by_sess = defaultdict(list)
    for it in items:
        if it["sess"] and it["lo"] is not None:
            by_sess[it["sess"]].append(it)
    edges = defaultdict(dict)
    for sess, group in by_sess.items():
        group.sort(key=lambda x: x["lo"])
        for i, a in enumerate(group):
            for b in group[i+1:]:
                gap = max(0, b["lo"] - a["hi"])
                if gap > MAX_GAP: break
                edges[a["num"]][b["num"]] = gap
                edges[b["num"]][a["num"]] = gap
    return edges

def main(num, hops=1, top=8):
    items = load()
    idx = {it["num"]: it for it in items}
    edges = build_edges(items)
    print(f"库 {len(items)} 条，有边的 {len(edges)} 条（同会话 + 轮次差 ≤ {MAX_GAP}）")
    if num not in idx:
        print(f"没有 {num}"); return
    print(f"\n起点：{idx[num]['title']}")
    print(f"       出处 {idx[num]['sess']} 第 {idx[num]['lo']}–{idx[num]['hi']} 轮")
    front = {num: 0}
    for _ in range(hops):
        nxt = {}
        for cur in front:
            for nb, gap in edges.get(cur, {}).items():
                if nb not in front and nb not in nxt:
                    nxt[nb] = gap
        for k, v in nxt.items():
            front[k] = v
    cands = [(k, v) for k, v in front.items() if k != num]
    cands.sort(key=lambda x: x[1])
    print(f"\n连到 {len(cands)} 条（按轮次间距排序，只看前 {top}）：")
    for k, gap in cands[:top]:
        print(f"  {gap:3d} 轮  {idx[k]['title'][:52]}")

if __name__ == "__main__":
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    hops = 1
    for a in sys.argv[1:]:
        if a.startswith("--hops"): hops = int(a.split("=")[-1])
    main(args[0] if args else "J-0086", hops)
