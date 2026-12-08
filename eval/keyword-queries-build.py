#!/usr/bin/env python3
"""Build eval/keyword-queries.json: hand-written queries plus a seeded sample.

The hand-written ones are what I'd expect people to type into a title and
keyword box; the sample guards against that list being shaped to flatter one
variant. Sampled terms come half from title words and half from keyword words,
restricted to terms in 5-200 RFCs (topical, not "protocol" or "internet").
"""
import collections, json, random, re

ISSUE = [
    "pgp",
    "openpgp",
    "privacy",
    "cryptography",
    "pretty good privacy",
    "public-key cryptography",
    "mime",
]
TOPICAL = [  # keyword forms of eval/queries.json topical group
    "quic congestion",
    "certificate revocation",
    "zone transfer",
    "http/2 header compression",
    "http/3 compression",
    "tls 1.3 handshake",
    "bgp route reflection",
    "dkim",
    "spf",
    "dmarc",
    "nat traversal",
    "turn relay",
    "pkce",
    "stateless address autoconfiguration",
    "neighbor discovery",
    "cbor",
    "cose",
    "path mtu discovery",
    "tcp retransmission timer",
    "explicit congestion notification",
    "dns over https",
    "dnssec validation",
    "starttls smtp",
    "imap",
    "http caching",
    "problem details",
    "web linking",
    "acme",
    "srtp",
    "multipath tcp",
    "jwt",
    "cubic",
    "svcb",
    "quic datagram",
    "messaging layer security",
]
GENERAL = [
    "tls",
    "oauth",
    "ipv6 address",
    "email authentication",
    "json",
    "uri",
    "sip",
    "bgp security",
    "multicast",
    "kerberos",
    "ldap",
    "snmp mib",
    "mpls",
    "ntp",
    "websocket",
    "cookie",
    "x.509",
    "utf-8",
    "unicode",
    "key exchange",
    "denial of service",
    "time",
    "rtp payload",
    "public-key",
    "end-to-end",
    "peer-to-peer",
    "key",
    "security considerations",
    "network management",
    "access control",
    "authentication",
    "compression",
    "routing",
    "encryption",
    "dns",
    "http",
    "ipsec",
    "vpn",
    "sensor",
    "iot",
]

STOP = set(
    """the and for with from into over under using use via its are was
this that these those their there about between within without based towards
part version extensions extension protocol internet""".split()
)


def vocab(rfcs, field):
    df = collections.Counter()
    for v in rfcs.values():
        if field == "title":
            words = v["title"].split()
        else:
            words = [w for k in v.get("keywords") or [] for w in k.split()]
        clean = {re.sub(r"""[\]().,?"']""", "", w.lower()) for w in words}
        df.update(
            w for w in clean if re.fullmatch(r"[a-z][a-z0-9]{3,}", w) and w not in STOP
        )
    return sorted(w for w, n in df.items() if 5 <= n <= 200)


rfcs = json.load(open("var/rfcs.json"))
rng = random.Random(34)
sampled = rng.sample(vocab(rfcs, "title"), 15) + rng.sample(vocab(rfcs, "keywords"), 15)
queries, seen = [], set()
for src, qs in (
    ("issue", ISSUE),
    ("topical", TOPICAL),
    ("general", GENERAL),
    ("sampled", sampled),
):
    for q in qs:
        if q not in seen:
            seen.add(q)
            queries.append(
                {
                    "id": f"{src}-{len([x for x in queries if x['source']==src])+1:02d}",
                    "source": src,
                    "query": q,
                }
            )
json.dump(
    {"notes": __doc__, "queries": queries},
    open("eval/keyword-queries.json", "w"),
    indent=1,
)
print(len(queries), sampled)
