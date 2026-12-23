# InfamousGTA6 Editor — Per-Weapon Attachment Fitter & Cross-Weapon Mag/Part Merger.
"""Fit native or cross-weapon attachments, magazines, triggers (e.g. Full Auto), muzzles, optics,
barrels, accessories, camos and finishes directly onto any owned weapon's active kit.

How GTA VI stores weapon attachments (inventory section d3f59a5e):
  * Owned weapon row in WeaponsList (list 2) -> has 64-bit guid.
  * Active Kit row in MainList (list 1) with ParentGuid = weapon guid -> has 64-bit kit guid.
  * Attachment rows in MainList (list 1) with ParentGuid = kit guid, ItemId = part hash,
    SlotId = slot hash, Quantities = 1, EquippedFlags = true/false.

For cross-weapon merges (e.g. fitting a Combat MG large magazine onto a standard Klose K17):
  * slotMode='target' automatically resolves the target gun's own slot for that category
    (e.g. K17's magazine slot 0xd1a2baf4), un-equips the previous part in that slot, and
    appends & equips the donor attachment right in that slot.
  * slotMode='donor' keeps the donor's own native slot hash (ideal for adding a new slot
    like K17 MCD's Full Auto switch 0x73e9e610 / slot 0xf516f908 onto a standard K17).
  * slotMode='<8hex>' targets an explicit slot hash on the gun.
"""
import re

import featurelib as fl
import guns
import itemcatalog
import money
import weaponmodnames

SEC = guns.SEC
M32 = fl.M32
F = guns.F
NTH = guns.NTH

PART_KINDS = {'attachment', 'camo', 'finish'}
ITEMS_BY_ID = {int(e['id'], 16): e for e in itemcatalog.ITEMS}
GUN_NAMES = {
    e['id']: (e.get('t') or e.get('n') or e['id'])
    for e in itemcatalog.ITEMS if e.get('k') == 'weapon'
}

CAT_RULES = (
    ('mag', re.compile(r'(_mag_|_clip_|drum|magazine|extended_mag|box_mag)', re.I)),
    ('trigger', re.compile(r'(_trigger_|full\s*auto|auto_switch|burst|sear)', re.I)),
    ('muzzle', re.compile(r'(_muzzle_|suppressor|silencer|compensator|brake|choke|flash_hider)', re.I)),
    ('sight', re.compile(r'(_sight_|_scope_|_optic_|holo|red_dot|dot_|reflex|iron_sight)', re.I)),
    ('barrel', re.compile(r'(_barrel_|heavy_barrel|long_barrel|short_barrel)', re.I)),
    ('accs', re.compile(r'(_accs_|_grip_|flash|laser|light|foregrip|bipod|rail|underbarrel)', re.I)),
    ('slide', re.compile(r'(_slide_|_receiver_|_bolt_)', re.I)),
    ('frame', re.compile(r'(_frame_|_stock_|_body_|_chassis_)', re.I)),
)


def _categorize(entry):
    k = entry.get('k')
    if k in ('camo', 'finish'):
        return 'finish'
    xw_nm, xw_lbl = weaponmodnames.PART_NAMES.get(entry['id'].lower(), ('', ''))
    hay = ' '.join(x for x in (entry.get('n'), entry.get('t'), xw_nm, xw_lbl) if x)
    for cat, rx in CAT_RULES:
        if rx.search(hay):
            return cat
    return 'other'


def _pretty_label(entry):
    title = (entry.get('t') or '').strip()
    name = (entry.get('n') or '').strip()
    xw_nm, xw_lbl = weaponmodnames.PART_NAMES.get(entry['id'].lower(), ('', ''))
    if title:
        return title
    if xw_lbl:
        return xw_lbl
    raw_nm = name or xw_nm
    if raw_nm:
        # weaponmod_heavy_combatmg_mag_large_01 -> Combatmg Mag Large 01
        s = re.sub(r'^weapon(?:mod|kit|deco)_', '', raw_nm)
        s = re.sub(r'^(pistol|revolver|smg|shotgun|autorifle|tacrifle|rifle|sniper|heavy|launched|melee)_', '', s)
        return s.replace('_', ' ').title()
    return 'Part 0x' + entry['id']


def _catalog():
    out = []
    for e in itemcatalog.ITEMS:
        if e.get('k') not in PART_KINDS:
            continue
        donor_guns = e.get('g') or []
        donor_names = [GUN_NAMES.get(g, g) for g in donor_guns[:2]]
        out.append({
            'id': e['id'],
            'slot': e['s'],
            'slotLabel': weaponmodnames.SLOT_NAMES.get((e.get('s') or '').lower(), ''),
            'kind': e['k'],
            'cat': _categorize(e),
            'name': e.get('n') or weaponmodnames.PART_NAMES.get(e['id'].lower(), ('', ''))[0] or '',
            'label': _pretty_label(e),
            'guns': donor_guns,
            'donorLabel': ' / '.join(donor_names) if donor_names else 'Universal',
        })
    # Sort magazines & named parts first for fast browsing
    cat_order = {'mag': 0, 'trigger': 1, 'muzzle': 2, 'sight': 3, 'barrel': 4, 'accs': 5, 'slide': 6, 'frame': 7, 'finish': 8, 'other': 9}
    out.sort(key=lambda x: (cat_order.get(x['cat'], 9), 0 if x['name'] or not x['label'].startswith('Part 0x') else 1, x['label'].lower()))
    return out


CATALOG = _catalog()
CATALOG_BY_ID = {int(c['id'], 16): c for c in CATALOG}


def _active_kit(view, inv, gun_guid, gun_hex=None):
    """Find the weapon's moddable kit in MainList: prefer the base kit (from itemcatalog.GUNS or the kit
    holding the most parts) so attachments never get buried on a parts-less edition/reward skin."""
    by_parent = {}
    for row in view['rows']:
        by_parent.setdefault(row['parent_guid'], []).append(row)
    flags = guns._column(inv[money.K_MAIN][F], True)
    kits = [r for r in by_parent.get(gun_guid, ()) if r['list'] == 1]
    if not kits:
        return None, [], [], by_parent, flags
    base_kit_id = None
    if gun_hex and gun_hex in itemcatalog.GUNS and itemcatalog.GUNS[gun_hex].get('kit'):
        try:
            base_kit_id = int(itemcatalog.GUNS[gun_hex]['kit'], 16)
        except ValueError:
            base_kit_id = None
    def kit_rank(k):
        n_parts = sum(1 for r in by_parent.get(k['guid'], ()) if r['list'] == 1)
        is_base = 1 if (base_kit_id is not None and k['item'] == base_kit_id) else 0
        is_eq = 1 if flags[k['pos']] else 0
        return (1 if n_parts > 0 else 0, is_base, n_parts, is_eq)
    kit = max(kits, key=kit_rank)
    parts = [r for r in by_parent.get(kit['guid'], ()) if r['list'] == 1]
    return kit, parts, kits, by_parent, flags


def read(b):
    """Read each character's owned weapons' fitted attachments & slot map, plus the full attachment catalog."""
    s = fl.Save(b)
    t = s.text(SEC)
    _, invs = guns._inventories(t)
    chars = {}
    for who, nth in NTH.items():
        inv = invs[nth]
        try:
            view = guns._view(inv, who)
        except Exception:
            chars[who] = {}
            continue
        w_map = {}
        for row in view['rows']:
            if row['list'] != 3:
                continue
            gid_hex = '%08x' % row['item']
            kit, parts, _, _, flags = _active_kit(view, inv, row['guid'], gid_hex)
            fitted = []
            slot_by_cat = {}
            slots_seen = {}
            for p in parts:
                pe = CATALOG_BY_ID.get(p['item'])
                cat = pe['cat'] if pe else 'other'
                sl_hex = '%08x' % p['slot']
                eq = bool(flags[p['pos']])
                p_hex = '%08x' % p['item']
                xw_nm, xw_lbl = weaponmodnames.PART_NAMES.get(p_hex, ('', ''))
                lbl = pe['label'] if pe else (xw_lbl or (re.sub(r'^weapon(?:mod|kit|deco)_', '', xw_nm).replace('_', ' ').title() if xw_nm else ('Part 0x' + p_hex)))
                if cat != 'other' and (cat not in slot_by_cat or eq):
                    slot_by_cat[cat] = sl_hex
                if sl_hex not in slots_seen or (cat != 'other' and slots_seen[sl_hex] == 'other'):
                    slots_seen[sl_hex] = cat
                if eq:
                    fitted.append({
                        'id': '%08x' % p['item'],
                        'slot': sl_hex,
                        'cat': cat,
                        'label': lbl,
                        'name': pe['name'] if pe else '',
                    })
            w_map[gid_hex] = {
                'hasKit': kit is not None,
                'kitId': ('%08x' % kit['item']) if kit else None,
                'fitted': fitted,
                'partCount': len(parts),
                'slotByCat': slot_by_cat,
                'slots': [{'slot': sl, 'cat': ct, 'label': weaponmodnames.SLOT_NAMES.get(sl.lower(), '')} for sl, ct in slots_seen.items()],
            }
        chars[who] = w_map
    return {'characters': chars, 'catalog': CATALOG}


def _parse_hex32(val):
    if isinstance(val, int):
        return val & M32
    if isinstance(val, str):
        s = val.strip().lower()
        if s.startswith('0x'):
            s = s[2:]
        if len(s) == 8 and all(c in '0123456789abcdef' for c in s):
            return int(s, 16)
    raise fl.FeatureError('bad_request')


def apply(b, mods):
    """Apply attachment / cross-weapon merge edits.

    mods: list of {
      'who': 'lucia'|'jason',
      'gun': '<8hex>',
      'item': '<8hex>',
      'slotMode': 'target' | 'donor' | '<8hex>',   (default 'target')
      'experimental': bool
    }
    """
    if not mods:
        return b, []
    if not isinstance(mods, list):
        raise fl.FeatureError('bad_request')

    s = fl.Save(b)
    t = s.text(SEC)
    t2 = t
    log = []
    flipped = {}  # {who: {guid: new_bool}} for guns.check_kept strict verification

    for req in mods:
        if not isinstance(req, dict):
            raise fl.FeatureError('bad_request')
        who = req.get('who')
        if who not in NTH:
            raise fl.FeatureError('bad_request')
        nth = NTH[who]
        gun_id = _parse_hex32(req.get('gun'))
        gun_hex = '%08x' % gun_id
        part_id = _parse_hex32(req.get('item'))
        part_hex = '%08x' % part_id
        slot_mode = str(req.get('slotMode') or 'target').strip().lower()
        exp = bool(req.get('experimental'))

        cat_entry = CATALOG_BY_ID.get(part_id)
        is_native = bool(cat_entry and gun_hex in (cat_entry.get('guns') or ()))
        if not is_native and not exp:
            raise fl.FeatureError('experimental_required', 'Cross-weapon attachment requires Experimental enabled')

        _, invs = guns._inventories(t2)
        inv = invs[nth]
        view = guns._view(inv, who)
        gun_rows = [r for r in view['rows'] if r['list'] == 3 and r['item'] == gun_id]
        if not gun_rows:
            raise fl.FeatureError('gun_not_owned', gun_hex)
        gun_row = gun_rows[0]

        kit, parts, all_kits, _, flags = _active_kit(view, inv, gun_row['guid'], gun_hex)
        if kit is None:
            # If the weapon has no kit yet, check if itemcatalog.GUNS has a base kit we can create
            g_recipe = itemcatalog.GUNS.get(gun_hex)
            if g_recipe and g_recipe.get('kit'):
                kit_item = _parse_hex32(g_recipe['kit'])
                kit_slot = _parse_hex32(g_recipe.get('kit_slot') or 'be0ca251')
                batch = money.RowBatch(t2, nth)
                batch.add_row(batch.parent_index(gun_row['guid']), kit_item, kit_slot, 1, equipped=True)
                t2 = batch.flush()
                _, invs = guns._inventories(t2)
                inv = invs[nth]
                view = guns._view(inv, who)
                kit, parts, all_kits, _, flags = _active_kit(view, inv, gun_row['guid'], gun_hex)
            elif exp:
                # Standalone kit-less weapon: attach directly under the weapon's GUID
                kit = gun_row
            else:
                raise fl.FeatureError('no_base_kit', gun_hex)
        elif kit['list'] == 1 and not flags[kit['pos']]:
            # Ensure the moddable base kit is equipped (and unequip any reward/edition kit in the same slot)
            for k in all_kits:
                if k['pos'] != kit['pos'] and k['slot'] == kit['slot'] and flags[k['pos']]:
                    t2 = money._set(t2, guns._flag_span(t2, nth), k['pos'], 'true', 'false')
                    flipped.setdefault(who, {})[k['guid']] = False
            t2 = money._set(t2, guns._flag_span(t2, nth), kit['pos'], 'false', 'true')
            flipped.setdefault(who, {})[kit['guid']] = True
            _, invs = guns._inventories(t2)
            inv = invs[nth]
            view = guns._view(inv, who)
            kit, parts, all_kits, _, flags = _active_kit(view, inv, gun_row['guid'], gun_hex)

        # Resolve target slot hash
        donor_slot = _parse_hex32(cat_entry['slot']) if cat_entry else None
        part_cat = cat_entry['cat'] if cat_entry else 'other'
        if slot_mode == 'donor':
            if donor_slot is None:
                raise fl.FeatureError('bad_request', 'Need explicit 8-hex slot for unknown part')
            target_slot = donor_slot
        elif slot_mode == 'target':
            # Match target weapon's existing slot for the same category (e.g. mag -> K17's mag slot 0xd1a2baf4)
            target_slot = None
            for p in parts:
                pe = CATALOG_BY_ID.get(p['item'])
                if pe and pe['cat'] == part_cat and part_cat != 'other':
                    target_slot = p['slot']
                    if flags[p['pos']]:
                        break
            if target_slot is None:
                if donor_slot is None:
                    raise fl.FeatureError('bad_request', 'No matching slot on weapon')
                target_slot = donor_slot
        else:
            target_slot = _parse_hex32(slot_mode)

        # Check if exact (part_id, target_slot) already exists under this kit
        existing = [p for p in parts if p['item'] == part_id and p['slot'] == target_slot]
        # Unequip any currently equipped sibling occupying target_slot (other than our target row)
        keep_pos = existing[0]['pos'] if existing else None
        for p in parts:
            if p['slot'] == target_slot and flags[p['pos']] and p['pos'] != keep_pos:
                t2 = money._set(t2, guns._flag_span(t2, nth), p['pos'], 'true', 'false')
                flipped.setdefault(who, {})[p['guid']] = False

        if existing:
            if not flags[keep_pos]:
                t2 = money._set(t2, guns._flag_span(t2, nth), keep_pos, 'false', 'true')
                flipped.setdefault(who, {})[existing[0]['guid']] = True
        else:
            batch = money.RowBatch(t2, nth)
            batch.add_row(batch.parent_index(kit['guid']), part_id, target_slot, 1, equipped=True)
            t2 = batch.flush()

        # Verify inventory integrity after each weapon mod
        _, invs_after = guns._inventories(t2)
        guns._view(invs_after[nth], who)

        gun_lbl = GUN_NAMES.get(gun_hex, gun_hex)
        part_lbl = cat_entry['label'] if cat_entry else ('0x' + part_hex)
        log.append({
            'what': 'weaponMods',
            'label': '%s · %s: fitted %s (slot 0x%08x%s)' % (
                who.capitalize(), gun_lbl, part_lbl, target_slot,
                '' if is_native else ', cross-weapon'
            ),
            'from': 'stock',
            'to': part_lbl,
        })

    s.set_text(SEC, t2)
    return s.build(), log, flipped
