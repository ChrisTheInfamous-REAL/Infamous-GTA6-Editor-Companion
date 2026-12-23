"""Python port of the site's src/lib/gtaViWeaponGiver.ts (addWeapons / addAllWeapons), for offline testing of donor libraries.

Faithful to the TypeScript: same checks, same order of insertion, same id minting (8600000000000000001 upward, skipping every
16-20 digit integer already present anywhere in the save), same selection rule for named looks, same roster / shared-unlock merge.
Byte safety: blocks are parsed into a raw-preserving tree (every scalar keeps its original text), rendered without whitespace,
and a block is only replaced when render(parse(text)) == text held for the untouched block. Only the changed blocks are spliced;
the directory gets the new size and every later offset is shifted.

usage as a module: add_weapons(data: bytes, character: 0|1, ids: list[str], library: dict, unlocks: dict) -> bytes
"""
import json
import re
import struct

import money

TABLES = ['$0xfc8f2620', '$0x6ebbccb1', '$0xc500ddf4', '$0x9098d12e', '$0x1085013f']
GUID, PARENT, SPEC, ROLE, SELECTED = '$0xb4bfeab1', '$0xc5730137', '$0xbe8e255c', '$0x12ae4287', '$0x63b44f39'
WEAPON_ITEM_HEADROOM = money.ITEM_MAX       # the one inventory limit (money.py)
M32 = 0xffffffff


class GiverError(Exception):
    pass


# ---------------- raw-preserving JSON ----------------
class Node:
    __slots__ = ('kind', 'fields', 'items', 'raw')

    def __init__(self, kind, fields=None, items=None, raw=None):
        self.kind, self.fields, self.items, self.raw = kind, fields, items, raw


_SCALAR = re.compile(r'[^,\]\}\s]+')
_STRING = re.compile(r'"(?:[^"\\]|\\.)*"')


def parse_save_json(text):
    pos = 0
    n = len(text)

    def value():
        nonlocal pos
        ch = text[pos]
        if ch == '{':
            pos += 1
            fields = {}
            if text[pos] == '}':
                pos += 1
                return Node('object', fields=fields)
            while True:
                m = _STRING.match(text, pos)
                if not m:
                    raise GiverError('bad key at %d' % pos)
                key = json.loads(m.group(0))
                pos = m.end()
                if text[pos] != ':':
                    raise GiverError('expected : at %d' % pos)
                pos += 1
                if key in fields:
                    raise GiverError('duplicate key')
                fields[key] = value()
                ch2 = text[pos]
                pos += 1
                if ch2 == '}':
                    return Node('object', fields=fields)
                if ch2 != ',':
                    raise GiverError('expected , or } at %d' % pos)
        if ch == '[':
            pos += 1
            items = []
            if text[pos] == ']':
                pos += 1
                return Node('array', items=items)
            while True:
                items.append(value())
                ch2 = text[pos]
                pos += 1
                if ch2 == ']':
                    return Node('array', items=items)
                if ch2 != ',':
                    raise GiverError('expected , or ] at %d' % pos)
        if ch == '"':
            m = _STRING.match(text, pos)
            pos = m.end()
            return Node('scalar', raw=m.group(0))
        m = _SCALAR.match(text, pos)
        if not m:
            raise GiverError('bad scalar at %d' % pos)
        pos = m.end()
        return Node('scalar', raw=m.group(0))

    root = value()
    if pos != n:
        raise GiverError('trailing data')
    return root


def render_save_json(node):
    out = []

    def r(nd):
        if nd.kind == 'scalar':
            out.append(nd.raw)
        elif nd.kind == 'array':
            out.append('[')
            for i, x in enumerate(nd.items):
                if i:
                    out.append(',')
                r(x)
            out.append(']')
        else:
            out.append('{')
            for i, (k, v) in enumerate(nd.fields.items()):
                if i:
                    out.append(',')
                out.append(json.dumps(k, ensure_ascii=False))
                out.append(':')
                r(v)
            out.append('}')
    r(node)
    return ''.join(out)


def field(node, key):
    if node.kind != 'object' or key not in node.fields:
        raise GiverError('Missing field ' + key)
    return node.fields[key]


def array(node):
    """bare array -> its items; typed array {"$content":..,"$data":[..]} -> the $data items; an EMPTY typed array has no $data."""
    if node.kind == 'array':
        return node.items
    if node.kind == 'object' and '$content' in node.fields:
        d = node.fields.get('$data')
        return d.items if d is not None else []
    raise GiverError('Not an array.')


def append_column(node, value):
    if node.kind == 'array':
        node.items.append(value)
        return
    if node.kind == 'object' and '$content' in node.fields:
        if '$data' not in node.fields:
            node.fields['$data'] = Node('array', items=[])
        node.fields['$data'].items.append(value)
        return
    raise GiverError('Not an array.')


def integer(node):
    return int(node.raw)


def uint(node):
    return int(node.raw) & M32


def scalar(v):
    if v is True:
        return Node('scalar', raw='true')
    if v is False:
        return Node('scalar', raw='false')
    return Node('scalar', raw=str(v))


def hx(n):
    return '0x%08x' % n


# ---------------- JSAV container ----------------
class Jsav:
    def __init__(self, data):
        if data[:4] != b'JSAV':
            raise GiverError('Not a JSAV file.')
        self.data = data
        ver, nc, ns = struct.unpack_from('<III', data, 4)
        self.n = nc + ns
        self.ents = [list(struct.unpack_from('<IIIII', data, 16 + 20 * i)) for i in range(self.n)]
        self.raw = [data[e[3]:e[3] + e[4]] for e in self.ents]

    def render(self, changed):
        """splice the changed blocks (index -> new bytes) into the original bytes, fix sizes and later offsets."""
        data = bytearray(self.data)
        ents = [list(e) for e in self.ents]
        for idx in sorted(changed, key=lambda i: ents[i][3], reverse=True):
            new = changed[idx]
            off, size = ents[idx][3], ents[idx][4]
            data[off:off + size] = new
            delta = len(new) - size
            ents[idx][4] = len(new)
            for j, e in enumerate(ents):
                if j != idx and e[3] > off:
                    e[3] += delta
        for i, e in enumerate(ents):
            struct.pack_into('<IIIII', data, 16 + 20 * i, *e)
        return bytes(data)


# ---------------- inventory model ----------------
def inventory(root):
    return array(field(field(field(root, '$0x7a47cb05'), '$0xd3f59a5e'), '$0x789bdd41'))


def column(table, key):
    return array(field(table, key))


def rows(inv):
    register = [integer(n) for n in array(field(inv, '$0xd558e4da'))]
    result = []
    for ti, tk in enumerate(TABLES):
        table = field(inv, tk)
        ids, parents, specs, roles, selected = (column(table, k) for k in (GUID, PARENT, SPEC, ROLE, SELECTED))
        if any(len(array(c)) != len(ids) for c in table.fields.values()):
            raise GiverError('Inventory columns have different lengths.')
        for position, idn in enumerate(ids):
            pi = uint(parents[position])
            if pi >= len(register):
                raise GiverError('Inventory parent index is out of range.')
            result.append({'table': ti + 1, 'position': position, 'id': integer(idn), 'parent': register[pi],
                           'spec': uint(specs[position]), 'role': uint(roles[position]), 'selected': selected[position]})
    live = {r['id'] for r in result}
    if len(live) != len(result):
        raise GiverError('Duplicate inventory instance IDs.')
    if any(r['parent'] not in live for r in result):
        raise GiverError('Inventory parent points to a missing item.')
    items = [uint(n) for n in array(field(inv, '$0xabb1e011'))]
    expected = [r['position'] * 16 + r['table'] for r in result]
    indexed = set(items)
    if len(items) != len(expected) or len(indexed) != len(items) or any(x not in indexed for x in expected):
        raise GiverError('Inventory item index does not match its tables.')
    if len(items) > WEAPON_ITEM_HEADROOM:
        raise GiverError('Inventory exceeds the item limit.')
    return result


def check_schema(inv, library):
    for key, schema in library['column_schema'].items():
        table = field(inv, key)
        if list(table.fields.keys()) != list(schema.keys()):
            raise GiverError('Weapon table schema does not match the donors.')
        for col, shape in schema.items():
            node = field(table, col)
            if shape == 'bare':
                if node.kind != 'array':
                    raise GiverError('Weapon column type does not match the donor.')
            else:
                if node.kind != 'object' or field(node, '$content').raw != json.dumps(shape['$content']):
                    raise GiverError('Weapon column type does not match the donor.')
            if node.kind == 'object' and any(k not in ('$content', '$data') for k in node.fields):
                raise GiverError('Unexpected weapon column metadata.')


def root_ids(inv, character):
    allr = rows(inv)
    want = 3735493626 if character == 0 else 3497820045
    roots = [r for r in allr if r['table'] == 5 and r['spec'] == 1328661203 and r['role'] == want]
    if len(roots) != 1:
        raise GiverError('Character inventory root is ambiguous.')
    conts = [r for r in allr if r['table'] == 1 and r['spec'] == 2049686053 and r['role'] == 1610159611 and r['parent'] == roots[0]['id']]
    if len(conts) != 1:
        raise GiverError('Weapon container is missing or ambiguous.')
    return {'character': roots[0]['id'], 'container': conts[0]['id']}


def load(data):
    js = Jsav(data)
    texts = [r.decode('utf-8') for r in js.raw]
    match = [i for i, t in enumerate(texts) if '"$0xd3f59a5e":' in t]
    if len(match) != 1:
        raise GiverError('Expected one character inventory block.')
    root = parse_save_json(texts[match[0]])
    if render_save_json(root) != texts[match[0]]:
        raise GiverError('Inventory block does not round-trip byte for byte.')
    invs = inventory(root)
    if len(invs) < 2:
        raise GiverError('Both character inventories are required.')
    return {'js': js, 'texts': texts, 'block': match[0], 'root': root, 'inventories': invs}


def merge_roster(inv, ids, character, unlocks):
    node = field(inv, '$0x62edb0ef')
    entries = array(node)
    typed = bool(entries) and entries[0].kind == 'object'

    def value(n):
        return int(json.loads(field(n, '$data').raw), 16) if typed else uint(n)
    if any((n.kind == 'object') != typed for n in entries):
        raise GiverError('Mixed weapon roster shapes.')
    existing = [value(n) for n in entries]
    if len(set(existing)) != len(existing):
        raise GiverError('Duplicate weapon roster entries.')
    allowed = unlocks['roster'].get(str(character))
    if allowed is None:
        raise GiverError('Missing character roster reference.')
    for h in allowed:
        i = int(h, 16)
        if i in ids and i not in existing:
            append_column(node, parse_save_json('{"$data":"%s"}' % hx(i)) if typed else scalar(i))
            existing.append(i)
    array(node).sort(key=value)


def shared(root):
    cats = array(field(field(field(root, '$0x7a47cb05'), '$0xdbf71c51'), '$0x1b02caf4'))
    cand = [c for c in cats if uint(field(c, '$0x53786a88')) == 5]
    if len(cand) != 1:
        raise GiverError('Shared weapon unlock category is missing or ambiguous.')
    return cand[0]


_BIGINT = re.compile(r'(?<![\w.])-?\d{16,20}(?![\w.])')


def add_weapons(data, character, spec_ids, library, unlocks):
    if character not in (0, 1):
        raise GiverError('Select Lucia or Jason.')
    named = {int(h, 16) for h in unlocks['named_variants']}
    weapons = library['weapons']
    state = load(data)
    inv = state['inventories'][character]
    check_schema(inv, library)
    roots = root_ids(inv, character)
    for other in state['inventories'][:2]:
        rows(other)
    before = [render_save_json(x) for x in state['inventories']]
    original_rows = rows(inv)
    allowed_selection = set()
    donors = []
    for i in dict.fromkeys(spec_ids):
        dn = weapons.get(i)
        if dn is None or dn['character'] != character:
            raise GiverError('Unknown weapon or wrong character donor.')
        donors.append(dn)
    used = set()
    for t in state['texts']:
        for m in _BIGINT.finditer(t):
            used.add(int(m.group(0)))
    nxt = [8600000000000000000]

    def mint():
        while True:
            nxt[0] += 1
            if nxt[0] not in used:
                break
        if nxt[0] > 9223372036854775807:
            raise GiverError('Instance ID space exhausted.')
        used.add(nxt[0])
        return nxt[0]
    desired = set()
    n_char = sum(1 for d in weapons.values() if d['character'] == character)
    if len(donors) == n_char:
        for h in list(unlocks['shared_weapon_unlocks']) + list(unlocks['roster'].get(str(character), [])):
            desired.add(int(h, 16))
    items = field(inv, '$0xabb1e011')
    register = field(inv, '$0xd558e4da')
    stats = {'rows_added': 0, 'weapons_added': 0, 'donors': len(donors)}
    for donor in donors:
        allr = rows(inv)
        dspec = int(donor['spec'], 16)
        owned = [r for r in allr if r['table'] == 3 and r['spec'] == dspec]
        droot = donor['rows'][0] if donor['rows'] else None
        if not droot or droot['table'] != 3 or not isinstance(droot['parent'], str) or droot['data'][SPEC] != dspec:
            raise GiverError('Invalid donor weapon root.')
        matching = [r for r in owned if r['role'] == droot['data'][ROLE] and r['parent'] == roots[droot['parent']]]
        existing = matching if matching else owned
        if len(existing) > 1:
            raise GiverError('Ambiguous owned weapon root.')
        ex_id = existing[0]['id'] if existing else None
        original_named_selection = [r for r in allr if r['table'] == 1 and r['parent'] == ex_id and r['spec'] in named and r['selected'].raw == 'true'] if ex_id is not None else []
        index = {}
        for r in allr:
            index.setdefault((r['table'], r['parent'], r['spec'], r['role']), []).append(r)
        mapped, pending = [], []
        for i, row in enumerate(donor['rows']):
            if row['table'] not in (1, 3):
                raise GiverError('Unsupported donor table.')
            if isinstance(row['parent'], str):
                parent = roots[row['parent']]
            else:
                if row['parent'] < 0 or row['parent'] >= i:
                    raise GiverError('Invalid donor parent graph.')
                parent = mapped[row['parent']]
            spec, role = row['data'].get(SPEC), row['data'].get(ROLE)
            if not isinstance(spec, int) or not isinstance(role, int) or isinstance(spec, bool):
                raise GiverError('Incomplete donor row.')
            matches = index.get((row['table'], parent, spec & M32, role & M32), [])
            if len(matches) > 1:
                raise GiverError('Ambiguous existing weapon subtree.')
            found = (existing[0] if existing else None) if i == 0 else (matches[0] if matches else None)
            idn = found['id'] if found else mint()
            mapped.append(idn)
            if not found:
                pending.append((row, idn, parent))
            desired.add(spec & M32)
        if len(array(items)) + len(pending) > WEAPON_ITEM_HEADROOM:
            raise GiverError('Weapon batch would exceed the 8,000-slot limit. Select fewer weapons.')
        for row, idn, parent in pending:
            table = field(inv, TABLES[row['table'] - 1])
            position = len(column(table, GUID))
            reg = array(register)
            pidx = next((k for k, nd in enumerate(reg) if integer(nd) == parent), -1)
            if pidx < 0:
                pidx = len(reg)
                append_column(register, scalar(parent))
            expected = [k for k in table.fields if k not in (GUID, PARENT)]
            if len(expected) != len(row['data']) or any(k not in row['data'] for k in expected):
                raise GiverError('Donor row columns do not match inventory.')
            for key, col in table.fields.items():
                append_column(col, scalar(idn if key == GUID else pidx if key == PARENT else row['data'][key]))
            append_column(items, scalar(position * 16 + row['table']))
            stats['rows_added'] += 1
            stats['weapons_added'] += row['table'] == 3
        allr = rows(inv)
        rootid = mapped[0]
        pend_ids = {p[1] for p in pending}
        looks = [r for r in allr if r['table'] == 1 and r['parent'] == rootid]
        newly_named = next((r for r in looks if r['spec'] in named and r['id'] in pend_ids), None)
        if original_named_selection:
            for r in looks:
                if r['id'] in pend_ids:
                    r['selected'].raw = 'false'
        elif newly_named:
            for r in looks:
                allowed_selection.add(r['id'])
                r['selected'].raw = 'true' if r['id'] == newly_named['id'] else 'false'
    merge_roster(inv, desired, character, unlocks)
    ub = [i for i, t in enumerate(state['texts']) if '"$0xdbf71c51":' in t]
    if len(ub) != 1:
        raise GiverError('Expected one shared weapon unlock block.')
    ubi = ub[0]
    if ubi == state['block']:
        unlock_root = state['root']
    else:
        unlock_root = parse_save_json(state['texts'][ubi])
        if render_save_json(unlock_root) != state['texts'][ubi]:
            raise GiverError('Unlock block does not round-trip byte for byte.')
    cat = shared(unlock_root)
    ids, flags = field(cat, '$0x872289a1'), field(cat, '$0x4b621302')
    id_values = [uint(n) for n in array(ids)]
    if len(id_values) != len(array(flags)) or len(set(id_values)) != len(id_values) or any(n.raw not in ('0', '1') for n in array(flags)):
        raise GiverError('Shared weapon unlock arrays are inconsistent.')
    for h in unlocks['shared_weapon_unlocks']:
        i = int(h, 16)
        if i not in desired:
            continue
        if i not in id_values:
            append_column(ids, scalar(i))
            append_column(flags, scalar(1))
            id_values.append(i)
        else:
            array(flags)[id_values.index(i)].raw = '1'
    after = {r['id']: r for r in rows(inv)}
    for old in original_rows:
        cur = after.get(old['id'])
        if not cur or cur['parent'] != old['parent'] or cur['spec'] != old['spec'] or cur['role'] != old['role']:
            raise GiverError('Existing inventory row changed.')
    old_inv = parse_save_json(before[character])
    for key, node in inv.fields.items():
        if key not in ('$0xfc8f2620', '$0xc500ddf4', '$0xd558e4da', '$0xabb1e011', '$0x62edb0ef') and render_save_json(node) != render_save_json(field(old_inv, key)):
            raise GiverError('Unrelated inventory field changed.')
    for ti in (0, 2):
        old_t, new_t = field(old_inv, TABLES[ti]), field(inv, TABLES[ti])
        old_ids = column(old_t, GUID)
        for col, node in old_t.fields.items():
            prev, cur = array(node), column(new_t, col)
            for k, v in enumerate(prev):
                if k >= len(cur) or (cur[k].raw != v.raw and not (col == SELECTED and integer(old_ids[k]) in allowed_selection)):
                    raise GiverError('Existing inventory data changed.')
    for k, other in enumerate(state['inventories']):
        if k != character and render_save_json(other) != before[k]:
            raise GiverError('Another inventory changed.')
    changed = {state['block']: render_save_json(state['root']).encode('utf-8')}
    changed[ubi] = render_save_json(unlock_root).encode('utf-8')
    changed = {i: b for i, b in changed.items() if b != state['js'].raw[i]}
    out = state['js'].render(changed) if changed else data
    re_state = load(out)
    rows(re_state['inventories'][character])
    rj = Jsav(out)
    for i in range(rj.n):
        want = changed.get(i, state['js'].raw[i])
        if rj.raw[i] != want:
            raise GiverError('Block readback failed.')
    add_weapons.last_stats = stats
    return out


def add_all_weapons(data, character, library, unlocks):
    return add_weapons(data, character, [k for k, d in library['weapons'].items() if d['character'] == character], library, unlocks)


# ------------------------------------------------------------------ InfamousGTA6 Editor Studio wrapper
import gzip
from pathlib import Path as _Path

_DATA_DIR = _Path(__file__).resolve().parent / 'data'
_CACHE = {}
WHO_INDEX = {'lucia': 0, 'jason': 1}
SAFE_HEADROOM = WEAPON_ITEM_HEADROOM


def load_data():
    if 'lib' not in _CACHE:
        _CACHE['lib'] = json.loads(gzip.decompress((_DATA_DIR / 'weapons-library.v2.extended.json.gz').read_bytes()).decode('utf-8'))
        _CACHE['unl'] = json.loads(gzip.decompress((_DATA_DIR / 'weapon-unlocks.v2.extended.json.gz').read_bytes()).decode('utf-8'))
    return _CACHE['lib'], _CACHE['unl']


def _classify_weapon(spec_name, label):
    """Map internal weaponspec_* name (or display label) to a clean Armory class key."""
    sn = str(spec_name or '').lower().removeprefix('weaponspec_')
    lb = str(label or '').lower()
    if sn.startswith('revolver_') or 'revolver' in lb:
        return 'revolvers'
    if sn.startswith('pistol_') or 'pistol' in lb or 'handgun' in lb:
        return 'pistols'
    if sn.startswith('smg_') or 'smg' in lb or 'pdw' in lb or 'submachine' in lb:
        return 'smgs'
    if sn.startswith(('autorifle_', 'tacrifle_', 'rifle_', 'carbine_')) or 'rifle' in lb or 'carbine' in lb:
        return 'rifles'
    if sn.startswith('shotgun_') or 'shotgun' in lb:
        return 'shotguns'
    if sn.startswith('sniper_') or 'sniper' in lb:
        return 'snipers'
    if sn.startswith(('heavy_', 'mg_', 'minigun')) or 'machine gun' in lb or 'minigun' in lb or 'lmg' in lb:
        return 'heavy'
    if sn.startswith(('launched_', 'launcher_', 'rpg')) or 'launcher' in lb or 'rpg' in lb or 'speargun' in lb or 'flare' in lb:
        return 'launchers'
    if sn.startswith(('thrown_', 'grenade', 'molotov', 'bomb')) or any(w in lb for w in ('grenade', 'molotov', 'sticky bomb', 'flashbang', 'pipe bomb')):
        return 'throwables'
    if sn.startswith('melee_') or any(w in lb for w in ('knife', 'machete', 'bat', 'crowbar', 'hammer', 'knuckle', 'golf club', 'pool cue', 'baton', 'spanner', 'wrench', 'hatchet')):
        return 'melee'
    if sn.startswith(('tool_', 'special_', 'gadget_', 'camera', 'flashlight', 'binoculars', 'shocker')) or any(w in lb for w in ('flashlight', 'binoculars', 'detector', 'shocker', 'jerry can', 'camera', 'parach')):
        return 'tools'
    return 'other'


def load_extras():
    """Load 572 game-seen weapon mods, 66 stock kits, 130 named finishes, universe specs, and local weapon artwork map."""
    if 'mods572' not in _CACHE:
        wm = json.loads(gzip.decompress((_DATA_DIR / 'weapon-mods-572.json.gz').read_bytes()).decode('utf-8'))
        neon = json.loads(gzip.decompress((_DATA_DIR / 'neon-0518-weapons.json.gz').read_bytes()).decode('utf-8'))
        univ_p = _DATA_DIR / 'weapons-universe.json.gz'
        univ = json.loads(gzip.decompress(univ_p.read_bytes()).decode('utf-8')) if univ_p.is_file() else {}
        art_p = _DATA_DIR / 'weapon-art-map.json'
        art = json.loads(art_p.read_text(encoding='utf-8')) if art_p.is_file() else {}
        stock_by_spec = {}
        art_by_spec = {}
        name_by_spec = {}
        for uw in univ.get('weapons') or []:
            uh = uw.get('spec') or uw.get('hash') or uw.get('id')
            un = str(uw.get('name') or '').lower()
            if not uh:
                continue
            sp = int(str(uh), 16) & M32
            if un:
                name_by_spec[sp] = un
                stem = un.removeprefix('weaponspec_')
                if stem in art:
                    art_by_spec[sp] = art[stem]
        for s in wm.get('stock') or []:
            sp = int(s['spec'], 16) & M32
            stock_by_spec[sp] = s
            sn = str(s.get('spec_name') or '').lower()
            if sn:
                name_by_spec.setdefault(sp, sn)
                stem = sn.removeprefix('weaponspec_')
                if stem in art and sp not in art_by_spec:
                    art_by_spec[sp] = art[stem]
        mods_by_spec = {}
        for m in wm.get('mods') or []:
            sp = int(m['spec'], 16) & M32
            sl = int(m['slot'], 16) & M32
            mods_by_spec.setdefault(sp, {}).setdefault(sl, []).append(m)
        finishes_by_hash = {}
        for f in neon.get('finishes') or []:
            if isinstance(f, list) and len(f) >= 3:
                fh = int(f[0], 16) & M32
                finishes_by_hash[fh] = {'hash': hx(fh), 'id': '%08x' % fh, 'name': str(f[2])}
        _CACHE['mods572'] = {
            'stock': stock_by_spec,
            'mods': mods_by_spec,
            'slot_names': {int(k, 16) & M32: str(v) for k, v in (wm.get('slot_names') or {}).items()},
            'finishes': finishes_by_hash,
            'art': art,
            'art_by_spec': art_by_spec,
            'name_by_spec': name_by_spec,
        }
    return _CACHE['mods572']


HEALING_ITEMS = (
    {'id': 'zombix', 'label': 'Zombix', 'hash': 0x2d06662e},
    {'id': 'adrenaline', 'label': 'Adrenaline', 'hash': 0x11b52f05},
)


def _weapon_finishes(entry, named_variants):
    """Collect named finishes present inside a weapon entry's donor rows."""
    out = []
    seen = set()
    for r in entry.get('rows') or []:
        data = r.get('data') or r
        raw_id = data.get('$0xbe8e255c')
        if raw_id is None:
            continue
        if isinstance(raw_id, int):
            hx_id = '0x%08x' % (raw_id & 0xffffffff)
        else:
            s = str(raw_id).strip().lower()
            hx_id = s if s.startswith('0x') else ('0x' + s.zfill(8))
        if hx_id in named_variants and hx_id not in seen:
            seen.add(hx_id)
            out.append({'id': hx_id[2:], 'label': named_variants[hx_id]})
    return out


def read(data):
    """Inspect active JSAV save and return all 225 v2 weapons (113 Lucia + 112 Jason), 130 named finishes, art & healing."""
    lib, unl = load_data()
    ex = load_extras()
    named = unl.get('named_variants') or {}
    loaded = load(data)
    invs = loaded['inventories']
    chars = {}
    for who, ch_idx in WHO_INDEX.items():
        inv = invs[ch_idx]
        inv_rows = rows(inv)
        owned_specs = set()
        pocket_qty = {}
        t1_qty = column(field(inv, TABLES[0]), '$0xe3fead7a') if field(inv, TABLES[0]) and '$0xe3fead7a' in field(inv, TABLES[0]).fields else []
        for r in inv_rows:
            if r.get('table') == 3:
                owned_specs.add(hx(r['spec']))
            elif r.get('table') == 1 and r['spec'] in (0x2d06662e, 0x11b52f05):
                q = integer(t1_qty[r['position']]) if r['position'] < len(t1_qty) else 1
                pocket_qty[r['spec']] = pocket_qty.get(r['spec'], 0) + max(0, q)
        items_col = array(field(inv, '$0xabb1e011')) if field(inv, '$0xabb1e011') else []
        items_count = len(items_col)
        headroom = max(0, SAFE_HEADROOM - items_count)
        wlist = []
        for key, entry in lib['weapons'].items():
            if entry.get('character') != ch_idx:
                continue
            spec = str(entry.get('spec') or '').lower()
            spec_hex = spec[2:] if spec.startswith('0x') else spec
            spec_u32 = int(spec_hex, 16) & M32
            finishes = _weapon_finishes(entry, named)
            art_path = ex['art_by_spec'].get(spec_u32) or ''
            wcls = _classify_weapon(ex['name_by_spec'].get(spec_u32, ''), entry.get('label') or '')
            wlist.append({
                'id': spec_hex,
                'spec': spec,
                'label': entry.get('label') or spec_hex,
                'cls': wcls,
                'owned': spec in owned_specs,
                'rows': len(entry.get('rows') or []),
                'finishes': finishes,
                'art': art_path,
                'hasStock': spec_u32 in ex['stock'],
                'modSlotCount': len(ex['mods'].get(spec_u32) or {}),
            })
        wlist.sort(key=lambda x: (1 if x['owned'] else 0, x['label'].lower()))
        chars[who] = {
            'weapons': wlist,
            'ownedCount': sum(1 for x in wlist if x['owned']),
            'missingCount': sum(1 for x in wlist if not x['owned']),
            'totalCount': len(wlist),
            'itemsCount': items_count,
            'headroom': headroom,
            'maxItems': SAFE_HEADROOM,
            'healing': [{'id': h['id'], 'label': h['label'], 'qty': pocket_qty.get(h['hash'], 0)} for h in HEALING_ITEMS],
        }
    return {
        'ok': True,
        'characters': chars,
        'totalWeapons': sum(c['totalCount'] for c in chars.values()),
        'totalNamedFinishes': len(named),
        'namedFinishes': [{'id': k[2:] if k.startswith('0x') else k, 'label': v} for k, v in sorted(named.items(), key=lambda kv: kv[1].lower())],
    }


def apply(data, who, spec_ids):
    """Apply selected v2 weapon specs (or 'all' within 8,000-slot limit) + named finishes + roster unlocks."""
    if who not in WHO_INDEX:
        raise GiverError('Invalid character (expected lucia or jason).')
    ch_idx = WHO_INDEX[who]
    lib, unl = load_data()
    info = read(data)['characters'][who]
    if spec_ids == 'all':
        # Pick as many missing weapons as safely fit inside the 8,000-slot limit
        budget = info['headroom']
        chosen = []
        used = 0
        for w in info['weapons']:
            if w['owned']:
                continue
            cost = max(1, int(w['rows']))
            if used + cost > budget:
                continue
            chosen.append(f"{w['id']}:{ch_idx}")
            used += cost
        if not chosen:
            raise GiverError('All weapons are already owned or inventory is near the 8,000-slot limit.')
    else:
        if not isinstance(spec_ids, list) or not spec_ids:
            raise GiverError('Select at least one weapon to add.')
        chosen = []
        for raw in spec_ids:
            s = str(raw).strip().lower()
            if ':' in s:
                chosen.append(s)
            else:
                if s.startswith('0x'):
                    s = s[2:]
                chosen.append(f'{s.zfill(8)}:{ch_idx}')
    out = add_weapons(data, ch_idx, chosen, lib, unl)
    return out, {'who': who, 'added': len(chosen), 'specs': chosen}


# ------------------------------------------------------------------ Owned Weapon Workbench: 572 Mods, 130 Direct Finishes, 66 Stock Resets
def _part_label(part_names, hex_id, fallback):
    v = part_names.get(hex_id)
    if isinstance(v, (list, tuple)):
        return (v[1] or v[0] or fallback) if len(v) >= 2 else (v[0] if v else fallback)
    return str(v) if v else fallback


def _norm_u32(val):
    if isinstance(val, int):
        return val & M32
    s = str(val or '').strip().lower()
    if s.startswith('0x'):
        s = s[2:]
    return int(s, 16) & M32


def read_customize(data, who):
    """Return customizable owned weapons for who (fitted parts, 572 mod slots, 130 direct finishes, stock reset)."""
    if who not in WHO_INDEX:
        raise GiverError('Invalid character (expected lucia or jason).')
    import weaponmodnames
    ch_idx = WHO_INDEX[who]
    lib, unl = load_data()
    ex = load_extras()
    named = unl.get('named_variants') or {}
    loaded = load(data)
    inv = loaded['inventories'][ch_idx]
    allr = rows(inv)
    by_spec = {}
    for r in allr:
        if r['table'] == 3:
            by_spec.setdefault(r['spec'], []).append(r)

    out = []
    for key, entry in lib['weapons'].items():
        if entry.get('character') != ch_idx:
            continue
        spec_u32 = _norm_u32(entry.get('spec'))
        wrows = by_spec.get(spec_u32) or []
        if not wrows:
            continue
        unique = len(wrows) == 1
        wrow = wrows[0]
        stock = ex['stock'].get(spec_u32)
        mods_map = ex['mods'].get(spec_u32) or {}
        allowed_finishes = _weapon_finishes(entry, named)
        if not stock and not mods_map and not allowed_finishes:
            continue

        # Read owned/selected finish kits directly under this weapon's GUID
        child_kits = [r for r in allr if r['table'] == 1 and r['parent'] == wrow['id']] if unique else []
        kit_by_spec = {r['spec']: r for r in child_kits}

        finishes = []
        seen_f = set()
        for f in allowed_finishes:
            fu = _norm_u32(f['id'])
            if fu in seen_f:
                continue
            seen_f.add(fu)
            kr = kit_by_spec.get(fu)
            finishes.append({
                'id': '%08x' % fu,
                'hash': hx(fu),
                'name': f['label'],
                'owned': kr is not None,
                'selected': bool(kr and kr['selected'].raw == 'true'),
            })

        # Read fitted parts under the weapon's stock kit
        fitted = {}
        has_stock_kit_in_save = False
        if unique and stock:
            ki = _norm_u32(stock['kit_item'])
            ks = _norm_u32(stock['kit_slot'])
            matched_kits = [r for r in child_kits if r['spec'] == ki and r['role'] == ks]
            if len(matched_kits) == 1:
                has_stock_kit_in_save = True
                for pr in allr:
                    if pr['table'] == 1 and pr['parent'] == matched_kits[0]['id']:
                        if pr['role'] not in fitted or pr['selected'].raw == 'true':
                            fitted[pr['role']] = pr['spec']

        stock_parts = {}
        if stock:
            for sp in stock.get('stock_parts') or []:
                stock_parts[_norm_u32(sp['slot'])] = _norm_u32(sp['part'])

        slots_out = []
        all_slot_ids = sorted(set(mods_map.keys()) | set(stock_parts.keys()), key=lambda s: ex['slot_names'].get(s, weaponmodnames.SLOT_NAMES.get('%08x' % s, hx(s))).lower())
        for sl_u32 in all_slot_ids:
            sl_hex = '%08x' % sl_u32
            sl_name = ex['slot_names'].get(sl_u32) or weaponmodnames.SLOT_NAMES.get(sl_hex) or f'Slot 0x{sl_hex}'
            st_part = stock_parts.get(sl_u32)
            fit_part = fitted.get(sl_u32)
            opts = []
            seen_p = set()
            if st_part is not None:
                st_hex = '%08x' % st_part
                seen_p.add(st_part)
                opts.append({
                    'part': hx(st_part),
                    'id': st_hex,
                    'name': _part_label(weaponmodnames.PART_NAMES, st_hex, f'Stock (0x{st_hex})'),
                    'isStock': True,
                    'isFitted': fit_part == st_part,
                })
            for m in mods_map.get(sl_u32) or []:
                pu = _norm_u32(m['part'])
                if pu in seen_p:
                    continue
                seen_p.add(pu)
                phex = '%08x' % pu
                opts.append({
                    'part': hx(pu),
                    'id': phex,
                    'name': m.get('part_name') or _part_label(weaponmodnames.PART_NAMES, phex, f'Part 0x{phex}'),
                    'isStock': pu == st_part,
                    'isFitted': fit_part == pu,
                })
            if len(opts) > 1 or (fit_part is not None and st_part is not None and fit_part != st_part):
                slots_out.append({
                    'slot': hx(sl_u32),
                    'id': sl_hex,
                    'name': sl_name,
                    'fitted': hx(fit_part) if fit_part is not None else '',
                    'stock': hx(st_part) if st_part is not None else '',
                    'options': opts,
                })

        out.append({
            'id': '%08x' % spec_u32,
            'spec': hx(spec_u32),
            'label': entry.get('label') or ('%08x' % spec_u32),
            'art': ex['art_by_spec'].get(spec_u32) or '',
            'unique': unique,
            'hasStock': bool(stock and has_stock_kit_in_save),
            'slots': slots_out,
            'finishes': finishes,
        })
    out.sort(key=lambda x: x['label'].lower())
    return {'ok': True, 'who': who, 'weapons': out}


def change_weapon_mods(data, who, spec_hex, choices):
    """Apply per-slot weapon mods (572 game-seen parts) onto an owned weapon's stock kit."""
    if who not in WHO_INDEX:
        raise GiverError('Invalid character.')
    if not isinstance(choices, dict) or not choices:
        raise GiverError('Choose at least one attachment slot to change.')
    ch_idx = WHO_INDEX[who]
    ex = load_extras()
    spec_u32 = _norm_u32(spec_hex)
    stock = ex['stock'].get(spec_u32)
    if not stock:
        raise GiverError('This weapon has no verified stock kit in the 572-mod table.')
    allowed_by_slot = {}
    for sp in stock.get('stock_parts') or []:
        allowed_by_slot.setdefault(_norm_u32(sp['slot']), set()).add(_norm_u32(sp['part']))
    for sl_u32, mlist in (ex['mods'].get(spec_u32) or {}).items():
        s = allowed_by_slot.setdefault(sl_u32, set())
        for m in mlist:
            s.add(_norm_u32(m['part']))

    norm_choices = []
    for k_slot, v_part in choices.items():
        su, pu = _norm_u32(k_slot), _norm_u32(v_part)
        if pu not in allowed_by_slot.get(su, set()):
            raise GiverError(f'Attachment {hx(pu)} is not a game-seen part for slot {hx(su)} on this weapon.')
        norm_choices.append((su, pu))

    lib, _unl = load_data()
    state = load(data)
    inv = state['inventories'][ch_idx]
    check_schema(inv, lib)
    orig_rows = rows(inv)
    weapons = [r for r in orig_rows if r['table'] == 3 and r['spec'] == spec_u32]
    if len(weapons) != 1:
        raise GiverError('This weapon must be uniquely owned to modify its attachments.')
    ki, ks = _norm_u32(stock['kit_item']), _norm_u32(stock['kit_slot'])
    kits = [r for r in orig_rows if r['table'] == 1 and r['parent'] == weapons[0]['id'] and r['spec'] == ki and r['role'] == ks]
    if len(kits) != 1:
        raise GiverError('The weapon stock kit was not found uniquely in this save.')
    kit = kits[0]
    t1 = field(inv, TABLES[0])
    items = field(inv, '$0xabb1e011')
    register = field(inv, '$0xd558e4da')
    used = set()
    for t in state['texts']:
        for m in re.finditer(r'(?<![\w.])-?\d{16,20}(?![\w.])', t):
            used.add(int(m.group(0)))
    nxt = [8600000000000000000]
    def mint():
        while True:
            nxt[0] += 1
            if nxt[0] not in used:
                used.add(nxt[0])
                return nxt[0]

    spec_col = column(t1, SPEC)
    signed = any(n.raw.startswith('-') for n in spec_col)
    def enc(v):
        return scalar(v - (1 << 32) if signed and v >= (1 << 31) else v)

    sel_col = column(t1, SELECTED)
    swapped, appended = 0, 0
    for su, pu in norm_choices:
        cur_rows = rows(inv)
        in_slot = [r for r in cur_rows if r['table'] == 1 and r['parent'] == kit['id'] and r['role'] == su]
        if in_slot:
            match = next((r for r in in_slot if r['spec'] == pu), None)
            if match:
                for r in in_slot:
                    sel_col[r['position']] = parse_save_json('true' if r['position'] == match['position'] else 'false')
                swapped += 1
            else:
                target = next((r for r in in_slot if r['selected'].raw == 'true'), in_slot[0])
                spec_col[target['position']] = enc(pu)
                for r in in_slot:
                    sel_col[r['position']] = parse_save_json('true' if r['position'] == target['position'] else 'false')
                swapped += 1
            continue
        if len(array(items)) + 1 > WEAPON_ITEM_HEADROOM:
            raise GiverError('Not enough item space for another attachment.')
        sibling = next((r for r in cur_rows if r['table'] == 1 and r['parent'] == kit['id']), None)
        if not sibling:
            raise GiverError('The fitted kit has no sibling part row to copy layout from.')
        reg = array(register)
        pidx = next((k for k, nd in enumerate(reg) if integer(nd) == kit['id']), -1)
        if pidx < 0:
            pidx = len(reg)
            append_column(register, scalar(kit['id']))
        pos = len(column(t1, GUID))
        for key, col in t1.fields.items():
            if key == GUID:
                val = scalar(mint())
            elif key == PARENT:
                val = scalar(pidx)
            elif key == SPEC:
                val = enc(pu)
            elif key == ROLE:
                val = enc(su)
            elif key == '$0xe3fead7a':
                val = scalar(1)
            elif key == SELECTED:
                val = parse_save_json('true')
            else:
                val = parse_save_json(render_save_json(array(col)[sibling['position']]))
            append_column(col, val)
        append_column(items, scalar(pos * 16 + 1))
        appended += 1

    raw_block = render_save_json(state['root']).encode('utf-8')
    out = state['js'].render({state['block']: raw_block})
    rows(load(out)['inventories'][ch_idx])
    return out, {'who': who, 'spec': hx(spec_u32), 'swapped': swapped, 'appended': appended}


def reset_weapon_stock(data, who, spec_hex):
    """Reset an owned weapon's attachments back to its exact verified stock recipe."""
    ex = load_extras()
    spec_u32 = _norm_u32(spec_hex)
    stock = ex['stock'].get(spec_u32)
    if not stock:
        raise GiverError('No verified stock kit exists for this weapon.')
    choices = {sp['slot']: sp['part'] for sp in (stock.get('stock_parts') or [])}
    if not choices:
        raise GiverError('Stock recipe has no configurable part slots.')
    return change_weapon_mods(data, who, spec_hex, choices)


def apply_weapon_finish(data, who, spec_hex, finish_hex, use=True):
    """Equip (or add + equip) one of the 130 named finishes directly onto an owned weapon in the save."""
    if who not in WHO_INDEX:
        raise GiverError('Invalid character.')
    ch_idx = WHO_INDEX[who]
    lib, unl = load_data()
    named = unl.get('named_variants') or {}
    spec_u32 = _norm_u32(spec_hex)
    fin_u32 = _norm_u32(finish_hex)
    fin_hx = hx(fin_u32)

    # Verify finish is allowed for this character & weapon spec
    entry = lib['weapons'].get(f"{'%08x' % spec_u32}:{ch_idx}")
    if not entry:
        raise GiverError('Weapon spec not found in library for this character.')
    allowed = {_norm_u32(f['id']) for f in _weapon_finishes(entry, named)}
    if fin_u32 not in allowed:
        raise GiverError('That finish is not listed for this weapon.')

    state = load(data)
    inv = state['inventories'][ch_idx]
    check_schema(inv, lib)
    allr = rows(inv)
    weapons = [r for r in allr if r['table'] == 3 and r['spec'] == spec_u32]
    if len(weapons) != 1:
        raise GiverError('Choose one uniquely owned weapon to apply a finish.')
    wrow = weapons[0]
    kits = [r for r in allr if r['table'] == 1 and r['parent'] == wrow['id']]
    if not kits:
        raise GiverError('Weapon has no existing kit row to establish native layout.')
    have = [k for k in kits if k['spec'] == fin_u32]
    if len(have) > 1:
        raise GiverError('Duplicate finish rows detected; nothing changed.')

    t1 = field(inv, TABLES[0])
    items = field(inv, '$0xabb1e011')
    register = field(inv, '$0xd558e4da')
    reg = array(register)
    pidx = next((k for k, nd in enumerate(reg) if integer(nd) == wrow['id']), -1)
    if pidx < 0:
        raise GiverError('Weapon parent registration missing.')

    added = False
    if not have:
        if len(array(items)) + 1 > WEAPON_ITEM_HEADROOM:
            raise GiverError('Not enough item space for a finish.')
        used = set()
        for t in state['texts']:
            for m in re.finditer(r'(?<![\w.])-?\d{16,20}(?![\w.])', t):
                used.add(int(m.group(0)))
        nid = 8600000000000000001
        while nid in used:
            nid += 1
        tmpl = kits[0]['position']
        pos = len(column(t1, GUID))
        spec_col = column(t1, SPEC)
        signed = any(n.raw.startswith('-') for n in spec_col)
        enc_fin = scalar(fin_u32 - (1 << 32) if signed and fin_u32 >= (1 << 31) else fin_u32)
        for key, col in t1.fields.items():
            if key == GUID:
                val = scalar(nid)
            elif key == PARENT:
                val = scalar(pidx)
            elif key == SPEC:
                val = enc_fin
            elif key == '$0xe3fead7a':
                val = scalar(1)
            elif key == SELECTED:
                val = parse_save_json('true' if use else 'false')
            else:
                val = parse_save_json(render_save_json(array(col)[tmpl]))
            append_column(col, val)
        # Insert in preorder walk right after this weapon's subtree
        parent_map = {r['id']: r['parent'] for r in allr}
        walk_ids = {r['position'] * 16 + r['table']: r['id'] for r in allr}
        def under(rid):
            seen = set()
            while rid is not None and rid not in seen:
                if rid == wrow['id']:
                    return True
                seen.add(rid)
                rid = parent_map.get(rid)
            return False
        warr = array(items)
        at = -1
        for i, nd in enumerate(warr):
            if under(walk_ids.get(uint(nd))):
                at = i
        if at < 0:
            raise GiverError('Weapon missing from preorder walk.')
        warr.insert(at + 1, scalar(pos * 16 + 1))
        added = True

    if use:
        sel_col = column(t1, SELECTED)
        for k in kits:
            sel_col[k['position']] = parse_save_json('true' if k['spec'] == fin_u32 else 'false')

    raw_block = render_save_json(state['root']).encode('utf-8')
    out = state['js'].render({state['block']: raw_block})
    # Readback verification
    reread_kits = [r for r in rows(load(out)['inventories'][ch_idx]) if r['table'] == 1 and r['parent'] == wrow['id']]
    if not any(r['spec'] == fin_u32 for r in reread_kits):
        raise GiverError('Finish readback verification failed.')
    return out, {'who': who, 'spec': hx(spec_u32), 'finish': fin_hx, 'added': added, 'selected': bool(use)}


def apply_both(data, mode='all'):
    """Add all missing weapons (or all 66 stock weapons if mode=='stock') for BOTH Lucia and Jason safely."""
    if mode not in ('all', 'stock'):
        raise GiverError('Invalid bulk mode (expected all or stock).')
    cur = data
    added_by = {'lucia': 0, 'jason': 0}
    for who in ('lucia', 'jason'):
        info = read(cur)['characters'][who]
        budget = info['headroom']
        chosen = []
        used = 0
        for w in info['weapons']:
            if w['owned']:
                continue
            if mode == 'stock' and not w['hasStock']:
                continue
            cost = max(1, int(w['rows']))
            if used + cost > budget:
                continue
            chosen.append(w['id'])
            used += cost
        if chosen:
            cur, res = apply(cur, who, chosen)
            added_by[who] = res['added']
    total = added_by['lucia'] + added_by['jason']
    if total == 0:
        raise GiverError('Both Lucia and Jason already own all eligible weapons (or inventory is at the 8,000-slot limit).')
    return cur, {'mode': mode, 'added': total, 'lucia': added_by['lucia'], 'jason': added_by['jason']}


def remove_weapon(data, who, spec_hex):
    """Remove an owned weapon cleanly using guns._remove_guns (byte-verified, protects unarmed fists)."""
    if who not in WHO_INDEX:
        raise GiverError('Invalid character (expected lucia or jason).')
    import guns
    import featurelib as fl
    try:
        spec_u32 = _norm_u32(spec_hex)
    except ValueError as e:
        raise GiverError('Invalid weapon hash.') from e
    try:
        out, log, removed_guids = guns._remove_guns(data, {who: [spec_u32]})
    except fl.FeatureError as e:
        raise GiverError(str(e)) from e
    if not removed_guids.get(who):
        raise GiverError('That weapon was not found in this character’s inventory.')
    return out, {'who': who, 'spec': hx(spec_u32), 'removed': len(removed_guids[who]), 'log': log}


def set_healing(data, who, item_id, qty):
    """Update an existing pocket healing item (Zombix or Adrenaline) quantity in place (1..99)."""
    if who not in WHO_INDEX:
        raise GiverError('Invalid character (expected lucia or jason).')
    h_entry = next((h for h in HEALING_ITEMS if h['id'] == item_id), None)
    if not h_entry:
        raise GiverError('Unknown healing item (expected zombix or adrenaline).')
    try:
        q_int = int(qty)
    except (TypeError, ValueError) as e:
        raise GiverError('Quantity must be a whole number between 1 and 99.') from e
    if q_int < 1 or q_int > 99:
        raise GiverError('Healing quantity must be between 1 and 99.')
    ch_idx = WHO_INDEX[who]
    lib, _unl = load_data()
    state = load(data)
    inv = state['inventories'][ch_idx]
    check_schema(inv, lib)
    t1 = field(inv, TABLES[0])
    qty_col = column(t1, '$0xe3fead7a')
    matches = [r for r in rows(inv) if r['table'] == 1 and r['spec'] == h_entry['hash']]
    if not matches:
        raise GiverError(f"{'Jason' if who == 'jason' else 'Lucia'} is not carrying any {h_entry['label']} in this save yet (existing items only).")
    for r in matches:
        qty_col[r['position']] = scalar(q_int)
    raw_block = render_save_json(state['root']).encode('utf-8')
    out = state['js'].render({state['block']: raw_block})
    # Verify readback
    check_qty = next((h['qty'] for h in read(out)['characters'][who]['healing'] if h['id'] == item_id), -1)
    if check_qty != q_int * len(matches):
        raise GiverError('Healing quantity readback verification failed.')
    return out, {'who': who, 'item': item_id, 'label': h_entry['label'], 'qty': q_int}


def add_with_mods(data, who, spec_hex, choices):
    """Add a missing weapon and immediately fit the chosen per-slot mods in one atomic pass."""
    out, add_info = apply(data, who, [spec_hex])
    if choices:
        out, mod_info = change_weapon_mods(out, who, spec_hex, choices)
    else:
        mod_info = {'swapped': 0, 'appended': 0}
    return out, {'who': who, 'spec': hx(_norm_u32(spec_hex)), 'added': add_info['added'], 'swapped': mod_info['swapped'], 'appended': mod_info['appended']}
