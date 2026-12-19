# -*- coding: utf-8 -*-
"""tools/usage_stats.py —— 从 query-log.tsv 统计每条判断的「最近一次 / 次数」
输出 staging/usage-stats.json：{"J-0079": {"count": 3, "last": "2026-12-12"}, ...}
"""
import io, os, re, json, datetime, collections

BASE = os.environ.get("DSH_MEMORY_V3_DIR", r"E:\dsh-memory-v3")
LOG = os.path.join(BASE, "staging", "query-log.tsv")
OUT = os.path.join(BASE, "staging", "usage-stats.json")

def main():
    stats = {}
    if os.path.exists(LOG):
        for line in io.open(LOG, encoding="utf-8"):
            parts = line.rstrip("\n").split("\t")
            if len(parts) < 5: continue
            day = parts[0][:10]
            for m in re.finditer(r"(J-\d{4})\(([\d.]+)\)", parts[4]):
                num = m.group(1)
                s = stats.setdefault(num, {"count": 0, "last": ""})
                s["count"] += 1
                if day > s["last"]: s["last"] = day
    io.open(OUT, "w", encoding="utf-8").write(json.dumps(stats, ensure_ascii=False, indent=1))
    print(f"统计完成：{len(stats)} 条有使用记录")
    for num, s in sorted(stats.items(), key=lambda x: -x[1]["count"])[:6]:
        print(f"  {num}  用了 {s['count']} 次  最近 {s['last']}")

if __name__ == "__main__":
    main()
