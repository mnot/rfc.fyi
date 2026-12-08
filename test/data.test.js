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

const keyworded = (title, keywords) => ({ ...rfc('ietf'), title, keywords })

test('every word of a keyword phrase is searchable (#34)', async () => {
  const data = await load({
    RFC2440: keyworded('OpenPGP Message Format', ['PGP', 'pretty good privacy']),
    RFC4880: keyworded('OpenPGP Message Format', ['public-key cryptography']),
    RFC1: keyworded('Unrelated', ['electronic mail'])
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
  const data = await load({ RFC1: keyworded('Unrelated', ['real-time transport']) })
  assert.deepEqual([...data.searchRfcs(['time'])], [])
  assert.deepEqual([...data.searchRfcs(['real-time'])], ['RFC1'])
  assert.deepEqual([...data.searchRfcs(['transport'])], ['RFC1'])
})

test('title words are searchable, alone and with keywords', async () => {
  const data = await load({
    RFC2015: keyworded('MIME Security with Pretty Good Privacy (PGP)', ['MIME-PGP']),
    RFC2440: keyworded('OpenPGP Message Format', ['PGP', 'pretty good privacy']),
    RFC1: keyworded('Unrelated', [])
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

const titled = (title, status = 'current') => ({ ...rfc('ietf'), title, status })

function numberData () {
  return load({
    RFC9: titled('Nine'),
    RFC91: titled('Ninety-One'),
    RFC793: titled('Transmission Control Protocol', 'obsoleted'),
    RFC910: titled('Multimedia Mail'),
    RFC911: titled('EGP Gateway'),
    RFC1091: titled('Telnet Terminal-Type'),
    RFC9110: titled('HTTP Semantics'),
    RFC9111: titled('HTTP Caching'),
    RFC9113: titled('HTTP/2')
  })
}

test('RFC numbers are read with or without an RFC prefix and padding', async () => {
  const data = await numberData()
  assert.equal(data.parseNumber('9110'), '9110')
  assert.equal(data.parseNumber('rfc9110'), '9110')
  assert.equal(data.parseNumber('RFC9110'), '9110')
  assert.equal(data.parseNumber('0793'), '793')
  assert.equal(data.parseNumber('0'), '')
  assert.equal(data.parseNumber('http'), null)
  assert.equal(data.parseNumber('rfc'), null)
  assert.deepEqual(data.parseQuery(['RFC', '9110']), { numbers: ['9110'], words: [] })
  assert.deepEqual(data.parseQuery(['rfc']), { numbers: [], words: ['rfc'] })
  assert.deepEqual(data.parseQuery(['0']), { numbers: [], words: [] })
  assert.equal(data.isNumberQuery(['rfc', '91']), true)
  assert.equal(data.isNumberQuery(['http', '91']), false)
  assert.equal(data.isNumberQuery(['0']), false)
})

test('numbers list every RFC they prefix, from two digits', async () => {
  const data = await numberData()
  const search = (...words) => [...data.searchRfcs(words)].sort(data.rfcSort)
  assert.deepEqual(search('9'), ['RFC9'])
  assert.deepEqual(search('91'), ['RFC91', 'RFC910', 'RFC911', 'RFC9110', 'RFC9111', 'RFC9113'])
  assert.deepEqual(search('rfc911'), ['RFC911', 'RFC9110', 'RFC9111', 'RFC9113'])
  assert.deepEqual(search('RFC', '0793'), ['RFC793'])
  assert.deepEqual(search('99'), [])
  // Numbers are alternatives; words narrow them, in either order.
  assert.deepEqual(search('910', '9113'), ['RFC910', 'RFC9113'])
  assert.deepEqual(search('http', '911'), ['RFC9110', 'RFC9111', 'RFC9113'])
  assert.deepEqual(search('911', 'caching'), ['RFC9111'])
})

test('exact matches are the numbers that name an RFC', async () => {
  const data = await numberData()
  assert.deepEqual([...data.exactRfcs(['rfc', '911', 'http', '912'])], ['RFC911'])
})

test('RFC numbers survive the punctuation they are pasted with', async () => {
  const data = await numberData()
  assert.equal(data.parseNumber('9110.'), '9110')
  assert.equal(data.parseNumber('RFC9110,'), '9110')
  assert.equal(data.parseNumber('(RFC9110);'), '9110')
  assert.equal(data.parseNumber('9110a'), null)
  assert.deepEqual(data.parseQuery(['(RFC', '9110),']), { numbers: ['9110'], words: [] })
  assert.deepEqual([...data.searchRfcs(['RFC', '911.'])].sort(data.rfcSort),
    ['RFC911', 'RFC9110', 'RFC9111', 'RFC9113'])
})

test('searches can be passed already parsed', async () => {
  const data = await numberData()
  const parsed = data.parseQuery(['http', '911'])
  assert.deepEqual([...data.searchRfcs(parsed)], [...data.searchRfcs(['http', '911'])])
  assert.equal(data.isNumberQuery(data.parseQuery(['rfc', '91'])), true)
  assert.deepEqual([...data.exactRfcs(data.parseQuery(['911']))], ['RFC911'])
})
