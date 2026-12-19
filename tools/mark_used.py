# -*- coding: utf-8 -*-
"""mark_used.py —— 记录"查到的判断有没有被用上"
用法：python mark_used.py J-0079 yes|no "备注"
"""
import io, os, sys, datetime
BASE = os.environ.get("DSH_MEMORY_V3_DIR", r"E:\dsh-memory-v3")
path = os.path.join(BASE, "staging", "query-useful.tsv")
os.makedirs(os.path.dirname(path), exist_ok=True)
if len(sys.argv) < 3:
    print("用法：python mark_used.py <J-编号> <yes|no> [备注]")
    raise SystemExit(0)
num, verdict = sys.argv[1], sys.argv[2]
note = " ".join(sys.argv[3:])
stamp = datetime.datetime.now().strftime("%Y-%m-%d %H:%M:%S")
with io.open(path, "a", encoding="utf-8") as f:
    f.write(f"{stamp}\t{num}\t{verdict}\t{note}\n")
print(f"已记：{num} → {verdict}")
