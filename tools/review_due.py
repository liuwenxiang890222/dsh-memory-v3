# -*- coding: utf-8 -*-
"""tools/review_due.py —— 列出该复核的判断（按出处日期算年龄）"""
import io, os, re, datetime, sys

BASE = os.environ.get("DSH_MEMORY_V3_DIR", r"E:\dsh-memory-v3")
JUDGE = os.path.join(BASE, "judgments.md")
SESS = os.path.join(BASE, "sessions")

def block_date(body):
    m = re.search(r"(\d{4})-(\d{2})-(\d{2})", body)
    if m:
        try: return datetime.date(int(m.group(1)), int(m.group(2)), int(m.group(3)))
        except ValueError: pass
    m = re.search(r"sessions[/\\](\d{4})-(\d{2})-(\d{2})", body)
    if m:
        try: return datetime.date(int(m.group(1)), int(m.group(2)), int(m.group(3)))
        except ValueError: pass
    return None

def main(days=14):
    text = io.open(JUDGE, encoding="utf-8").read()
    today = datetime.date.today()
    rows = []
    for b in re.split(r"^## ", text, flags=re.M)[1:]:
        lines = b.splitlines()
        title = lines[0].strip()
        body = "\n".join(lines[1:])
        status = ""
        m = re.search(r"- 状态：(.+)", body)
        if m: status = m.group(1).strip()
        has_ver = "验：" in body or "- 验：" in body
        d = block_date(body)
        age = (today - d).days if d else None
        rows.append((title, status, age, has_ver))

    cand = [r for r in rows if r[1].startswith("候选")]
    used = [r for r in rows if r[1].startswith("用过") or r[1].startswith("验过")]
    print("=" * 52)
    print(f"判断库复核清单（共 {len(rows)} 条，今天 {today}）")
    print("=" * 52)
    print(f"状态分布：候选 {len(cand)} / 用过或验过 {len(used)} / 其它 {len(rows)-len(cand)-len(used)}")
    print(f"带「验」痕迹的：{sum(1 for r in rows if r[3])} 条（{sum(1 for r in rows if r[3])/len(rows):.0%}）")
    overdue = [r for r in cand if r[2] is not None and r[2] >= days]
    overdue.sort(key=lambda r: -(r[2] or 0))
    print(f"\n候选且超过 {days} 天没动：{len(overdue)} 条")
    for title, status, age, ver in overdue[:12]:
        print(f"  {age:3d} 天  {'有验' if ver else '无验'}  {title[:46]}")
    no_ver = [r for r in cand if not r[3]]
    print(f"\n候选但完全没有「验」的：{len(no_ver)} 条（这些只能算『用过』）")
    for title, _, age, _ in no_ver[:8]:
        print(f"  {'?' if age is None else str(age)+'天':>6}  {title[:46]}")

if __name__ == "__main__":
    main(int(sys.argv[1]) if len(sys.argv) > 1 else 14)
