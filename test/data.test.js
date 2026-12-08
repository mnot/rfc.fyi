/* Tests for data.js tag filtering.
 *
 * Run with `make test`, or `node --test test/`.
 */

import { test, afterEach } from 'node:test'
import assert from 'node:assert/strict'

import RfcData, { NO_WG } from '../data.js'

const realFetch = globalThis.fetch
afterEach(() => { globalThis.fetch = realFetch })

const rfc = (stream, wg) => ({
  status: 'current',
  level: 'std',
  stream,
  title: 'A Title',
  keywords: [],
  ...(wg ? { wg } : {})
})

function load (rfcs) {
  const files = { 'var/tags.json': {}, 'var/rfcs.json': rfcs, 'var/refs.json': {} }
  globalThis.fetch = async (url) => ({ json: async () => files[url] })
  return new Promise(resolve => {
    const data = new RfcData(() => resolve(data))
  })
}

test('RFCs without a WG can be filtered on', async () => {
  const data = await load({
    RFC1: rfc('ietf', 'httpbis'),
    RFC2: rfc('ietf'),
    RFC3: rfc('independent'),
    RFC4: rfc('irtf')
  })
  assert.equal(data.loadError, undefined)
  const filter = (tags) => [...data.listTaggedRfcs(new Map(tags))].sort()

  assert.deepEqual(filter([['wg', NO_WG]]), ['RFC2', 'RFC3', 'RFC4'])
  // AD-sponsored, which is what #36 was after.
  assert.deepEqual(filter([['wg', NO_WG], ['stream', 'ietf']]), ['RFC2'])
  assert.deepEqual(filter([['wg', 'httpbis']]), ['RFC1'])
})

test('the no-WG tag is not stored on the RFC itself', async () => {
  const data = await load({ RFC2: rfc('ietf') })
  assert.equal(data.rfcs.RFC2.wg, undefined)
  assert.equal(data.rfcTag(data.rfcs.RFC2, 'wg'), NO_WG)
})

const titled = (title, keywords) => ({ ...rfc('ietf'), title, keywords })

test('every word of a keyword phrase is searchable (#34)', async () => {
  const data = await load({
    RFC2440: titled('OpenPGP Message Format', ['PGP', 'pretty good privacy']),
    RFC4880: titled('OpenPGP Message Format', ['public-key cryptography']),
    RFC1: titled('Unrelated', ['electronic mail'])
  })
  const search = (q) => [...data.searchRfcs(q.split(' '))].sort()

  assert.deepEqual(search('privacy'), ['RFC2440'])
  assert.deepEqual(search('pretty good privacy'), ['RFC2440'])
  assert.deepEqual(search('cryptography'), ['RFC4880'])
  assert.deepEqual(search('public-key cryptography'), ['RFC4880'])
  // Prefixes still match, and the first word works as it always did.
  assert.deepEqual(search('crypto'), ['RFC4880'])
  assert.deepEqual(search('pretty'), ['RFC2440'])
})

test('keywords are not split on hyphens', async () => {
  const data = await load({ RFC1: titled('Unrelated', ['real-time transport']) })
  assert.deepEqual([...data.searchRfcs(['time'])], [])
  assert.deepEqual([...data.searchRfcs(['real-time'])], ['RFC1'])
  assert.deepEqual([...data.searchRfcs(['transport'])], ['RFC1'])
})

test('title words are searchable, alone and with keywords', async () => {
  const data = await load({
    RFC2015: titled('MIME Security with Pretty Good Privacy (PGP)', ['MIME-PGP']),
    RFC2440: titled('OpenPGP Message Format', ['PGP', 'pretty good privacy']),
    RFC1: titled('Unrelated', [])
  })
  const search = (q) => [...data.searchRfcs(q.split(' '))].sort()

  // Title only: RFC2015's keywords don't contain these.
  assert.deepEqual(search('security'), ['RFC2015'])
  assert.deepEqual(search('secur'), ['RFC2015'])
  // Punctuation is stripped from title words.
  assert.deepEqual(search('pgp'), ['RFC2015', 'RFC2440'])
  // One word from the title, one from the keywords.
  assert.deepEqual(search('message privacy'), ['RFC2440'])
  assert.deepEqual(search('unrelated'), ['RFC1'])
})

test('a number finds that RFC', async () => {
  const data = await load({
    RFC2440: titled('OpenPGP Message Format', []),
    RFC4880: titled('OpenPGP Message Format', [])
  })
  assert.deepEqual([...data.searchRfcs(['4880'])], ['RFC4880'])
})
