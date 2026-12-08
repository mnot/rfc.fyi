#!/usr/bin/env python3
"""Score the keyword tokenisation variants (#34) from blinded judgements.

Every hit that B adds over A, and that C adds over B, is judged. A is
sampled (8 per query) to estimate the precision of what the site already
returns, so the added hits can be compared against it. Grades: 2 relevant,
1 partly, 0 not; "useful" below means grade >= 1.

Recall is relative to the pool (A + B + C), so it can only say how much of
what *any* variant finds each one finds -- not what none of them finds.

The pipeline, and what eval/keyword-judgements/ keeps from each step:

  keyword-variants.mjs   search results            results.json
  keyword-judge-prep.py  sampling plan, batch keys plan.json, batch<N>.jsonl
  judges                 grades                    out<N>.jsonl

Judges were Claude Sonnet subagents, one grade per pair, blind to the
variant; keyword-judge-prompt.md has the prompt. To reproduce the numbers:

  python3 eval/keyword-score.py eval/keyword-judgements/results.json \\
    eval/keyword-judgements/plan.json eval/keyword-judgements [--all]

Rerunning keyword-variants.mjs against newer RFC data gives results the
grades no longer cover; the script warns about unjudged pairs.

--all includes obsoleted RFCs; the default matches the site's default view.
"""
import collections, glob, json, os, sys

kv = json.load(open(sys.argv[1]))
plan = {p["id"]: p for p in json.load(open(sys.argv[2]))}
jdir = sys.argv[3]
show_all = "--all" in sys.argv
meta = kv["meta"]

items = {}
for f in glob.glob(os.path.join(jdir, "batch*.jsonl")):
    for line in open(f):
        o = json.loads(line)
        items[o["k"]] = (o["query"], o["rfc"])
grade = {}
for f in glob.glob(os.path.join(jdir, "out*.jsonl")):
    for line in open(f):
        line = line.strip()
        if line:
            o = json.loads(line)
            grade[items[o["k"]]] = int(o["grade"])
missing = set(items.values()) - set(grade)
if missing:
    print(f"WARNING: {len(missing)} unjudged pairs", file=sys.stderr)

visible = (lambda n: True) if show_all else (lambda n: meta[n]["status"] != "obsoleted")

tot = collections.Counter()
per_query = []
noisy = collections.Counter()
for r in kv["results"]:
    q = r["query"]
    res = {k: [n for n in r["results"][k] if visible(n)] for k in "ABC"}
    A, B, C = (set(res[k]) for k in "ABC")
    dB, dC = B - A, C - B
    sample = [n for n in plan[r["id"]]["judged"]["A"] if visible(n) and (q, n) in grade]
    pA = sum(grade[(q, n)] >= 1 for n in sample) / len(sample) if sample else 0.0
    estA = pA * len(A)
    gB = [grade[(q, n)] for n in dB if (q, n) in grade]
    gC = [grade[(q, n)] for n in dC if (q, n) in grade]
    tot["unjudged"] += sum((q, n) not in grade for n in dB | dC)
    uB, uC = sum(g >= 1 for g in gB), sum(g >= 1 for g in gC)
    tot.update(
        A=len(A),
        dB=len(dB),
        dC=len(dC),
        uB=uB,
        uC=uC,
        rB=sum(g == 2 for g in gB),
        rC=sum(g == 2 for g in gC),
        sampled=len(sample),
        sampled_u=sum(grade[(q, n)] >= 1 for n in sample),
    )
    tot["estA"] += estA
    noisy[q] = (len(dB) - uB) + (len(dC) - uC)
    per_query.append(
        dict(
            q=q,
            src=r["source"],
            A=len(A),
            dB=len(dB),
            uB=uB,
            dC=len(dC),
            uC=uC,
            pA=pA,
            estA=estA,
        )
    )


if tot["unjudged"]:
    print(
        f"WARNING: {tot['unjudged']} added results have no grade; "
        "the results no longer match the judged run",
        file=sys.stderr,
    )


def pct(a, b):
    return f"{100 * a / b:5.1f}%" if b else "   n/a"


print(
    f"view: {'all RFCs' if show_all else 'default (obsoleted hidden)'}; {len(per_query)} queries\n"
)
print("Precision (share of results judged useful)")
print(
    f"  A, existing results (sampled {tot['sampled']}):  {pct(tot['sampled_u'], tot['sampled'])}"
)
print(
    f"  B adds {tot['dB']:4} results:                  {pct(tot['uB'], tot['dB'])}  ({tot['rB']} graded fully relevant)"
)
print(
    f"  C adds {tot['dC']:4} more on top of B:          {pct(tot['uC'], tot['dC'])}  ({tot['rC']} graded fully relevant)"
)

estA = tot["estA"]
pool = estA + tot["uB"] + tot["uC"]
print("\nUseful results found (A estimated from its sample)")
for name, found in (("A", estA), ("B", estA + tot["uB"]), ("C", pool)):
    print(f"  {name}: {found:7.0f}   pooled recall {pct(found, pool)}")
nA, nB, nC = tot["A"], tot["A"] + tot["dB"], tot["A"] + tot["dB"] + tot["dC"]
print("\nList length and precision of the whole list")
for name, n, u in (("A", nA, estA), ("B", nB, estA + tot["uB"]), ("C", nC, pool)):
    print(f"  {name}: {n:6} results, precision {pct(u, n)}")


def count(pred):
    return sum(1 for p in per_query if pred(p))


print("\nPer query")
print(f"  B gains >=1 useful result:            {count(lambda p: p['uB'] > 0)}")
print(
    f"  B adds results, none useful:          {count(lambda p: p['dB'] > 0 and p['uB'] == 0)}"
)
print(f"  C gains >=1 useful beyond B:          {count(lambda p: p['uC'] > 0)}")
print(
    f"  C adds results beyond B, none useful: {count(lambda p: p['dC'] > 0 and p['uC'] == 0)}"
)
print(
    f"  empty under A, non-empty under B:     {count(lambda p: p['A'] == 0 and p['dB'] > 0)}"
)
print(
    f"  empty under A, non-empty under C:     {count(lambda p: p['A'] == 0 and p['dB'] + p['dC'] > 0)}"
)

print("\nBy query source (useful added / added)")
by = collections.defaultdict(collections.Counter)
for p in per_query:
    by[p["src"]].update(n=1, dB=p["dB"], uB=p["uB"], dC=p["dC"], uC=p["uC"])
for src, c in by.items():
    print(
        f"  {src:8} n={c['n']:3}  B {c['uB']:3}/{c['dB']:<4} {pct(c['uB'], c['dB'])}"
        f"   C {c['uC']:3}/{c['dC']:<4} {pct(c['uC'], c['dC'])}"
    )

print("\nLargest changes (A, +B useful/added, +C useful/added)")
for p in sorted(per_query, key=lambda p: -(p["dB"] + p["dC"]))[:20]:
    print(
        f"  {p['q'][:26]:26} A={p['A']:4} (~{p['pA']*100:3.0f}% useful)"
        f"  +B {p['uB']:3}/{p['dB']:<3}  +C {p['uC']:3}/{p['dC']:<3}"
    )
