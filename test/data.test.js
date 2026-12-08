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
