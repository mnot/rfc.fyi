#!/usr/bin/env node
/* Run the title/keyword prefix search under three tokenisations (#34).
 *
 *   A  before #34: titles split on spaces, keyword phrases indexed whole
 *   B  keyword phrases split on whitespace too -- what data.js now does
 *   C  B, plus `-` and `/` compounds also indexed by their parts
 *
 * The matcher is a reimplementation of data.js searchRfcs() with the
 * tokeniser swapped out; variant B is checked against the real data.js on
 * every query, so a drift between the two fails loudly.
 *
 *   node eval/keyword-variants.mjs eval/keyword-queries.json \
 *     > eval/keyword-judgements/results.json
 */

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
globalThis.fetch = async (url) => ({
  ok: true,
  json: async () => JSON.parse(fs.readFileSync(path.join(root, url), 'utf8'))
})
const { default: RfcData } = await import(path.join(root, 'data.js'))
const quiet = console.log
console.log = () => {}
const data = await new Promise(resolve => { const d = new RfcData(() => resolve(d)) })
console.log = quiet

const PREFIX = data.prefixLen
const clean = s => data.cleanString(s)

function compoundParts (token) {
  const parts = token.split(/[-/]/).filter(Boolean)
  return parts.length > 1 ? [token, ...parts] : [token]
}

const VARIANTS = {
  A: rfc => [
    ...rfc.title.split(' ').map(clean),
    ...rfc.keywords.map(clean)
  ],
  B: rfc => [
    ...rfc.title.split(' ').map(clean),
    ...rfc.keywords.flatMap(k => k.split(/\s+/)).map(clean)
  ],
  C: rfc => [
    ...rfc.title.split(' ').map(clean),
    ...rfc.keywords.flatMap(k => k.split(/\s+/)).map(clean)
  ].flatMap(compoundParts)
}

function build (tokenise) {
  const tokens = new Map()
  const index = new Map()
  for (const name of data.allRfcs) {
    const toks = tokenise(data.rfcs[name]).filter(t => t.length > 0)
    tokens.set(name, toks)
    for (const t of toks) {
      if (t.length < PREFIX) continue
      const p = t.substring(0, PREFIX)
      if (!index.has(p)) index.set(p, new Set())
      index.get(p).add(name)
    }
  }
  return { tokens, index }
}

/* Same control flow as data.js searchRfcs(), including its quirks: numbers
 * are split out by data.js's own parseQuery() and matched by numberMatches(),
 * and short words are ignored unless they are the only term. Only the word
 * matching is reimplemented, since that's what the variants change. */
function search ({ tokens, index }, query) {
  const { numbers, words } = data.parseQuery(query)
  let out = new Set(data.allRfcs)
  if (numbers.length > 0) {
    out = new Set(numbers.flatMap(number => [...data.numberMatches(number)]))
  }
  for (const raw of words) {
    if (raw.length >= PREFIX || numbers.length + words.length === 1) {
      const w = clean(raw)
      const hits = new Set()
      for (const name of index.get(w.substring(0, PREFIX)) || []) {
        if (w.length <= PREFIX || tokens.get(name).some(t => t.startsWith(w))) hits.add(name)
      }
      out = new Set([...out].filter(n => hits.has(n)))
    }
  }
  return out
}

const built = Object.fromEntries(Object.entries(VARIANTS).map(([k, f]) => [k, build(f)]))
const queries = JSON.parse(fs.readFileSync(process.argv[2], 'utf8')).queries
const results = []
for (const q of queries) {
  const words = q.query.split(' ').filter(Boolean)
  const row = { ...q, results: {} }
  for (const v of Object.keys(VARIANTS)) {
    row.results[v] = [...search(built[v], words)].sort(data.rfcSort)
  }
  const real = [...data.searchRfcs(words)].sort(data.rfcSort)
  if (JSON.stringify(real) !== JSON.stringify(row.results.B)) {
    throw new Error(`variant B diverges from data.js on ${JSON.stringify(q.query)}`)
  }
  results.push(row)
}
// Status only, for the RFCs returned: it's all keyword-score.py needs to
// apply the site's default view, and the judges' context comes from
// keyword-judge-prep.py instead.
const returned = new Set(results.flatMap(r => Object.values(r.results).flat()))
const meta = Object.fromEntries([...returned].sort(data.rfcSort)
  .map(n => [n, { status: data.rfcs[n].status }]))
process.stdout.write(JSON.stringify({ results, meta }))
