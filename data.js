import * as util from './util.js'

// The WG tag for RFCs that came from no WG -- AD-sponsored, and everything
// outside the IETF stream -- so they can be filtered on like any other.
export const NO_WG = 'none'

export default class RfcData {
  prefixLen = 3

  allRfcs = [] // list of all RFC names
  tags = {} // tags and associated rfcs
  rfcs = {} // RFC objects
  refs = {} // references
  inRefs = {} // inbound references
  words = new Map() // index of word prefixes to RFCs containing them
  keywords = new Map() // index of keyword word prefixes to RFCs containing them
  tagTypes = ['collection', 'status', 'stream', 'level', 'wg']

  constructor (doneCallback) {
    const tagLoader = util.loadJson('var/tags.json')
    const rfcLoader = util.loadJson('var/rfcs.json')
    const refLoader = util.loadJson('var/refs.json')
    Promise.all([tagLoader, rfcLoader, refLoader])
      .then(([tags, rfcs, refs]) => {
        this.tags = tags || {}
        this.rfcs = rfcs || {}
        this.refs = refs || []
        this.createSearchIndex()
        this.computeReferences()
        doneCallback()
      })
      .catch(error => {
        console.error('[Data] Failed to load data:', error)
        this.loadError = error
        this.tags = this.tags || {}
        this.rfcs = this.rfcs || {}
        this.refs = this.refs || []
        doneCallback()
      })
  }

  createSearchIndex () {
    this.allRfcs = Object.keys(this.rfcs)
    this.allRfcs.sort(this.rfcSort)
    this.allRfcs.forEach(rfcName => {
      const rfc = this.rfcs[rfcName]
      // tags
      this.tagTypes.forEach(tagType => {
        const tagName = this.rfcTag(rfc, tagType)
        if (tagName) {
          if (!this.tags) this.tags = {}
          if (!this.tags[tagType]) this.tags[tagType] = {}
          if (!this.tags[tagType][tagName]) {
            this.tags[tagType][tagName] = {
              colour: '',
              rfcs: []
            }
          }
          this.tags[tagType][tagName].rfcs.push(rfcName)
        }
      })
      // index titles and keywords
      this.searchIndex(this.searchWordsOf(rfc, 'title'), rfcName, this.words)
      this.searchIndex(this.searchWordsOf(rfc, 'keywords'), rfcName, this.keywords)
    })
  }

  /* The words a search can match, for the title or the keywords.
   *
   * Keywords are phrases ("pretty good privacy"), so they are split too;
   * indexed whole, only a phrase's first word could ever match (#34).
   * Not (yet) split on `-` or `/`. In eval/keyword-score.py that helps some
   * queries ("s/mime" under "mime") and swamps others (every "real-time"
   * RFC under "time"), and the eval is too small to settle which wins. */
  searchWordsOf (rfc, attr) {
    if (attr === 'title') return rfc.title.split(' ')
    return (rfc.keywords || []).flatMap(phrase => phrase.split(/\s+/))
  }

  rfcTag (rfc, tagType) {
    if (tagType === 'wg') return rfc.wg || NO_WG
    return rfc[tagType]
  }

  searchIndex (words, inputId, index) {
    words.forEach(word => {
      word = this.cleanString(word)
      if (word.length < this.prefixLen) {
        return
      }
      const prefix = word.substring(0, this.prefixLen)
      if (index.has(prefix)) {
        index.get(prefix).add(inputId)
      } else {
        index.set(prefix, new Set([inputId]))
      }
    })
  }

  computeReferences () {
    this.allRfcs.forEach(rfcName => {
      this.inRefs[rfcName] = []
    })
    this.obsoleteRefs = new Map()
    util.forEachKey(this.refs, rfcNum => {
      const rfcName = this.rfcNumtoName(rfcNum)
      const rfcRefs = util.getOr(this.refs, rfcNum, {})
      util.getOr(rfcRefs, 'normative', []).forEach(ref => {
        const refName = this.rfcNumtoName(ref)
        try {
          this.inRefs[refName].push([true, rfcName])
        } catch (error) {
          console.log(`${rfcName} has non-existant normative reference - ${refName}`)
        }
      })
      util.getOr(rfcRefs, 'informative', []).forEach(ref => {
        const refName = this.rfcNumtoName(ref)
        try {
          this.inRefs[refName].push([false, rfcName])
        } catch (error) {
          console.log(`${rfcName} has non-existant informative reference - ${refName}`)
        }
      })
    })

    this.allRfcs.forEach(rfcName => {
      this.calculateObsoleteRefs(rfcName)
    })
  }

  calculateObsoleteRefs (rfcName) {
    if (this.obsoleteRefs.has(rfcName)) {
      return this.obsoleteRefs.get(rfcName)
    }
    const rfc = this.rfcs[rfcName]
    if (!rfc) {
      return 0
    }
    let count = this.inRefs[rfcName] ? this.inRefs[rfcName].length : 0
    // console.log(`Calc ${rfcName}: direct refs = ${count}`)
    if (rfc.obsoletes) {
      rfc.obsoletes.forEach(obsoleteRfc => {
        count += this.calculateObsoleteRefs(obsoleteRfc)
      })
    }
    this.obsoleteRefs.set(rfcName, count)
    return count
  }

  getObsoleteRefs (rfcName) {
    const rfc = this.rfcs[rfcName]
    if (!rfc) {
      return []
    }
    let refs = this.inRefs[rfcName] ? [...this.inRefs[rfcName]] : []
    if (rfc.obsoletes) {
      rfc.obsoletes.forEach(obsoleteRfc => {
        refs = refs.concat(this.getObsoleteRefs(obsoleteRfc))
      })
    }
    return refs
  }

  // An RFC number as people type it: "9110", "rfc9110", or the zero-padded
  // "0793" of the four-digit era. Punctuation pasted along with it, as in
  // "(RFC 9110)," goes. Returns the digits without the padding -- '' for
  // zeros alone, which no RFC number starts with -- or null.
  parseNumber (word) {
    const match = /^\(?(?:rfc)?(\d+)[).,;:]*$/i.exec(word)
    return match ? match[1].replace(/^0+/, '') : null
  }

  // Splits a search into RFC numbers and title words. "RFC 9110" is two
  // words but one number, so an "rfc" right before a number goes; on its own
  // it is still a title word. Numbers that are only zeros are dropped.
  parseQuery (searchWords) {
    const numbers = []
    const words = []
    searchWords.forEach((word, i) => {
      const number = this.parseNumber(word)
      if (number !== null) {
        if (number !== '') numbers.push(number)
      } else if (!(/^\(?rfc$/i.test(word) && i + 1 < searchWords.length &&
          this.parseNumber(searchWords[i + 1]) !== null)) {
        words.push(word)
      }
    })
    return { numbers, words }
  }

  // These take the search as words or as parseQuery() has already split it.
  asParsed (query) {
    return Array.isArray(query) ? this.parseQuery(query) : query
  }

  isNumberQuery (query) {
    const { numbers, words } = this.asParsed(query)
    return numbers.length > 0 && words.length === 0
  }

  // The RFCs the search names exactly, which are listed first and never
  // hidden as obsolete.
  exactRfcs (query) {
    return new Set(this.asParsed(query).numbers
      .map(number => `RFC${number}`)
      .filter(name => name in this.rfcs))
  }

  // One digit names only that RFC; from two, every RFC whose number starts
  // with them, since a single digit would list around a thousand.
  numberMatches (number) {
    const exact = `RFC${number}`
    if (number.length < 2) {
      return new Set(exact in this.rfcs ? [exact] : [])
    }
    return new Set(this.allRfcs.filter(name => name.startsWith(exact)))
  }

  searchRfcs (query) {
    const { numbers, words } = this.asParsed(query)
    let filteredRfcs = new Set(this.allRfcs)
    // Numbers are alternatives to each other ("9110 9111" lists both), and
    // together narrow whatever the words match.
    if (numbers.length > 0) {
      filteredRfcs = numbers.reduce(
        (acc, number) => util.union(acc, this.numberMatches(number)), new Set())
    }
    words.forEach(searchWord => {
      if (searchWord.length >= this.prefixLen || numbers.length + words.length === 1) {
        const wordRfcs = this.searchLookup(searchWord, this.words, 'title')
        const keywordRfcs = this.searchLookup(searchWord, this.keywords, 'keywords')
        filteredRfcs = util.intersect(filteredRfcs, util.union(wordRfcs, keywordRfcs))
      }
    })
    return filteredRfcs
  }

  searchLookup (searchWord, index, attr) {
    searchWord = this.cleanString(searchWord)
    const searchPrefix = searchWord.substring(0, this.prefixLen)
    const matchRfcs = new Set(index.get(searchPrefix))
    if (searchWord.length > this.prefixLen) {
      matchRfcs.forEach(rfcName => {
        const hit = this.searchWordsOf(this.rfcs[rfcName], attr)
          .some(item => this.cleanString(item).startsWith(searchWord))
        if (!hit) matchRfcs.delete(rfcName)
      })
    }
    return matchRfcs
  }

  listTaggedRfcs (activeTags) {
    let filteredRfcs = new Set(this.allRfcs)
    util.forEachKey(this.tags, tagType => {
      const activeTag = activeTags.get(tagType)
      if (activeTag !== undefined) {
        const taggedRfcs = new Set(this.tags[tagType][activeTag].rfcs)
        filteredRfcs = util.intersect(filteredRfcs, taggedRfcs)
      }
    })
    return filteredRfcs
  }

  cleanString (input) {
    const output = input.toLowerCase()
    return output.replace(/[\]().,?"']/g, '')
  }

  // rfc-index.xml doc-ids are unpadded ("RFC768", "RFC10002"), so names are
  // built without the zero padding the four-digit era used to imply. refs.json
  // is mostly bare numbers but carries the odd "RFC9785", so strip a prefix
  // too rather than turning it into RFCNaN.
  rfcNumtoName (rfcNum) {
    return `RFC${parseInt(String(rfcNum).replace(/^RFC/i, ''), 10)}`
  }

  // Unpadded names don't sort numerically as strings, so compare the numbers.
  rfcSort (a, b) {
    return parseInt(a.substring(3), 10) - parseInt(b.substring(3), 10)
  }

  rfcNametoNum (rfcName) {
    const rfcNum = parseInt(rfcName.substring(3))
    return rfcNum.toString()
  }
}
