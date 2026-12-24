# Save Garage - Copyright (C) 2026 NotHGM - GNU GPL v3 with the additional terms in NOTICE; see LICENSE.
"""Vehicle share codes and vehicle files (Save Garage feature module, the Garage's Share and Import a shared car;
EXPERIMENTAL, two cars tested on one PS5: see TESTED): one parked car as a text code to paste in a chat, or several as a
.infamous.json file. Modelled on the outfit share codes (outfitshare.py, docs/outfit-share.md); docs/vehicle-share.md has the format
for other tools. Nothing here writes a save: a shared car goes in through the Garage's normal edit (garage.apply,
"shared"), with the add path's checks, fresh identities, and the read-back check of every other Garage edit.

WHAT A SHARED CAR IS (the car dict, the same in a code, a file and the API)
  model   8 hex   the record's model (garagedata.MODELS); the spec is always joaat(<model>_base_spec), so not stored
  preset  8 hex   OriginalPresets (garage.V_PRESET), the configuration preset; 00000000 for none
  name    [8 hex, 8 hex]  the phone app's name, NameOptions1 and NameOptions2 (garage.V_B3, V_A5): a word of
                  vehiclenames.NAMES each, 00000000 for none
  plate   8 characters, the record's plate as it is laid out (A-Z, 0-9, spaces), or the game's placeholder ("BOB  RU"
                  then a space or a NUL as the 8th character: the record holds no plate, the game picks one)
  words   [8 hex]  the record's part words (tag 1) in their order: paint, rims, body kit, roof, neon, upgrades...
  rows    [[item, slot, equipped, quantity]]  the rows directly under the vehicle row, in their order: mod items,
                  upgrades, wear, the trunk, a registration
  Not shared, ever: the GUIDs, SerialNumber, SaveKey, VehicleBitSets, owner, property, spot, impound, repair cost and
  radio of the row, and the record's number and footer: the save the car goes into gives it its own, as an add does.
  Left out when a car is shared (export): tracker words and tracker rows (TRACKERS in garage.py), the non-spawnable
  marker, what is in the trunk (bags and their contents under the trunk row: cargo, not the car), and the plate_text
  words when the record holds its own plate (garage.py PLATE WORD; the plate is in the code).

THE CODE: SGV1-<base64url>
  base64url (RFC 4648 section 5, no padding) of a big-endian bit string, zero-padded to a byte, then the CRC-32 (zlib)
  of b'SGV1' + those bytes, 4 bytes. docs/vehicle-share.md has the bit layout. Known part words, items and slot suffixes
  are indices into the frozen tables of vehicleshare_data.py; unknown ones are written whole (raw 32 bits), so every car
  has a code, known parts only make it shorter. The words can be written as the changes from a build Save Garage has
  (a stock build, a donor record, a standout or look: BASES), with a 16-bit fingerprint of that build, when that is
  shorter. A code made from a build a later Save Garage no longer has the same way is refused (share_base_changed),
  never read wrongly.

THE FILE: <name>.infamous.json
  {"format": "infamous-vehicles", "version": 1, "vehicles": [<car>, ...]}, 1 to 40 cars, each the car dict above
  plus optional display fields "label" (the model as the sender saw it) and "note" (plain text, at most 100 chars).

UNTRUSTED INPUT (codes and files come from other people)
  Read strictly: a size limit first, only the fields above, hashes as exactly 8 hex digits, at most 1,024 words and 256
  rows, no 0 or ffffffff word, each word once, each row slot once and no garage or property slot, quantities 1 to
  65,535, a name only from the game's 119 words, a plate only in the game's characters.
  catalogue_check() then holds the car against Save Garage's catalogue (a row under the car must be a car's own row:
  ROWS UNDER A CAR at _rows_check) and preview() and the Garage edit against the save it would go into.

REFUSED (FeatureError, .detail says more where it helps)
  share_empty, share_too_long, share_not_code, share_outfit_code (an outfit code: Outfit editor's Import), share_version,
  share_checksum (a character wrong or missing), share_bad_code (the checksum adds up but what is in it isn't a car),
  share_bad_file, share_too_big, share_base_changed (made from a build this Save Garage has differently),
  share_unknown_model, model_held_back, share_edition_car (an edition car: the Garage's Edition cars add those),
  share_edition_missing (a car of an edition this save doesn't have), share_tracker (a tracker word or row),
  share_wrong_part (a body part Save Garage knows only for other models, or another model's part slot),
  share_foreign_row (a row under the car that is no car's: quantity not 1, a catalogue item or slot, another vehicle,
  a trunk or registration row that isn't one; ROWS UNDER A CAR at _rows_check).
  Export: stale_item (no car with that key), share_not_parked (not in a garage spot: out in the world, a personal or
  phone-list car, impounded, an edition car), read_only (a story car in a safehouse's parking, a record that isn't the
  row's model), vehicle_active (the car the game tracks as driven), share_no_record (no record of its own),
  record_shared, share_unsupported (rows or a plate the format doesn't carry).
"""
import base64
import difflib
import json
import re
import struct
import zlib

import featurelib as fl
import garage as g
import garagedata as gd
import garagelooks as gl
import garagemods as gm
import xmlmodelcodes
from outfitshare import new_tag, old_tag
import garagestock as gs
import standoutdata as sd
import vehiclenames as vn
import vehicleshare_data as vd

VERSION = 1
PREFIX = 'SGV%d' % VERSION
FILE_FORMAT, FILE_VERSION, FILE_EXT = 'infamous-vehicles', 1, '.infamous.json'
OLD_FILE_FORMAT = 'save-garage-vehicles'        # files exported up to 1.0.16 still import
MAX_CODE = 8000                       # characters, after taking out spaces and line breaks (the longest real car: ~1,300)
MAX_FILE = 1024 * 1024                # bytes
MAX_CARS = 40                         # a whole garage (garage.MAX_VEHICLES)
# tested on a PS5 (docs/vehicle-share.md, "PS5 test"): two cars shared from one save and imported into another loaded,
# were called with the phone app under their names and plates, and stayed through the game's own save. Still experimental.
TESTED = True
MAX_WORDS = 1024
MAX_ROWS = 256
MAX_QTY = 0xffff
MAX_NAME = 100
M32 = 0xffffffff
J = g.J
HEX8 = re.compile(r'[0-9a-fA-F]{8}')
B64 = re.compile(r'[A-Za-z0-9_-]*')
CTRL = re.compile(r'[\x00-\x1f\x7f<>]')
PLATE_ALPHABET = ' 0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ'
PLACEHOLDERS = ('BOB  RU\x00', 'BOB  RU ')            # the game's "no plate", NUL or space last, as records hold it
CAR_KEYS = {'model', 'preset', 'name', 'plate', 'words', 'rows'}
FILE_CAR_KEYS = CAR_KEYS | {'label', 'note'}
MARKER = 0x41c9fac3                                    # the non-spawnable marker (garage.OMITTED_PARTS)
# slots a car's own row is never at: the property, garage and parking spot slots (as garage._standout_build refuses)
NEVER_SLOTS = frozenset({g.S_PROPERTY, g.S_AMBIENT, g.S_GARAGE, *g.SPOT})
# mod slots whose parts the game shares between models (rims, liveries, aerials, tow hitches): a part of one of these
# from another model's list is no sign of a wrong code (the owner's cars carry such rims and tow hitches)
SHARED_SLOTS = frozenset({'rims', 'livery', 'aerials', 'aerial_mounts', 'towing'}) | frozenset(gm.SHARED)   # 1.55.0: the shop slots

WORD_INDEX = {w: i for i, w in enumerate(vd.WORDS)}
ITEM_INDEX = {w: i for i, w in enumerate(vd.ITEMS)}
SUFFIX_INDEX = {s: i for i, s in enumerate(vd.SUFFIXES)}
# word code: a prefix, then the index in vd.WORDS (tiers of 256, 4,096 and 32,768 words), or 111 and the raw word
WORD_TIERS = ((0b0, 1, 8, 0), (0b10, 2, 12, 256), (0b110, 3, 15, 256 + 4096))
ITEM_BITS = 13                                         # 0 and 13 bits for an item of vd.ITEMS (6,844 < 8,192), 1 + raw
SUFFIX_BITS = 7                                        # 0 and 7 bits for a suffix of vd.SUFFIXES (72 < 128)
BASE_NONE, BASE_STOCK, BASE_DONOR, BASE_BUILD = 0, 1, 2, 3
assert len(vd.ITEMS) <= 1 << ITEM_BITS and len(vd.SUFFIXES) <= 1 << SUFFIX_BITS
assert len(vd.WORDS) <= 256 + 4096 + (1 << 15) and len(vn.NAMES) < 128


def _err(code, detail=None):
    e = fl.FeatureError(code)
    if detail:
        e.detail = detail
    return e


def _h(v):
    return '%08x' % (v & M32)


# ---------------------------------------------------------------- bits
class _Writer:
    def __init__(self):
        self.v, self.n = 0, 0

    def put(self, x, k):
        self.v = (self.v << k) | (x & ((1 << k) - 1))
        self.n += k

    def gamma(self, n):
        """Elias gamma code of n + 1 (n >= 0): as many 0 bits as it has bits less one, then its bits."""
        x = n + 1
        L = x.bit_length()
        self.put(0, L - 1)
        self.put(x, L)

    def data(self):
        pad = -self.n % 8
        return (self.v << pad).to_bytes((self.n + pad) // 8, 'big')


class _Reader:
    def __init__(self, data):
        self.v, self.n, self.at = int.from_bytes(data, 'big'), 8 * len(data), 0

    def get(self, k):
        if self.at + k > self.n:
            raise ValueError('bytes missing')
        x = (self.v >> (self.n - self.at - k)) & ((1 << k) - 1)
        self.at += k
        return x

    def gamma(self):
        z = 0
        while self.get(1) == 0:
            z += 1
            if z > 24:
                raise ValueError('number too large')
        return ((1 << z) | self.get(z)) - 1

    def end(self):
        rest = self.n - self.at
        if rest >= 8 or self.get(rest) != 0:
            raise ValueError('bytes left over')


def _put_word(w, x):
    i = WORD_INDEX.get(x)
    if i is not None:
        for prefix, plen, bits, base in WORD_TIERS:
            if i - base < 1 << bits:
                w.put(prefix, plen)
                w.put(i - base, bits)
                return
    w.put(0b111, 3)
    w.put(x, 32)


def _get_word(r):
    for prefix, plen, bits, base in WORD_TIERS:
        if r.get(1) == 0:
            i = base + r.get(bits)
            if i >= len(vd.WORDS):
                raise ValueError('word index')
            return vd.WORDS[i]
    return r.get(32)


def _word_bits(x):
    i = WORD_INDEX.get(x)
    if i is not None:
        for _, plen, bits, base in WORD_TIERS:
            if i - base < 1 << bits:
                return plen + bits
    return 35


def _gamma_bits(n):
    return 2 * (n + 1).bit_length() - 1


# ---------------------------------------------------------------- the builds a code's words can be written against
def bases(mh):
    """[(kind, key, words)] of the builds Save Garage has for a model, in a fixed order: its garagestock build, its
    garagedata donor, its standout recipes and game configuration looks (key: the preset or look id)."""
    out = []
    d = gs.STOCK.get(mh)
    if d is not None:
        out.append((BASE_STOCK, 0, gm.words(d['parts_hex'])))
    d = gd.DONORS.get(mh)
    if d is not None:
        ws = g.record_words(bytes.fromhex(d['hex']))
        if ws:
            out.append((BASE_DONOR, 0, tuple(ws)))
    for table in (sd.RECIPES, gl.LOOKS):
        for (m, key), r in sorted(table.items()):
            if m == mh:
                out.append((BASE_BUILD, key, tuple(r['parts'])))
    return out


def _base(mh, kind, key):
    for k, kk, ws in bases(mh):
        if k == kind and (kind != BASE_BUILD or kk == key):
            return ws
    return None


def _fingerprint(ws):
    return zlib.crc32(b''.join(struct.pack('<I', w) for w in ws)) & 0xffff


def _diff(base, words):
    """[(copy, delete, [inserted words])] turning base into words, consuming base exactly."""
    out = []
    copy = dele = 0
    ins = []
    for op, a0, a1, b0, b1 in difflib.SequenceMatcher(a=base, b=words, autojunk=False).get_opcodes():
        if op == 'equal':
            if dele or ins:
                out.append((copy, dele, ins))
                copy, dele, ins = 0, 0, []
            copy += a1 - a0
        else:
            dele += a1 - a0
            ins = ins + list(words[b0:b1])
    out.append((copy, dele, ins))
    return out


def _diff_bits(ops):
    return sum(_gamma_bits(c) + _gamma_bits(d) + _gamma_bits(len(i)) + sum(_word_bits(x) for x in i) for c, d, i in ops)


# ---------------------------------------------------------------- the car dict
def _hex8(v, what, code):
    if not isinstance(v, str) or not HEX8.fullmatch(v):
        raise _err(code, what)
    return int(v, 16)


def _plate_ok(p):
    return isinstance(p, str) and len(p) == 8 and (p in PLACEHOLDERS or all(c in PLATE_ALPHABET for c in p))


def check_car(car, code='share_bad_code'):
    """The car dict read strictly (the rules under UNTRUSTED INPUT) -> the same dict, normalised (lower-case hex)."""
    if not isinstance(car, dict) or set(car) - CAR_KEYS or not CAR_KEYS <= set(car):
        raise _err(code, 'fields')
    model = _hex8(car['model'], 'model', code)
    preset = _hex8(car['preset'], 'preset', code)
    name = car['name']
    if not isinstance(name, list) or len(name) != 2:
        raise _err(code, 'name')
    n = [_hex8(x, 'name', code) for x in name]
    if any(x and x not in vn.BY_HASH for x in n):
        raise _err(code, 'name')
    if not _plate_ok(car['plate']):
        raise _err(code, 'plate')
    words, rows = car['words'], car['rows']
    if not isinstance(words, list) or not 1 <= len(words) <= MAX_WORDS:
        raise _err(code, 'words')
    ws = [_hex8(x, 'words', code) for x in words]
    if any(w in (0, M32) for w in ws) or len(set(ws)) != len(ws):
        raise _err(code, 'words')
    if not model:
        raise _err(code, 'model')
    if not isinstance(rows, list) or len(rows) > MAX_ROWS:
        raise _err(code, 'rows')
    rs = []
    for r in rows:
        if not isinstance(r, list) or len(r) != 4 or not isinstance(r[2], bool) or type(r[3]) is not int:
            raise _err(code, 'rows')
        item, slot = _hex8(r[0], 'rows', code), _hex8(r[1], 'rows', code)
        if not item or not slot or slot in NEVER_SLOTS or not 1 <= r[3] <= MAX_QTY:
            raise _err(code, 'rows')
        rs.append([_h(item), _h(slot), r[2], r[3]])
    if len({r[1] for r in rs}) != len(rs):
        raise _err(code, 'rows')
    return {'model': _h(model), 'preset': _h(preset), 'name': [_h(x) for x in n], 'plate': car['plate'],
            'words': [_h(w) for w in ws], 'rows': rs}


# ---------------------------------------------------------------- the code
def encode(car, use_base=True):
    """A car dict -> its code. use_base False writes the words without a build to start from (for measuring)."""
    car = check_car(car)
    mh = int(car['model'], 16)
    m = g.MODELS.get(mh)
    if m is None:
        raise _err('share_unknown_model')
    w = _Writer()
    w.put(mh, 32)
    preset = int(car['preset'], 16)
    w.put(1 if preset else 0, 1)
    if preset:
        w.put(preset, 32)
    n1, n2 = (int(x, 16) for x in car['name'])
    w.put(1 if (n1 or n2) else 0, 1)
    if n1 or n2:
        w.put(vn.INDEX[n1] if n1 else 0, 7)
        w.put(vn.INDEX[n2] if n2 else 0, 7)
    plate = car['plate']
    if plate in PLACEHOLDERS:
        w.put(PLACEHOLDERS.index(plate), 2)
    else:
        w.put(2, 2)
        for c in plate:
            w.put(PLATE_ALPHABET.index(c), 6)
    words = [int(x, 16) for x in car['words']]
    best = (_gamma_bits(len(words) - 1) + sum(_word_bits(x) for x in words), None)
    if use_base:
        for kind, key, base in bases(mh):
            ops = _diff(base, words)
            bits = 2 + (32 if kind == BASE_BUILD else 0) + 16 + _diff_bits(ops)
            if bits < best[0]:
                best = (bits, (kind, key, base, ops))
    if best[1] is None:
        w.put(BASE_NONE, 2)
        w.gamma(len(words) - 1)
        for x in words:
            _put_word(w, x)
    else:
        kind, key, base, ops = best[1]
        w.put(kind, 2)
        if kind == BASE_BUILD:
            w.put(key, 32)
        w.put(_fingerprint(base), 16)
        for c, d, ins in ops:
            w.gamma(c)
            w.gamma(d)
            w.gamma(len(ins))
            for x in ins:
                _put_word(w, x)
    sfx = {J('slotid_vmod_%s_base_%s' % (m['name'], s)) & M32: i for s, i in SUFFIX_INDEX.items()} if m['name'] else {}
    w.gamma(len(car['rows']))
    for item, slot, eq, qty in car['rows']:
        item, slot = int(item, 16), int(slot, 16)
        if item in ITEM_INDEX:
            w.put(0, 1)
            w.put(ITEM_INDEX[item], ITEM_BITS)
        else:
            w.put(1, 1)
            w.put(item, 32)
        if slot in sfx:
            w.put(0, 1)
            w.put(sfx[slot], SUFFIX_BITS)
        elif slot == g.S_TRUNK:
            w.put(0b10, 2)
        elif slot == g.S_REGISTRATION:
            w.put(0b110, 3)
        else:
            w.put(0b111, 3)
            w.put(slot, 32)
        w.put(1 if eq else 0, 1)
        w.put(1 if qty != 1 else 0, 1)
        if qty != 1:
            w.gamma(qty - 2)
    body = w.data()
    crc = zlib.crc32(PREFIX.encode('ascii') + body) & M32
    return '%s-%s' % (new_tag(PREFIX), base64.urlsafe_b64encode(body + struct.pack('>I', crc)).decode('ascii').rstrip('='))


def plain_length(car):
    """The length a code would have as plain bytes (every hash whole, no tables, no bits): the "before" of
    docs/vehicle-share.md's measurements."""
    n = 4 + 4 + 2 + 8 + 2 + 4 * len(car['words']) + 2 + 9 * len(car['rows']) + 4
    return len(new_tag(PREFIX)) + 1 + (4 * n + 2) // 3


def clean(text):
    """A pasted code without the chat's wrapping: spaces and line breaks out, backticks or quotes around it."""
    if not isinstance(text, str):
        raise _err('share_empty')
    if len(text) > MAX_CODE * 4:
        raise _err('share_too_long')
    t = re.sub(r'\s+', '', text).strip('`\'"<>')
    if not t:
        raise _err('share_empty')
    if len(t) > MAX_CODE:
        raise _err('share_too_long')
    return t


def decode(text):
    """A code -> the car dict. Raises the codes under REFUSED."""
    t = old_tag(clean(text))
    if re.fullmatch(r'(?i)SG\d{1,3}-[LJ]-.*', t):
        raise _err('share_outfit_code')
    m = re.fullmatch(r'(?i)SGV(\d{1,3})-(.*)', t)
    if not m:
        raise _err('share_not_code')
    if int(m.group(1)) != VERSION:
        raise _err('share_version', m.group(1))
    data = m.group(2)
    if not B64.fullmatch(data) or len(data) % 4 == 1:
        raise _err('share_checksum')
    raw = base64.urlsafe_b64decode(data + '=' * (-len(data) % 4))
    if base64.urlsafe_b64encode(raw).decode('ascii').rstrip('=') != data or len(raw) < 5:
        raise _err('share_checksum')
    body, (crc,) = raw[:-4], struct.unpack('>I', raw[-4:])
    if zlib.crc32(PREFIX.encode('ascii') + body) & M32 != crc:
        raise _err('share_checksum')
    try:
        r = _Reader(body)
        mh = r.get(32)
        preset = r.get(32) if r.get(1) else 0
        n1 = n2 = 0
        if r.get(1):
            i1, i2 = r.get(7), r.get(7)
            if i1 > len(vn.NAMES) or i2 > len(vn.NAMES) or not (i1 or i2):
                raise ValueError('name')
            n1 = vn.NAMES[i1 - 1][1] if i1 else 0
            n2 = vn.NAMES[i2 - 1][1] if i2 else 0
        pk = r.get(2)
        if pk == 3:
            raise ValueError('plate')
        plate = PLACEHOLDERS[pk] if pk < 2 else ''.join(PLATE_ALPHABET[_index(r.get(6), len(PLATE_ALPHABET))] for _ in range(8))
        kind = r.get(2)
        if kind == BASE_NONE:
            n = r.gamma() + 1
            if n > MAX_WORDS:
                raise ValueError('words')
            words = [_get_word(r) for _ in range(n)]
        else:
            key = r.get(32) if kind == BASE_BUILD else 0
            fp = r.get(16)
            m = g.MODELS.get(mh)
            if m is None:
                raise _err('share_unknown_model')
            base = _base(mh, kind, key)
            if base is None or _fingerprint(base) != fp:
                raise _err('share_base_changed')
            words, at = [], 0
            while True:
                c, d, k = r.gamma(), r.gamma(), r.gamma()
                if at + c + d > len(base) or len(words) + c + k > MAX_WORDS:
                    raise ValueError('words')
                words += base[at:at + c]
                at += c + d
                words += [_get_word(r) for _ in range(k)]
                if at == len(base):
                    break
        m = g.MODELS.get(mh)
        if m is None:
            raise _err('share_unknown_model')
        sfx = vd.SUFFIXES
        nrows = r.gamma()
        if nrows > MAX_ROWS:
            raise ValueError('rows')
        rows = []
        for _ in range(nrows):
            item = vd.ITEMS[_index(r.get(ITEM_BITS), len(vd.ITEMS))] if r.get(1) == 0 else r.get(32)
            if r.get(1) == 0:
                if not m['name']:
                    raise ValueError('slot')
                slot = J('slotid_vmod_%s_base_%s' % (m['name'], sfx[_index(r.get(SUFFIX_BITS), len(sfx))])) & M32
            elif r.get(1) == 0:
                slot = g.S_TRUNK
            elif r.get(1) == 0:
                slot = g.S_REGISTRATION
            else:
                slot = r.get(32)
            eq = bool(r.get(1))
            qty = r.gamma() + 2 if r.get(1) else 1
            rows.append([_h(item), _h(slot), eq, qty])
        r.end()
    except ValueError as e:
        raise _err('share_bad_code', str(e)) from e
    car = {'model': _h(mh), 'preset': _h(preset), 'name': [_h(n1), _h(n2)], 'plate': plate,
           'words': [_h(w) for w in words], 'rows': rows}
    return check_car(car)


def _index(i, n):
    if i >= n:
        raise ValueError('index')
    return i


# ---------------------------------------------------------------- the file
def build_file(cars):
    """[car dict, with optional 'label' and 'note'] -> the file's text."""
    out = []
    for c in cars:
        x = check_car({k: c[k] for k in CAR_KEYS if k in c}, 'share_bad_file')
        for k in ('label', 'note'):
            if c.get(k):
                x[k] = c[k]
        out.append(x)
    text = json.dumps({'format': FILE_FORMAT, 'version': FILE_VERSION, 'vehicles': out}, indent=1, ensure_ascii=False)
    parse_file(text)                                    # never a file this module wouldn't read back
    return text


# 64-bit Leonida community XML model codes -> the car (32-bit model), from xmlmodelcodes.py. The ones a player corrects in
# the app are kept too, and come first (app.py, xml-models.json)
KNOWN64 = xmlmodelcodes.CODES


def code64(raw_model):
    """The XML model attribute as 16 lower-case hex digits, or '' when it isn't a 64-bit code."""
    s = str(raw_model or '').strip().lower()
    return s[2:] if re.fullmatch(r'0x[0-9a-f]{16}', s) else ''


def _resolve_xml_model(raw_model, words, model_override=None):
    """Resolve an XML <Vehicle model="..."> attribute or explicit model_override to an 8-hex model hash in g.MODELS, or None."""
    if model_override:
        s = str(model_override).strip().lower()
        if s.startswith('0x'):
            s = s[2:]
        if HEX8.fullmatch(s) and int(s, 16) in g.MODELS:
            return s
        raise _err('share_unknown_model', str(model_override))
    s = (raw_model or '').strip()
    if s:
        sl = s.lower()
        if sl.startswith('0x'):
            hx = sl[2:]
            if HEX8.fullmatch(hx) and int(hx, 16) in g.MODELS:
                return hx
            if len(hx) == 16 and re.fullmatch(r'[0-9a-f]{16}', hx):
                # Known 64-bit Leonida community XML model hashes mapped to their retail 32-bit chassis
                if hx in KNOWN64 and int(KNOWN64[hx], 16) in g.MODELS:
                    return KNOWN64[hx]
                for part in (hx[8:], hx[:8]):
                    if int(part, 16) in g.MODELS:
                        return part
        else:
            for mh, info in g.MODELS.items():
                if (info.get('name') or '').lower() == sl or (info.get('label') or '').lower() == sl:
                    return _h(mh)
    # Infer from body-specific part hashes: accept either a single owner or a clear majority (e.g. 6 vs 1)
    owners = _body_owners()
    counts = {}
    for w in words:
        if w in owners:
            for mh in owners[w]:
                counts[mh] = counts.get(mh, 0) + 1
    if len(counts) == 1:
        return _h(next(iter(counts)))
    if len(counts) > 1:
        ranked = sorted(counts.items(), key=lambda kv: -kv[1])
        top_mh, top_n = ranked[0]
        sec_n = ranked[1][1]
        if top_n >= 3 and top_n >= 2 * sec_n:
            return _h(top_mh)
    return None


_STOCK_WORD_SETS = None


def _stock_word_sets():
    global _STOCK_WORD_SETS
    if _STOCK_WORD_SETS is None:
        out = {}
        for mh, d in gs.STOCK.items():
            ws = set(gm.words(d['parts_hex']))
            if ws:
                out[mh] = ws
        for mh, d in gd.DONORS.items():
            ws = set(g.record_words(bytes.fromhex(d['hex'])))
            if ws:
                out.setdefault(mh, set()).update(ws)
        _STOCK_WORD_SETS = out
    return _STOCK_WORD_SETS


def resolve_xml_model_info(raw_model, words, learned=None):
    """Best-effort automatic vehicle model detection from XML model attribute + Part hashes."""
    wset = set()
    wlist = []
    for x in (words or ()):
        if isinstance(x, int):
            w = x & M32
        else:
            s = str(x or '').strip().lower()
            if s.startswith('0x'):
                s = s[2:]
            if not HEX8.fullmatch(s):
                continue
            w = int(s, 16) & M32
        if w and w not in wset:
            wset.add(w)
            wlist.append(w)

    code = code64(raw_model)
    mine = (learned or {}).get(code) if code else None
    if mine and HEX8.fullmatch(str(mine)) and int(mine, 16) in g.MODELS:
        mh_hex, method = mine, 'code'
    else:
        mh_hex = _resolve_xml_model(raw_model, wlist)
        # 'guess' when the model attribute didn't name it and the parts did
        method = 'code' if code in KNOWN64 else 'exact' if _resolve_xml_model(raw_model, []) else 'guess'
    if mh_hex:
        mh = int(mh_hex, 16)
        info = g.MODELS.get(mh) or {}
        return {'model': mh_hex, 'label': info.get('label') or info.get('name') or mh_hex, 'class': info.get('class') or '', 'method': method}

    # Fallback: match Part hashes against every vehicle's stock/donor record
    if wset:
        best_mh, best_hits, sec_hits = None, 0, 0
        for mh, mws in _stock_word_sets().items():
            if mh not in g.MODELS:
                continue
            hits = len(wset & mws)
            if hits > best_hits:
                sec_hits = best_hits
                best_hits = hits
                best_mh = mh
            elif hits > sec_hits:
                sec_hits = hits
        if best_mh is not None and best_hits >= 4 and (best_hits >= sec_hits + 2 or best_hits >= 15):
            info = g.MODELS.get(best_mh) or {}
            return {'model': _h(best_mh), 'label': info.get('label') or info.get('name') or _h(best_mh), 'class': info.get('class') or '', 'matched': best_hits, 'total': len(wset), 'method': 'guess'}
    return None


def _parse_xml_hex32(val, what='hash'):
    hv = (val or '').strip()
    if not hv:
        return None
    try:
        w = int(hv, 16)
    except ValueError as e:
        raise _err('share_bad_file', 'bad %s: %s' % (what, hv[:24])) from e
    return w & M32


def _parse_xml_vehicle(node, model_override=None):
    """Parse one <Vehicle> XML element -> car dict, or raise share_xml_needs_model."""
    import garageplates as gpl
    raw_model = (node.attrib.get('model') or '').strip()
    vname = CTRL.sub('', (node.attrib.get('name') or '').strip())[:60]
    author = CTRL.sub('', (node.attrib.get('author') or '').strip())[:32]
    raw_preset = (node.attrib.get('preset') or '').strip()
    raw_plate = (node.attrib.get('plate') or '').strip()

    seen, words, rows = set(), [], []
    never = g.PARTSWAP_NEVER | {0, M32, MARKER}

    def collect(elem):
        nonlocal raw_preset, raw_plate
        for child in elem:
            ct = child.tag.split('}')[-1].lower()
            if ct == 'parts':
                collect(child)
            elif ct == 'rows':
                collect(child)
            elif ct == 'part':
                w = _parse_xml_hex32(child.attrib.get('hash') or child.text, 'part hash')
                if w is None or w in never or w in seen:
                    continue
                seen.add(w)
                words.append(w)
                if len(words) > MAX_WORDS:
                    raise _err('share_too_big', 'parts')
            elif ct in ('plate', 'licenseplate') and not raw_plate:
                raw_plate = (child.attrib.get('text') or child.text or '').strip()
            elif ct == 'preset' and not raw_preset:
                raw_preset = (child.attrib.get('hash') or child.text or '').strip()
            elif ct in ('row', 'mod'):
                it = _parse_xml_hex32(child.attrib.get('item'), 'row item')
                sl = _parse_xml_hex32(child.attrib.get('slot'), 'row slot')
                if it is None or sl is None:
                    continue
                eq_s = (child.attrib.get('equipped') or '1').strip().lower()
                eq = eq_s not in ('0', 'false', 'no')
                try:
                    qty = max(1, min(MAX_QTY, int(child.attrib.get('qty') or child.attrib.get('quantity') or '1')))
                except ValueError:
                    qty = 1
                rows.append([_h(it), _h(sl), eq, qty])
                if len(rows) > MAX_ROWS:
                    raise _err('share_too_big', 'rows')

    collect(node)
    if not words:
        raise _err('share_bad_file', 'no <Part> hashes')

    mh_hex = _resolve_xml_model(raw_model, words, model_override=model_override)
    if not mh_hex:
        e = _err('share_xml_needs_model', raw_model or 'missing')
        e.xml_info = {'name': vname, 'author': author, 'rawModel': raw_model, 'partCount': len(words)}
        raise e

    # Validate optional preset
    preset_hex = '00000000'
    if raw_preset:
        pw = _parse_xml_hex32(raw_preset, 'preset')
        if pw:
            preset_hex = _h(pw)

    # Validate optional plate (and drop plate_text words if a custom plate is provided so PS5 shows it)
    plate_str = PLACEHOLDERS[1]
    if raw_plate:
        try:
            pb = g.plate_bytes(raw_plate)
            plate_str = pb.decode('ascii')
            words = [w for w in words if w not in gpl.PLATE_TEXT_WORDS]
        except fl.FeatureError:
            plate_str = PLACEHOLDERS[1]

    note_bits = []
    if vname:
        note_bits.append(vname)
    if author:
        note_bits.append('by ' + author)
    note = ('XML: ' + ' '.join(note_bits))[:MAX_NAME] if note_bits else 'Imported from XML'

    car = check_car({
        'model': mh_hex,
        'preset': preset_hex,
        'name': ['00000000', '00000000'],
        'plate': plate_str,
        'words': [_h(w) for w in words],
        'rows': rows,
    }, 'share_bad_file')
    if vname:
        car['label'] = vname[:MAX_NAME]
    car['note'] = note
    return car


def parse_xml(text, model_override=None):
    """Parse a community <Vehicle ...> or <Vehicles><Vehicle .../></Vehicles> XML file -> [car dict]."""
    import xml.etree.ElementTree as ET
    if '<!DOCTYPE' in text.upper() or '<!ENTITY' in text.upper():
        raise _err('share_bad_file', 'xml_entity')
    try:
        root = ET.fromstring(text)
    except ET.ParseError as e:
        raise _err('share_bad_file', 'bad XML: %s' % e) from e
    tag = root.tag.split('}')[-1].lower()
    if tag == 'vehicle':
        return [_parse_xml_vehicle(root, model_override=model_override)]
    if tag in ('vehicles', 'garage'):
        nodes = [c for c in root if c.tag.split('}')[-1].lower() == 'vehicle']
        if not nodes:
            raise _err('share_bad_file', 'no <Vehicle> elements')
        if len(nodes) > MAX_CARS:
            raise _err('share_too_big')
        return [_parse_xml_vehicle(n, model_override=model_override if len(nodes) == 1 else None) for n in nodes]
    raise _err('share_bad_file', 'xml root must be <Vehicle> or <Vehicles>')


def parse_file(text, model_override=None):
    """A file's text (str or bytes) -> [car dict] (with 'label' and 'note' when it has them). Supports .infamous.json and .xml."""
    if isinstance(text, (bytes, bytearray)):
        if len(text) > MAX_FILE:
            raise _err('share_too_big')
        try:
            text = bytes(text).decode('utf-8-sig')
        except UnicodeDecodeError as e:
            raise _err('share_bad_file', 'not UTF-8') from e
    if not isinstance(text, str):
        raise _err('share_bad_file')
    if len(text.encode('utf-8')) > MAX_FILE:
        raise _err('share_too_big')
    text = text.lstrip('\ufeff')
    if text.lstrip().startswith('<'):
        return parse_xml(text, model_override=model_override)
    try:
        obj = json.loads(text, parse_constant=lambda c: (_ for _ in ()).throw(ValueError(c)))
    except (ValueError, RecursionError) as e:
        raise _err('share_bad_file', 'not JSON') from e
    if not isinstance(obj, dict) or obj.get('format') not in (FILE_FORMAT, OLD_FILE_FORMAT):
        raise _err('share_bad_file', 'format')
    if obj.get('version') != FILE_VERSION:
        raise _err('share_version', str(obj.get('version')))
    if set(obj) - {'format', 'version', 'vehicles'}:
        raise _err('share_bad_file', 'fields')
    cars = obj.get('vehicles')
    if not isinstance(cars, list) or not cars:
        raise _err('share_bad_file', 'vehicles')
    if len(cars) > MAX_CARS:
        raise _err('share_too_big')
    out = []
    for i, c in enumerate(cars):
        where = 'vehicle %d' % (i + 1)
        if not isinstance(c, dict) or set(c) - FILE_CAR_KEYS:
            raise _err('share_bad_file', where + ': fields')
        try:
            x = check_car({k: c[k] for k in CAR_KEYS if k in c}, 'share_bad_file')
        except fl.FeatureError as e:
            raise _err('share_bad_file', '%s: %s' % (where, getattr(e, 'detail', '') or 'fields')) from e
        for k in ('label', 'note'):
            v = c.get(k)
            if v is None:
                continue
            if not isinstance(v, str) or len(v) > MAX_NAME or CTRL.search(v):
                raise _err('share_bad_file', '%s: %s' % (where, k))
            x[k] = v
        out.append(x)
    return out


def read(body):
    """{'code': text} or {'file': text, 'model'?: 8-hex} -> [car dict]."""
    if not isinstance(body, dict):
        raise _err('share_empty')
    if isinstance(body.get('code'), str):
        return [decode(body['code'])]
    if isinstance(body.get('file'), str):
        return parse_file(body['file'], model_override=body.get('model'))
    raise _err('share_empty')


# ---------------------------------------------------------------- export: a parked car of a save
def export(b, key, parking=False):
    """The parked car with SaveKey `key` (8 hex or an int) of save `b` as a shared car: {'car', 'code', 'label',
    'plate', 'appName', 'length', 'plainLength', 'base', 'dropped'}. Refuses (FeatureError) as under REFUSED.
    parking: read a car in a safehouse's parking too (the tests read back a car imported there)."""
    k = g._hexid(key, 'bad_request')
    if not k:
        raise _err('bad_request')
    s = fl.Save(b)
    v = g._view(s.text(g.SEC_INV))
    try:
        recs = fl.payload(s.text(g.SEC_VEH), g.SEC_VEH)[g.K_RECORDS]
        if not isinstance(recs, list):
            raise ValueError
    except (KeyError, ValueError, TypeError, g.money.SaveError):
        raise _err('garage_layout')
    rows = [r for r in v['vehicles'] if (r['cols'][g.V_KEY] & M32) == k]
    if not rows:
        raise _err('stale_item')
    if len(rows) > 1:
        raise _err('record_shared')
    row = rows[0]
    main_garage = {(x['pid'], x['ambient']) for x in g._garages(v)}
    where, spot = g._locate_vehicle(v, row, main_garage)
    if where != 'garage' or spot is None:
        raise _err('share_not_parked', where)
    if spot[1] and not parking:
        raise _err('read_only', 'parking')            # a story car in a safehouse's parking (as garage._plates)
    try:
        tracked = g._tracked_serials(json.loads(s.text(g.SEC_TRACK)))
    except g.money.SaveError:
        tracked = set()
    except (ValueError, TypeError):
        raise _err('read_only')
    if (row['cols'][g.V_SERIAL] & M32) in tracked:
        raise _err('vehicle_active')
    hits = [rec for rec in recs if isinstance(rec, dict) and isinstance(rec.get(g.K_REC_ID), int) and rec[g.K_REC_ID] & M32 == k]
    if len(hits) > 1:
        raise _err('record_shared')
    raw = g._record_raw(hits[0]) if hits else None
    if raw is None:
        raise _err('share_no_record')
    mh = g._record_model(raw)
    m = g.MODELS.get(mh)
    if m is None or m['item'] != row['item']:
        raise _err('read_only', 'model')
    if mh in g.HELD_BACK:
        raise _err('model_held_back')
    if mh in g.EDITIONS:
        raise _err('share_edition_car')
    words, plate = g.record_words(raw), g.record_plate(raw)
    if words is None or plate is None:
        raise _err('share_unsupported', 'record')
    p8 = plate[2].decode('latin-1')
    if p8 not in PLACEHOLDERS:
        p8 = p8.rstrip('\x00').ljust(8)
        if not _plate_ok(p8):
            raise _err('share_unsupported', 'plate')
    held = p8 not in PLACEHOLDERS                       # the record holds the car's plate: the plate_text word goes
    dropped = {'trackerWords': 0, 'marker': 0, 'plateWords': 0, 'trackerRows': 0, 'cargoRows': 0}
    keep = []
    for w in words:
        if w in g.TRACKER_WORDS:
            dropped['trackerWords'] += 1
        elif w == MARKER:
            dropped['marker'] += 1
        elif held and w in g.gpl.PLATE_TEXT_WORDS:
            dropped['plateWords'] += 1
        else:
            keep.append(w)
    tslot = J('slotid_vmod_%s_base_tracker' % m['name']) & M32 if m['name'] else None
    out_rows = []
    for c in sorted(v['kids'].get(row['guid'], ()), key=lambda x: x['guid']):
        if c['list'] != 1:
            raise _err('read_only' if c['list'] == 2 else 'share_unsupported', 'rows')
        below = g._subtree(v, c['guid'])[1:]
        if c['item'] in g.TRACKER_ITEMS or c['slot'] == tslot:
            dropped['trackerRows'] += 1
            if below:
                raise _err('share_unsupported', 'rows')
            continue
        if below:
            if c['slot'] != g.S_TRUNK:
                raise _err('share_unsupported', 'rows')
            dropped['cargoRows'] += len(below)          # bags and what is in them: the trunk's cargo, not the car
        out_rows.append([_h(c['item']), _h(c['slot']), bool(c['eq']), int(c['qty'])])
    cols = row['cols']
    car = {'model': _h(mh), 'preset': _h(cols[g.V_PRESET]), 'name': [_h(cols[g.V_B3]), _h(cols[g.V_A5])],
           'plate': p8, 'words': [_h(w) for w in keep], 'rows': out_rows}
    if any(x != '00000000' and int(x, 16) not in vn.BY_HASH for x in car['name']):
        car['name'] = ['00000000', '00000000']          # a name value the game's lists don't have: not shared
    car = check_car(car, 'share_unsupported')
    code = encode(car)
    plain = encode(car, use_base=False)
    return {'car': car, 'code': code, 'key': _h(k), 'model': _h(mh), 'label': g.model_label(mh),
            'plate': g.plate_text(plate[2]), 'appName': vn.text(cols[g.V_B3], cols[g.V_A5]), 'length': len(code),
            'tablesLength': len(plain), 'plainLength': plain_length(car), 'base': _code_base(code), 'dropped': dropped,
            'spot': g._spot_id(*spot), 'summary': summary(car)}


def export_with_edit(b, key, edit=None):
    """Export parked car `key`, optionally applying unsaved Mod Shop / Plate / Upgrade / Siren edits in memory first."""
    if isinstance(edit, dict) and edit:
        k = _h(g._hexid(key, 'bad_request'))
        sub = {'experimental': True}
        for field in ('mods', 'partSwaps', 'sirens', 'plates', 'upgrades', 'specs'):
            rows = edit.get(field)
            if isinstance(rows, list):
                hit = [x for x in rows if isinstance(x, dict) and str(x.get('key', '')).lower().lstrip('0x').zfill(8) == k]
                if hit:
                    sub[field] = hit
        if len(sub) > 1:
            b, _ = g.apply(b, sub)
    return export(b, key)


def export_build(b, spec):
    """Export a staged Mod Shop / Add-a-car / Police & Emergency build to a shareable SGV1 code in memory (no disk writes).

    Uses garage.apply on an in-memory copy of save `b` so the resulting code has the exact game-valid stock/police/mod
    parts and rows. If the save has no free garage spot, temporarily frees one or grants a standard garage on the
    throwaway copy only.
    """
    if not isinstance(spec, dict) or not spec.get('model'):
        raise _err('bad_request', 'model')
    add_spec = {'model': str(spec['model']).lower()}
    for k in ('police', 'policeSpec', 'armed'):
        if spec.get(k):
            add_spec[k] = True
    for k in ('variant', 'standout', 'plate', 'slotModel'):
        if spec.get(k):
            add_spec[k] = str(spec[k])
    if isinstance(spec.get('mods'), dict) and spec['mods']:
        add_spec['mods'] = {str(sk): (None if sv in (None, '') else str(sv)) for sk, sv in spec['mods'].items()}
    if isinstance(spec.get('siren'), dict) and spec['siren']:
        add_spec['siren'] = dict(spec['siren'])
    add_spec['record'] = 'donor'

    # Inspect current save's vehicle keys and free spots
    s0 = fl.Save(b)
    v0 = g._view(s0.text(g.SEC_INV))
    before_keys = {r['cols'][g.V_KEY] & M32 for r in v0['vehicles']}
    info = g.read(b)

    # Pick an indoor free spot, or free/grant one on the throwaway copy if full
    free_spot = None
    for gar in info.get('garages') or []:
        if gar.get('kind') == 'impound' or gar.get('ambient') or gar.get('planned'):
            continue
        for sp in gar.get('spots') or []:
            if not sp.get('vehicle'):
                free_spot = sp.get('id')
                break
        if free_spot:
            break

    work_b = b
    if not free_spot:
        # Try freeing one removable parked vehicle on our in-memory copy
        rem = next((x for x in (info.get('vehicles') or []) if x.get('where') == 'garage' and x.get('spotId') and ':ambient:' not in x['spotId'] and not x.get('active')), None)
        if rem:
            work_b, _ = g.apply(work_b, {'remove': [rem['spotId']], 'experimental': True})
            free_spot = rem['spotId']
        else:
            # Grant a standard garage on the in-memory copy
            prop = next((p['id'] for p in (info.get('properties') or []) if not p.get('owned') and p.get('kind') in ('garage', 'standard', None)), None)
            if prop:
                work_b, _ = g.apply(work_b, {'properties': {'give': [prop]}, 'experimental': True})
                info2 = g.read(work_b)
                for gar in info2.get('garages') or []:
                    if gar.get('kind') != 'impound' and not gar.get('ambient'):
                        for sp in gar.get('spots') or []:
                            if not sp.get('vehicle'):
                                free_spot = sp.get('id')
                                break
                    if free_spot:
                        break

    if free_spot:
        add_spec['spot'] = free_spot

    # Enforce vehicle limit safety on throwaway copy if already at max
    if len(v0['vehicles']) >= (info.get('maxVehicles') or 40) and work_b is b:
        rem = next((x for x in (info.get('vehicles') or []) if x.get('where') == 'garage' and x.get('spotId') and not x.get('active')), None)
        if rem:
            work_b, _ = g.apply(work_b, {'remove': [rem['spotId']], 'experimental': True})
            if not free_spot:
                add_spec['spot'] = rem['spotId']

    # Apply the build on the throwaway copy (drop mods on add if model doesn't support donor+mods, then apply mods separately)
    mods_after = None
    try:
        b2, _ = g.apply(work_b, {'add': [add_spec], 'experimental': True})
    except fl.FeatureError:
        # Fallback: add base vehicle first (auto record), then apply mods/siren in second pass
        mods_after = add_spec.pop('mods', None)
        siren_after = add_spec.pop('siren', None)
        add_spec['record'] = 'auto'
        b2, _ = g.apply(work_b, {'add': [add_spec], 'experimental': True})
        s_mid = fl.Save(b2)
        v_mid = g._view(s_mid.text(g.SEC_INV))
        new_ks = [r['cols'][g.V_KEY] & M32 for r in v_mid['vehicles'] if (r['cols'][g.V_KEY] & M32) not in before_keys]
        if new_ks and (mods_after or siren_after):
            nk_hex = _h(new_ks[-1])
            patch2 = {'experimental': True}
            if mods_after:
                patch2['mods'] = [{'key': nk_hex, 'set': mods_after}]
            if siren_after:
                patch2['sirens'] = [{'key': nk_hex, **siren_after}]
            try:
                b2, _ = g.apply(b2, patch2)
            except fl.FeatureError:
                pass

    s2 = fl.Save(b2)
    v2 = g._view(s2.text(g.SEC_INV))
    new_keys = [r['cols'][g.V_KEY] & M32 for r in v2['vehicles'] if (r['cols'][g.V_KEY] & M32) not in before_keys]
    if not new_keys:
        raise _err('share_unsupported', 'build')
    return export(b2, new_keys[-1], parking=True)


def _code_base(code):
    """'stock', 'donor', 'build' or None: what the words of a code are written against (for the page and the docs)."""
    raw = base64.urlsafe_b64decode(code.split('-', 1)[1] + '=' * (-len(code.split('-', 1)[1]) % 4))
    r = _Reader(raw[:-4])
    r.get(32)
    if r.get(1):
        r.get(32)
    if r.get(1):
        r.get(14)
    if r.get(2) == 2:
        r.get(48)
    return {BASE_NONE: None, BASE_STOCK: 'stock', BASE_DONOR: 'donor', BASE_BUILD: 'build'}[r.get(2)]


# ---------------------------------------------------------------- checks against the catalogue and a save
_BODY_OWNERS = None


def _body_owners():
    """{word: {model}} of the parts of every model's own body slots (garagemods.MODS, not SHARED_SLOTS)."""
    global _BODY_OWNERS
    if _BODY_OWNERS is None:
        own = {}
        for mh, slots in gm.MODS.items():
            for slot, (opts, stock, _) in slots.items():
                if slot in SHARED_SLOTS:
                    continue
                for w in gm.words(opts) + gm.words(stock):
                    own.setdefault(w, set()).add(mh)
        _BODY_OWNERS = own
    return _BODY_OWNERS


def _own_words(mh):
    ws = set()
    for slot in gm.slots(mh).values():
        ws.update(slot['options'])
        ws.update(slot['stock'])
    for _, _, b in bases(mh):
        ws.update(b)
    return ws


def _vmod_owner():
    import invrepair
    return invrepair._vmod_slots()


# rows under a car (ROWS UNDER A CAR): every row under a car of the 85 game-written cars of the owner's and players' saves
# (2,076 rows, 6 Dec 2026) has quantity 1 and is a car part, wear, trunk or registration row; none is an item the
# Wardrobe, gear or guns catalogue knows or another vehicle. A code is written by anyone, so a row that isn't that
# shape (a gun, a garment, a car under a car, 65,535 of anything) is refused before it can reach a save.
TRUNK_ITEMS = frozenset(J('vehicle_trunk_storage_%d' % n) & M32 for n in range(1, 17))   # sizes 2 to 10 seen
_FOREIGN = None


def _foreign():
    """(items, slots) that are never a row under a car: every item and slot of the Wardrobe and gear catalogue
    (garments, guns, gun parts, kits, cosmetics), and every vehicle's own item (a car under a car)."""
    global _FOREIGN
    if _FOREIGN is None:
        import garagepolice as gp
        import itemcatalog as ic
        items = {int(x['id'], 16) for x in ic.ITEMS} | {x['item'] & M32 for x in g.MODELS.values()} | \
            {x & M32 for x in gp.POLICE_ITEMS}
        slots = {int(x['s'], 16) for x in ic.ITEMS if x.get('s')}
        _FOREIGN = (frozenset(items), frozenset(slots))
    return _FOREIGN


def _rows_check(rows):
    """Raises share_foreign_row for a row under the car that isn't a car's own row (ROWS UNDER A CAR)."""
    items, slots = _foreign()
    for it, sl, eq, qty in rows:
        if qty != 1 or it in items or sl in slots \
                or (sl == g.S_TRUNK and (it not in TRUNK_ITEMS or eq)) \
                or (sl == g.S_REGISTRATION and (it != g.REGISTRATION_ITEM or not eq)) \
                or (it in TRUNK_ITEMS and sl != g.S_TRUNK) or (it == g.REGISTRATION_ITEM and sl != g.S_REGISTRATION):
            raise _err('share_foreign_row', '%s at %s' % (_h(it), _h(sl)))


def has_edition(v, edition):
    """True when the save holds a car or the garage of the edition named (an EDITIONS car of it, or its garage)."""
    for mh, e in g.EDITIONS.items():
        if e['edition'] != edition:
            continue
        if e['garage'] in v['owned'] or any(r['item'] == g.MODELS[mh]['item'] for r in v['vehicles']):
            return True
    return False


def catalogue_check(car):
    """What Save Garage's catalogue says about a car dict (no save needed): raises the first refusal, else returns
    {'model', 'label', 'variant', 'notes': [...]}."""
    mh = int(car['model'], 16)
    m = g.MODELS.get(mh)
    if m is None:
        raise _err('share_unknown_model')
    if mh in g.HELD_BACK:
        raise _err('model_held_back', g.HELD_BACK[mh])
    if mh in g.EDITIONS:
        raise _err('share_edition_car')
    words = [int(x, 16) for x in car['words']]
    bad = [w for w in words if w in g.TRACKER_WORDS or w == MARKER]
    tslot = J('slotid_vmod_%s_base_tracker' % m['name']) & M32 if m['name'] else None
    rows = [(int(a, 16), int(b, 16), eq, q) for a, b, eq, q in car['rows']]
    if bad or any(it in g.TRACKER_ITEMS or sl == tslot for it, sl, _, _ in rows):
        raise _err('share_tracker')
    owners, own = _body_owners(), None
    for w in words:
        if w in owners and mh not in owners[w]:
            own = own if own is not None else _own_words(mh)
            if w not in own:
                raise _err('share_wrong_part', _h(w))
    vmod = _vmod_owner()
    for it, sl, _, _ in rows:
        if sl in vmod and vmod[sl] != m['item']:
            raise _err('share_wrong_part', _h(sl))
    _rows_check(rows)
    preset = int(car['preset'], 16)
    so = sd.RECIPES.get((mh, preset)) or gl.LOOKS.get((mh, preset))
    return {'model': car['model'], 'label': g.model_label(mh), 'class': m['class'], 'tag': m['tag'],
            'variant': so['name'] if so else None, 'edition': m['edition'] or None}


def summary(car):
    """What the page shows of a car: its plate, app name, the mod slots its parts fill, its upgrades, its rows."""
    mh = int(car['model'], 16)
    m = g.MODELS.get(mh) or {}
    words = [int(x, 16) for x in car['words']]
    slots = g._slot_words(mh, words) if m else {}
    parts = [gm.LABELS[s] for s, ws in slots.items() if ws]
    kids = [{'slot': int(sl, 16)} for _, sl, _, _ in car['rows']]
    installed = g._installed_parts(m.get('name'), kids)
    ups = [u['label'] for k, u in g.UPGRADES.items() if u['word'] in words]
    trunk = next((n for n, it in g.TRUNK_ITEM.items() if any(int(r[0], 16) == it for r in car['rows'])), None)
    plate = car['plate']
    return {'plate': None if plate in PLACEHOLDERS else plate.rstrip(' ') or None,
            'plateLayout': plate, 'placeholder': plate in PLACEHOLDERS,
            'appName': vn.text(int(car['name'][0], 16), int(car['name'][1], 16)), 'name': car['name'],
            'words': len(words), 'rows': len(car['rows']), 'parts': parts,
            'installed': [x for x in installed if x not in parts], 'upgrades': ups, 'trunk': trunk}


def preview(b, car, target=None, plate=None, name=None):
    """A shared car held against this save: the catalogue's checks, the edition check, and with a target ({'spot': id}
    or {'replace': car}) a trial of the whole Garage edit (garage.apply, nothing kept). -> {'car', 'summary', 'check':
    {...} or None, 'refused': code or None, 'detail', 'trial': {'log'} or {'refused'} or None}."""
    if isinstance(car, dict) and set(car) - FILE_CAR_KEYS:
        raise _err('share_bad_code', 'fields')
    sent = {k: car[k] for k in ('label', 'note') if isinstance(car, dict) and car.get(k)}   # a file's display fields
    car = check_car({k: car[k] for k in CAR_KEYS if k in car} if isinstance(car, dict) else car)
    out = {'car': car, 'summary': summary(car), 'check': None, 'refused': None, 'detail': None, 'trial': None,
           'sent': sent, 'code': encode(car) if int(car['model'], 16) in g.MODELS else None,
           'experimental': True, 'tested': TESTED}
    try:
        out['check'] = catalogue_check(car)
        mh = int(car['model'], 16)
        m = g.MODELS[mh]
        if m['tag'] == 'edition':
            s = fl.Save(b)
            v = g._view(s.text(g.SEC_INV))
            if not has_edition(v, m['edition']):
                raise _err('share_edition_missing', m['edition'])
    except fl.FeatureError as e:
        out['refused'], out['detail'] = str(e), getattr(e, 'detail', None)
        return out
    if target is not None:
        entry = dict(target, car=car)
        if plate is not None:
            entry['plate'] = plate
        if name is not None:
            entry['name'] = name
        try:
            _, log = g.apply(b, {'shared': [entry], 'experimental': True})
            out['trial'] = {'log': log}
        except fl.FeatureError as e:
            out['trial'] = {'refused': str(e), 'detail': getattr(e, 'detail', None)}
    return out


# ---------------------------------------------------------------- the Garage edit (garage.apply "shared")
def prepare(entry):
    """One "shared" entry of a Garage edit -> what garage.py writes: {'car', 'model', 'build', 'rows', 'n1', 'n2',
    'plate' (8 bytes), 'keep_plate_words', 'target': ('spot', text) | ('replace', ident) | ('auto', None)}.
    entry: {'code': text} or {'car': car dict}, and optionally 'spot' (a spot id) or 'replace' (a car, as garage's
    replace names one), 'plate' (a plate the player writes, as for a plate edit: the record's plate_text words go) and
    'name' ([8 hex, 8 hex], the app name, 00000000 for no word)."""
    if not isinstance(entry, dict) or set(entry) - {'code', 'car', 'spot', 'replace', 'plate', 'name'} \
            or ('code' in entry) == ('car' in entry) or ('spot' in entry and 'replace' in entry):
        raise _err('bad_request')
    car = decode(entry['code']) if 'code' in entry else check_car(entry['car'])
    if entry.get('name') is not None:
        car = check_car(dict(car, name=entry['name']))
    catalogue_check(car)
    mh = int(car['model'], 16)
    m = g.MODELS[mh]
    words = tuple(int(x, 16) for x in car['words'])
    if entry.get('plate') is not None:
        p8 = g.plate_bytes(entry['plate'])
        keep = False
    else:
        p8 = car['plate'].encode('latin-1')
        keep = car['plate'] in PLACEHOLDERS             # the code's plate_text word, if any, is its plate then
    if not keep and set(words) & g.gpl.PLATE_TEXT_WORDS:
        words = tuple(w for w in words if w not in g.gpl.PLATE_TEXT_WORDS)
    build = {'kind': 'stock', 'model': mh, 'spec': J(m['name'] + '_base_spec') & M32 if m['name'] else 0,
             'config': 0, 'preset': int(car['preset'], 16), 'parts': words, 'source': 'shared',
             'words': len(words), 'bytes': 42 + 4 * len(words) + 12 + 8 + 12, 'upgrades': [],
             'note': 'shared car', 'keep_plate_words': keep}
    if not build['spec']:
        raise _err('share_unknown_model')
    if 'replace' in entry:
        target = ('replace', entry['replace'])
    elif entry.get('spot') is not None:
        if not isinstance(entry['spot'], str):
            raise _err('bad_spot')
        target = ('spot', entry['spot'])
    else:
        target = ('auto', None)
    return {'car': car, 'model': mh, 'build': build, 'plate': p8, 'keep_plate_words': keep,
            'rows': [(int(a, 16), int(s, 16), eq, q) for a, s, eq, q in car['rows']],
            'n1': int(car['name'][0], 16), 'n2': int(car['name'][1], 16), 'target': target}
