# -*- coding: utf-8 -*-
"""tools/loop_stats.py —— 读两个日志，算闭环的三个数"""
import io, os, datetime, collections

BASE = os.environ.get("DSH_MEMORY_V3_DIR", r"E:\dsh-memory-v3")
QLOG = os.path.join(BASE, "staging", "query-log.tsv")
ULOG = os.path.join(BASE, "staging", "query-useful.tsv")

def read_tsv(path):
    if not os.path.exists(path): return []
    rows = []
    for line in io.open(path, encoding="utf-8"):
        parts = line.rstrip("\n").split("\t")
        if len(parts) >= 4: rows.append(parts)
    return rows

def main():
    q = read_tsv(QLOG); u = read_tsv(ULOG)
    print("=" * 46)
    print("闭环状态")
    print("=" * 46)
    if q:
        times = []
        for r in q:
            m = r[1].replace("ms", "")
            try: times.append(float(m))
            except: pass
        days = collections.Counter(r[0][:10] for r in q)
        print(f"查询次数：{len(q)}（最近一天 {days.most_common(1)[0][1]} 次）")
        print(f"平均耗时：{sum(times)/len(times):.0f} ms")
        print(f"日期分布：{dict(days)}")
        print("\n最近 3 次查询：")
        for r in q[-3:]:
            print(f"  {r[0][11:16]}  {r[2][:24]}  → {r[4][:60]}")
    else:
        print("还没有查询记录")

    print()
    if u:
        yes = sum(1 for r in u if r[2] == "yes")
        no = sum(1 for r in u if r[2] == "no")
        tot = yes + no
        print(f"标注数：{tot}（有用 {yes} / 无用 {no}）")
        if tot: print(f"使用率：{yes/tot:.0%}")
        print("\n最近标注：")
        for r in u[-3:]:
            print(f"  {r[0][11:16]}  {r[1]}  {r[2]:3s}  {r[3][:40] if len(r)>3 else ''}")
    else:
        print("还没有使用标注")

    print()
    print("=" * 46)
    print("判据：命中率看检索质量，使用率看触发质量")
    print("  命中高 + 使用低 → 检索准但我没用（触发有问题）")
    print("  命中低 + 使用高 → 硬用不相关的（更危险）")
    print("=" * 46)

if __name__ == "__main__":
    main()
