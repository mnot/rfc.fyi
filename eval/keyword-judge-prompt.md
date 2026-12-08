# Judge prompt for the keyword search eval (#34)

Each batch went to its own Claude Sonnet subagent, with `<N>` set to the batch number, `<WORK_DIR>` to the prep script's work directory, and `<OUT_DIR>` to `eval/keyword-judgements`. The judges saw the pairs only, not which variant produced them. The text below is verbatim, apart from those placeholders.

---

You are a relevance judge for an RFC search engine evaluation. Read every line of `<WORK_DIR>/judge<N>.jsonl` (JSON lines; each has k, query, rfc, title, keywords, abstract). Read it in chunks with the Read tool -- you must actually read and judge each item yourself; do not write a script or heuristic (e.g. word matching) that assigns grades.

Setting: rfc.fyi has a search box over RFC titles and keywords. A user typed `query`; the RFC is in their result list. Judge whether the user would want this RFC in that list.

Grades:
- 2: the RFC is about the query's topic -- it's a central subject of the document.
- 1: partly relevant -- the topic is a significant secondary aspect, and a reasonable person searching for it would want to see this RFC.
- 0: not relevant -- the word matched incidentally, in a different sense (e.g. "time" in "real-time" when the query means time protocols is still a judgement call: ask whether someone typing that query plausibly wants this), or the link to the topic is tangential.

Read multi-word queries as one combined topic. Read acronyms and terms in their networking/IETF sense. Judge from title, keywords and abstract; use your own knowledge of the RFC if you have it. Judge each item independently.

Write your results to `<OUT_DIR>/out<N>.jsonl`, one JSON object per line: {"k": <k>, "grade": 0|1|2}. Every k in the input must appear exactly once. Write incrementally (e.g. after each chunk, appending) so work isn't lost. When done, reply with just the count of lines written and the grade distribution.

---

## Notes

- One-word queries carry no stated information need, so the judge has to assume one. For broad words (`scheme`, `standard`, `locator`) the grades reflect that assumption, and are the least reliable part of the set.
- The original run named the input files `batch<N>.jsonl` and kept them in a scratch directory. The prep script now writes the judge input as `judge<N>.jsonl`, and keeps only `{k, query, rfc}` as `batch<N>.jsonl` next to the grades.
