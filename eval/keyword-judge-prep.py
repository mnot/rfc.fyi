#!/usr/bin/env python3
"""Turn keyword-variants.mjs output into blinded judging batches (#34).

Judged: every result B adds over A, every result C adds over B, and a
seeded sample of 8 of A's results per query, as the baseline. The pairs are
pooled across queries and variants, deduplicated and shuffled, so a judge
can't tell which variant produced one, then cut into six batches.

Writes to OUT_DIR, which is what keyword-score.py reads and what's kept in
eval/keyword-judgements/:
  plan.json           per query: result counts, and which RFCs were judged
  batch<N>.jsonl      {k, query, rfc} -- the key a judge's grades refer to

and to WORK_DIR, which is what the judges read; regenerable, so not kept:
  judge<N>.jsonl      the same pairs, plus title, keywords and abstract

Each judge got eval/keyword-judge-prompt.md for one judge<N>.jsonl, and wrote
OUT_DIR/out<N>.jsonl.

  python3 eval/keyword-judge-prep.py RESULTS.json OUT_DIR WORK_DIR
"""

import json
import os
import random
import sys
import xml.etree.ElementTree as ET

SEED = 34
BASELINE_SAMPLE = 8
BATCHES = 6
ABSTRACT_CHARS = 450
NS = {"r": "https://www.rfc-editor.org/rfc-index"}


def abstracts(path):
    out = {}
    for entry in ET.parse(path).getroot().findall("r:rfc-entry", NS):
        doc = entry.find("r:doc-id", NS).text
        node = entry.find("r:abstract", NS)
        if node is not None:
            text = " ".join("".join(node.itertext()).split())
            ellipsis = "…" if len(text) > ABSTRACT_CHARS else ""
            out[doc] = text[:ABSTRACT_CHARS] + ellipsis
    return out


def main(results_path, out_dir, work_dir):
    results = json.load(open(results_path))["results"]
    rfcs = json.load(open("var/rfcs.json"))
    abstract = abstracts("var/rfc-index.xml")

    # One generator, in this order: the plan's samples, then the shuffle.
    rng = random.Random(SEED)
    plan, pairs = [], []
    for r in results:
        a, b, c = (r["results"][k] for k in "ABC")
        in_a, in_b = set(a), set(b)
        judged = {
            "A": rng.sample(a, min(BASELINE_SAMPLE, len(a))),
            "B": [n for n in b if n not in in_a],
            "C": [n for n in c if n not in in_b],
        }
        plan.append(
            {
                "id": r["id"],
                "query": r["query"],
                "n": {"A": len(a), "B": len(b), "C": len(c)},
                "judged": judged,
            }
        )
        pairs += [(r["query"], n) for names in judged.values() for n in names]
    pairs = sorted(set(pairs))
    rng.shuffle(pairs)

    os.makedirs(out_dir, exist_ok=True)
    os.makedirs(work_dir, exist_ok=True)
    json.dump(plan, open(os.path.join(out_dir, "plan.json"), "w"))
    per = -(-len(pairs) // BATCHES)
    for n in range(BATCHES):
        chunk = list(enumerate(pairs))[n * per : (n + 1) * per]
        with open(os.path.join(out_dir, f"batch{n}.jsonl"), "w") as keys, open(
            os.path.join(work_dir, f"judge{n}.jsonl"), "w"
        ) as full:
            for k, (query, rfc) in chunk:
                keys.write(json.dumps({"k": k, "query": query, "rfc": rfc}) + "\n")
                item = {
                    "k": k,
                    "query": query,
                    "rfc": rfc,
                    "title": rfcs[rfc]["title"],
                    "keywords": rfcs[rfc]["keywords"],
                    "abstract": abstract.get(rfc, ""),
                }
                full.write(json.dumps(item) + "\n")
    print(f"{len(pairs)} pairs in {BATCHES} batches of up to {per}")


if __name__ == "__main__":
    main(*sys.argv[1:4])
