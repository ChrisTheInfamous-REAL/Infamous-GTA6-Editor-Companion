"""Unlock & select Jason and Lucia's story safehouses (ownership + interior estate access).

For each safehouse, two save structures control whether you own it AND can actually enter the interior
(map blip, door entry, bed, wardrobe, shower):
  1. Ownership in SEC_INV (0xd3f59a5e) property_storage (0xbad2e902), granted cleanly through
     garage.apply({'experimental': True, 'properties': {'give': [...], 'giveStory': [...]}}).
  2. Estate / Interior Access flag ($0x67d26872: 0 -> 1) in SEC_ESTATE (0xe576e2f2, list $0xb75e2e50).
"""
import featurelib as fl
import money

FEATURE = 'safehouses'

SEC_INV = 0xd3f59a5e
PROPERTY_STORAGE = money.joaat('property_storage')  # 0xbad2e902

SEC_ESTATE = 0xe576e2f2
K_ELIST = '$0xb75e2e50'
K_EKEY, K_EFLAG = '$key', '$0x67d26872'

SEC_BLIPS = 0x940e954d
K_BLIST = '$0x78807d00'

SAFEHOUSES = (
    {
        'id': 'keys_house',
        'label': "Jason's House (Key Lento)",
        'owner': 'Jason',
        'prop': 0x85e736e9,      # property_jason_safehouse
        'estate': 0x4fdf20e8,    # "Jason's House"
        'note': 'Unlocks property ownership, parking & green map icon (door/interior stays tied to story chapter).',
    },
    {
        'id': 'gellhorn_motel',
        'label': 'Starlet Motel (Port Gellhorn)',
        'owner': 'Jason & Lucia',
        'prop': 0x2bfc1c7d,      # property_motel_portgellhorn
        'estate': 0x25dab739,    # "Starlet Motel"
        'note': 'Unlocks motel ownership, parking & green map icon (door/interior stays tied to story chapter).',
    },
    {
        'id': 'bayside_apt',
        'label': 'Bayside Apartments, 201',
        'owner': 'Jason & Lucia',
        'prop': 0x3bbf01dd,      # property_apartment_bayside
        'estate': 0x33d5374f,    # "Bayside Apartments, 201"
        'note': 'Unlocks Bayside apartment ownership, parking & green map icon (door/interior stays tied to story chapter).',
    },
    {
        'id': 'y_hotel',
        'label': 'Pegassi Residences (Y Hotel)',
        'owner': 'Jason & Lucia',
        'prop': 0x5c9c70e7,      # story safehouse #4
        'estate': 0x23901020,    # "Pegassi Residences"
        'note': 'Unlocks Pegassi Residences ownership, parking & green map icon (door/interior stays tied to story chapter).',
    },
    {
        'id': 'bil_penthouse',
        'label': 'Billionaire Penthouse',
        'owner': 'Jason & Lucia',
        'prop': 0x01c675fb,      # property_bil_penthouse
        'estate': None,          # property + dual garage; estate row handled by story/property ownership
        'note': 'Unlocks Billionaire Penthouse ownership + its 2 garage containers.',
    },
)
BY_ID = {s['id']: s for s in SAFEHOUSES}


def _owns_property(b, prop_hash):
    try:
        inv = fl.Save(b).text(SEC_INV)
    except Exception:
        return False
    return any(form in inv for form in (b'%d' % prop_hash, b'%d' % (prop_hash - (1 << 32))))


def _estate_rows(t):
    """Map estate_hash -> (flag_int, (vs, ve)) for all rows in SEC_ESTATE $0xb75e2e50."""
    out = {}
    try:
        lst, _ = fl.walk(t, fl.CODE, fl.key(SEC_ESTATE), K_ELIST)
    except Exception:
        return out
    for es, _ee in fl.elements(t, lst):
        members = {k: (vs, ve) for k, vs, ve in fl.members(t, es)}
        if K_EKEY not in members or K_EFLAG not in members:
            continue
        ks, ke = members[K_EKEY]
        raw_k = t[ks:ke].strip(b'"')
        if not raw_k.startswith(b'0x'):
            continue
        try:
            kh = int(raw_k, 16)
        except ValueError:
            continue
        vs, ve = members[K_EFLAG]
        tok = t[vs:ve]
        if tok in (b'0', b'1'):
            out[kh] = (int(tok), (vs, ve))
    return out


def _blip_set(t):
    """Return set of int hashes present in SEC_BLIPS (0x940e954d) $0x78807d00."""
    out = set()
    try:
        lst, _ = fl.walk(t, fl.CODE, fl.key(SEC_BLIPS), K_BLIST)
    except Exception:
        return out
    for es, _ee in fl.elements(t, lst):
        for k, vs, ve in fl.members(t, es):
            if k == '$data':
                raw_k = t[vs:ve].strip(b'"')
                if raw_k.startswith(b'0x'):
                    try:
                        out.add(int(raw_k, 16))
                    except ValueError:
                        pass
    return out


def _patch_blips(t, want_flag):
    """Add or remove {"$data":"0x<estate>"} entries in SEC_BLIPS $0x78807d00."""
    try:
        lst, lend = fl.walk(t, fl.CODE, fl.key(SEC_BLIPS), K_BLIST)
    except Exception:
        return t, False
    elems = list(fl.elements(t, lst))
    existing = {}
    for idx, (es, ee) in enumerate(elems):
        for k, vs, ve in fl.members(t, es):
            if k == '$data':
                raw_k = t[vs:ve].strip(b'"')
                if raw_k.startswith(b'0x'):
                    try:
                        existing[int(raw_k, 16)] = (idx, es, ee)
                    except ValueError:
                        pass
    # Build new element byte slices preserving exact game format
    kept = []
    changed = False
    for idx, (es, ee) in enumerate(elems):
        drop = False
        for eh, (target, _lbl) in want_flag.items():
            if target == 0 and eh in existing and existing[eh][0] == idx:
                drop = True
                changed = True
                break
        if not drop:
            kept.append(t[es:ee])
    for eh, (target, _lbl) in want_flag.items():
        if target == 1 and eh not in existing:
            kept.append(('{"$data":"0x%08x"}' % eh).encode('ascii'))
            changed = True
    if not changed:
        return t, False
    new_arr = b'[' + b','.join(kept) + b']'
    return fl.splice(t, lst, lend, new_arr), True


def read(b):
    s = fl.Save(b)
    try:
        rows = _estate_rows(s.text(SEC_ESTATE))
    except Exception:
        rows = {}
    try:
        blips = _blip_set(s.text(SEC_BLIPS))
    except Exception:
        blips = None
    items = []
    for sh in SAFEHOUSES:
        owned = _owns_property(b, sh['prop'])
        eh = sh['estate']
        estate_on = (rows[eh][0] == 1) if (eh is not None and eh in rows) else None
        blip_on = (eh in blips) if (eh is not None and blips is not None) else None
        active = bool(owned and (estate_on is None or estate_on) and (blip_on is None or blip_on))
        items.append({
            'id': sh['id'],
            'label': sh['label'],
            'owner': sh['owner'],
            'prop': '%08x' % sh['prop'],
            'estate': ('%08x' % eh) if eh is not None else None,
            'owned': owned,
            'estateOn': estate_on,
            'blipOn': blip_on,
            'active': active,
            'note': sh['note'],
        })
    return {
        'safehouses': items,
        'allUnlocked': all(x['active'] for x in items),
        'unlockedCount': sum(1 for x in items if x['active']),
    }


def apply(b, choice):
    if not choice or not isinstance(choice, dict):
        return b, []
    enable_ids = []
    disable_ids = []
    if choice.get('unlockAll'):
        enable_ids = [sh['id'] for sh in SAFEHOUSES]
    else:
        for sid in (choice.get('enable') or ()):
            if sid in BY_ID and sid not in enable_ids:
                enable_ids.append(sid)
        for sid in (choice.get('disable') or ()):
            if sid in BY_ID and sid not in enable_ids and sid not in disable_ids:
                disable_ids.append(sid)
    if not enable_ids and not disable_ids:
        return b, []

    log = []
    # 1. Grant ownership for any enabled safehouse not yet owned in property_storage
    to_give = []
    for sid in enable_ids:
        sh = BY_ID[sid]
        if not _owns_property(b, sh['prop']):
            to_give.append('%08x' % sh['prop'])
    if to_give:
        import garage
        b, glog = garage.apply(b, {
            'experimental': True,
            'properties': {'give': to_give, 'ledger': False},
        })
        log.extend(glog)

    # 2. Flip estate interior-access flags ($0x67d26872) in SEC_ESTATE (0xe576e2f2)
    want_flag = {}
    for sid in enable_ids:
        if BY_ID[sid]['estate'] is not None:
            want_flag[BY_ID[sid]['estate']] = (1, BY_ID[sid]['label'])
    for sid in disable_ids:
        if BY_ID[sid]['estate'] is not None:
            want_flag[BY_ID[sid]['estate']] = (0, BY_ID[sid]['label'])

    if want_flag:
        s = fl.Save(b)
        dirty = False
        changed_labels = []
        try:
            t = s.text(SEC_ESTATE)
        except Exception:
            t = None
        if t is not None:
            rows = _estate_rows(t)
            edits = []
            for eh, (target, lbl) in want_flag.items():
                if eh in rows and rows[eh][0] != target:
                    vs, ve = rows[eh][1]
                    edits.append((vs, ve, b'1' if target else b'0'))
                    changed_labels.append((lbl, target))
            if edits:
                for vs, ve, repl in sorted(edits, key=lambda x: x[0], reverse=True):
                    t = fl.splice(t, vs, ve, repl)
                s.set_text(SEC_ESTATE, t)
                dirty = True
        # 3. Update active safehouse map-blip / discovery list ($0x78807d00) in SEC_BLIPS (0x940e954d)
        try:
            tb = s.text(SEC_BLIPS)
        except Exception:
            tb = None
        if tb is not None:
            tb2, blip_changed = _patch_blips(tb, want_flag)
            if blip_changed:
                s.set_text(SEC_BLIPS, tb2)
                dirty = True
                seen_lbl = {l for l, _ in changed_labels}
                for _eh, (target, lbl) in want_flag.items():
                    if lbl not in seen_lbl:
                        changed_labels.append((lbl, target))
        if dirty:
            b = s.build()
            for lbl, target in changed_labels:
                log.append({
                    'what': 'safehouse',
                    'label': f"{lbl}: {'unlocked + interior & map blip enabled' if target else 'estate & map blip deactivated'}",
                })
    return b, log
