# InfamousGTA6 Editor — Story Game Modes (adapted from Astra XO / JazzBuzz, GPL-3.0).
"""One-click Story Game Modes for GTA VI PS5 story saves.

  tank       Unstoppable (Experimental): 250 HP, full armour & vest, all 4 growth bars 100, top strength/cardio/Focus
             (Jason strength 3 to avoid the PS5 level-4 bug), Focus meter full, combat skills 99, Adrenaline & Zombix
             maxed, and 6 combat cheats unlocked.
  survivor   Survivor: $100 checking/cash, $0 savings, new-game starting bars, levels 0, no vest, 50 HP at 21:30.
  godfather  Godfather: max checking & savings, Professional criminal profile, Hot Together relationship, all
             purchasable garages, 12:00 noon.
  hunted     Hunted (Experimental): escalates every gang the save knows in Enterprises.GangsData (EscalationTargets = 3,
             EscalationTimestamp = save clock, EscalationSource = gang compound) so every gang wants revenge.
"""
import json

import challenges
import consumables
import featurelib as fl
import garage
import growth
import levels
import money
import player
import world

WHO = ('lucia', 'jason')
TOP_BARS = {'health': 100, 'stamina': 100, 'melee': 100, 'focus': 100}
NEW_GAME_BARS = {
    'lucia': {'health': 65, 'stamina': 65, 'melee': 75, 'focus': 50},
    'jason': {'health': 85, 'stamina': 60, 'melee': 75, 'focus': 55},
}
POCKETS = ['%08x' % fl.joaat(x) for x in ('consumable_pocket_bullshark_001', 'consumable_pocket_pills_001')]
CHEATS = ['aa4633e9', '9dee5781', '3adb11e6', '813bb5b8', 'c8ebd173', '19129ec4']
GANGS, SPAWN = 0xdee848ca, 0xec2a7ce9
# Compound EscalationSource hashes observed in game-written saves when a raid wakes a gang
REASON = {
    0x4bb8431d: 0x0199cf00, 0x6ffb4018: 0x2163727e, 0xb94fc338: 0xc41c3def,
    0x9386ea4c: 0x8e304ce4, 0x15ec0179: 0x3953cce8, 0x7f850cc4: 0x96c8a5c5,
    0x3a6b47cb: 0x9571600d, 0x0f9c45d3: 0xcbc14f15, 0x0869eb84: 0xdfbba237,
}

MODE_META = (
    {'id': 'tank', 'label': 'Unstoppable (Tank)', 'experimental': True,
     'desc': '250 HP, full armour & vest, bars 100, top levels (Jason Str 3), skills 99, full Adrenaline/Zombix & 6 combat cheats.'},
    {'id': 'survivor', 'label': 'Survivor', 'experimental': False,
     'desc': '$100 checking/cash, $0 savings, new-game bars, levels 0, no vest, 50 HP at 21:30 night.'},
    {'id': 'godfather', 'label': 'Godfather', 'experimental': False,
     'desc': 'Max bank, Professional criminal profile, Hot Together relationship, all buyable garages, 12:00 noon.'},
    {'id': 'hunted', 'label': 'Hunted (All Gangs Revenge)', 'experimental': True,
     'desc': 'Escalates every known gang in Enterprises.GangsData (targets=3, live timestamp) so every gang hunts you.'},
)
MODE_IDS = {m['id'] for m in MODE_META}
EXPERIMENTAL_MODES = {m['id'] for m in MODE_META if m['experimental']}


def _set_money(b, targets):
    """targets: {'checking': int|'max', 'savings': int|'max', 'cash': int|'max'}"""
    scan = money.scan(b)
    changes = []
    for item in scan.get('items') or []:
        k = item.get('kind')
        if k == 'bank' and 'checking' in targets:
            to = item['max'] if targets['checking'] == 'max' else targets['checking']
        elif k == 'savings' and 'savings' in targets:
            to = item['max'] if targets['savings'] == 'max' else targets['savings']
        elif k == 'cash' and 'cash' in targets:
            to = item['max'] if targets['cash'] == 'max' else targets['cash']
        else:
            continue
        if to != item['value']:
            changes.append({'kind': k, 'inv': item['inv'], 'idx': item['idx'],
                            'value': item['value'], 'newValue': to})
    return money.patch(b, changes)[0] if changes else b


def _set_vest(b, on):
    edit = {}
    for c in player.read(b).get('characters') or []:
        v = c.get('vest') or {}
        if on and v.get('state') == 'can_add':
            edit[c['key']] = {'vest': True}
        elif not on and v.get('canRemove'):
            edit[c['key']] = {'removeVest': True}
    return player.apply(b, edit)[0] if edit else b


def _set_profile_pro(b):
    edit = {}
    for c in player.read(b).get('characters') or []:
        prof = c.get('profile') or {}
        if prof.get('current') != 'professional':
            edit[c['key']] = {'profile': 'professional'}
    return player.apply(b, edit)[0] if edit else b


def _set_relationship_hot(b):
    r = (player.read(b).get('relationship') or {})
    if r.get('canEdit') and r.get('max') is not None and (r.get('value') or 0) < r['max']:
        return player.apply(b, {'relationship': r['max']})[0]
    return b


def _give_garages(b):
    try:
        g = garage.read(b)
    except Exception:
        return b
    props = g.get('properties') or []
    give = [p['id'] for p in props if not p.get('owned') and p.get('canGive')]
    if not give:
        return b
    return garage.apply(b, {'properties': {'give': give}})[0]


def revenge(b):
    """Return ({gang_hex: (targets, at, reason)}, game_time_seconds) for all discovered gangs."""
    s = fl.Save(b)
    now = json.loads(s.text(SPAWN))['$0x24d043f2']['$0xec2a7ce9']['$0x45a134ec']['$0xdee94c27']['$0x98775f68']
    rows = json.loads(s.text(GANGS))[fl.CODE]['$0xdee848ca'][fl.key('GangsData')]
    known = {
        '%08x' % (g[fl.key('Id')] & 0xffffffff): (
            g['$0xb3d8cbee'], g['$0xd483411d'], g['$0xac9c1132'] & 0xffffffff
        )
        for g in rows if g.get('$0xbbedf3bc') is True
    }
    return known, now


def _hunted(b):
    s = fl.Save(b)
    known, now = revenge(b)
    if not known:
        raise world.WorldError('bad_mode')
    t = s.text(GANGS)
    at, _ = fl.walk(t, fl.CODE, '$0xdee848ca', fl.key('GangsData'))
    edits = []
    for es, _ in fl.elements(t, at):
        m = {k: (vs, ve) for k, vs, ve in fl.members(t, es)}
        gid = '%08x' % (int(t[slice(*m[fl.key('Id')])]) & 0xffffffff)
        if gid in known:
            new = {
                '$0xb3d8cbee': 3,
                '$0xd483411d': now,
                '$0xac9c1132': known[gid][2] or REASON.get(int(gid, 16), 0),
            }
            edits += [(m[k], b'%d' % v) for k, v in new.items()]
    for (vs, ve), new in sorted(edits, reverse=True):
        t = t[:vs] + new + t[ve:]
    s.set_text(GANGS, t)
    out = s.build()
    after, _ = revenge(out)
    if any(v[0] != 3 or v[1] != now for v in after.values()):
        raise world.WorldError('verify_failed')
    return out


def _lv(muscle_l, muscle_j, rest):
    return {
        'lucia': {'muscle': muscle_l, 'cardio': rest, 'focus': rest},
        'jason': {'muscle': muscle_j, 'cardio': rest, 'focus': rest},
    }


def read(b):
    """Describe available Story Game Modes and known gang count for Hunted."""
    try:
        known, _ = revenge(b)
        gang_count = len(known)
    except Exception:
        gang_count = 0
    return {
        'modes': [dict(m, available=(gang_count > 0 if m['id'] == 'hunted' else True)) for m in MODE_META],
        'knownGangs': gang_count,
    }


def apply(b, choice):
    """choice: 'tank'|'survivor'|'godfather'|'hunted' or {'mode': id, 'experimental': bool}"""
    if isinstance(choice, str):
        mode, exp = choice, False
    elif isinstance(choice, dict):
        mode = choice.get('mode')
        exp = bool(choice.get('experimental'))
    else:
        raise world.WorldError('bad_mode')
    if mode not in MODE_IDS:
        raise world.WorldError('bad_mode')
    if mode in EXPERIMENTAL_MODES and not exp:
        raise world.WorldError('experimental_required')

    steps_map = {
        'tank': [
            ('health & armour', lambda x: world.apply(x, {'health': 250.0, 'armour': 'full'})[0]),
            ('ballistic vest', lambda x: _set_vest(x, True)),
            ('growth bars 100', lambda x: growth.apply(x, {'lucia': TOP_BARS, 'jason': TOP_BARS})[0]),
            ('top levels', lambda x: levels.apply(x, _lv(4, 3, 3))[0]),
            ('focus & skills 99', lambda x: player.apply(x, {w: {'meter': 'full', 'skills': 99} for w in WHO})[0]),
            ('max pockets', lambda x: consumables.apply(x, {w: POCKETS for w in WHO})[0]),
            ('combat cheats', lambda x: challenges.apply_cheats(x, {'cheats': CHEATS, 'story_flag': True})[0]),
        ],
        'survivor': [
            ('low money', lambda x: _set_money(x, {'checking': 100, 'cash': 100, 'savings': 0})),
            ('starter bars', lambda x: growth.apply(x, NEW_GAME_BARS)[0]),
            ('levels 0', lambda x: levels.apply(x, _lv(0, 0, 0))[0]),
            ('remove vest', lambda x: _set_vest(x, False)),
            ('50 HP & 21:30', lambda x: world.apply(x, {'health': 50.0, 'time': {'hour': 21, 'minute': 30}})[0]),
        ],
        'godfather': [
            ('max bank', lambda x: _set_money(x, {'checking': 'max', 'savings': 'max'})),
            ('professional profile', _set_profile_pro),
            ('hot together', _set_relationship_hot),
            ('buyable garages', _give_garages),
            ('12:00 noon', lambda x: world.apply(x, {'time': {'hour': 12, 'minute': 0}})[0]),
        ],
        'hunted': [
            ('escalate all gangs', _hunted),
        ],
    }

    out = b
    applied, skipped = [], []
    for label, fn in steps_map[mode]:
        try:
            nxt = fn(out)
            if nxt != out:
                applied.append(label)
                out = nxt
        except Exception:
            skipped.append(label)
    if out == b:
        return b, [{'what': 'world', 'label': 'Game mode: ' + mode, 'from': 'unchanged', 'to': 'already set'}]
    meta = next(m for m in MODE_META if m['id'] == mode)
    return out, [{'what': 'world', 'label': 'Game mode: ' + meta['label'],
                  'from': 'standard', 'to': ', '.join(applied)}]
