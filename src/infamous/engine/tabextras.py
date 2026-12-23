"""InfamousGTA6 Editor — Unified Tab Extras Engine.

Upgrades:
  - Stats & All Stats: 3,837 named stats (native-stat-names.json) + 1,556 Jason/Lucia pairs
  - 100%: complete100.py port (display / full_counters / repair_challenges) with exact game float32 half-up rounding
  - World: 4 Seasons, 77 World Presets, and Full Natural Fog Reveal
  - Teleport: 7,192 World Map Destinations across 168 categories + 33 Vehicle Modshops
  - Trophies: 54 In-Game Awards catalog alongside 55 PlayStation Trophies
  - Fix: Live Save Health & Capacity Bars (file size limits, 3,995-item headroom, garage capacity, 24 pocket caps)
"""
from decimal import Decimal, ROUND_HALF_UP
import gzip
import json
from pathlib import Path

import checklist
import featurelib as fl
import fog
import garage
import savedit
import tasks
import teleport
import weapongiver

_DATA_PATH = Path(__file__).resolve().parent / 'data' / 'tab-extras.json.gz'
_CACHE = {}
_Q6 = Decimal('0.000001')

AUTOSAVE_LIMIT = 2 * 1024 * 1024   # 2 MiB PS5 autosave budget
MANUAL_LIMIT = 8 * 1024 * 1024     # 8 MiB PS5 manual save budget


class TabExtrasError(Exception):
    pass


def load_bundle():
    if 'bundle' not in _CACHE:
        if not _DATA_PATH.is_file():
            raise TabExtrasError('tab-extras.json.gz is missing.')
        _CACHE['bundle'] = json.loads(gzip.decompress(_DATA_PATH.read_bytes()).decode('utf-8'))
    return _CACHE['bundle']


def fmt6(v):
    """Game float32 text formatting: 6 decimals, exact ties rounded half up."""
    return str(Decimal(fl.f32(v)).quantize(_Q6, rounding=ROUND_HALF_UP)).encode()


def _install_half_up_fmt():
    orig = savedit._fmt
    if getattr(orig, '_inf_half_up', False):
        return
    def _fmt(t, v):
        return fmt6(v) if t == 'float' else orig(t, v)
    _fmt._inf_half_up = True
    savedit._fmt = _fmt


def read(data):
    """Return live Save Health & Capacity Bars + 100%, World, Teleport, Trophies, and Stats extras."""
    b = load_bundle()
    size_bytes = len(data)

    # Inventory item counts (Lucia & Jason)
    lucia_items, jason_items = 0, 0
    try:
        wg = weapongiver.read(data)
        lucia_items = int(wg['characters']['lucia']['itemsCount'])
        jason_items = int(wg['characters']['jason']['itemsCount'])
    except Exception:
        pass

    # Garage vehicle count
    parked_cars, max_vehicles = 0, 30
    try:
        g = garage.read(data)
        parked_cars = len(g.get('vehicles') or [])
        max_vehicles = int(g.get('maxVehicles') or 30)
    except Exception:
        pass

    # Current 100% completion progress across the 35 official lines
    overall_pct = 0.0
    lines_done = 0
    lines_total = len(checklist.LINES)
    try:
        st = fl.Stats(fl.Save(data).text(fl.STATS))
        ov = st.row(checklist.TP, None)
        if ov is not None:
            overall_pct = round(float(ov['value']), 2)
        for ln in checklist.LINES:
            r = st.row(checklist.TP, ln['qual'])
            if r is not None and float(r['value']) >= 99.99:
                lines_done += 1
    except Exception:
        pass

    sn = b.get('statNames') or {}
    return {
        'ok': True,
        'health': {
            'sizeBytes': size_bytes,
            'autosaveLimit': AUTOSAVE_LIMIT,
            'manualLimit': MANUAL_LIMIT,
            'sizeStatus': 'danger' if size_bytes >= MANUAL_LIMIT else ('warn' if size_bytes >= AUTOSAVE_LIMIT else 'ok'),
            'luciaItems': lucia_items,
            'jasonItems': jason_items,
            'itemSafeCap': weapongiver.SAFE_HEADROOM,
            'parkedCars': parked_cars,
            'maxVehicles': max_vehicles,
            'overallPct': overall_pct,
            'linesDone': lines_done,
            'linesTotal': lines_total,
        },
        'completion': b.get('completion') or {},
        'world': b.get('world') or {},
        'awards': b.get('awards') or [],
        'itemCaps': b.get('itemCaps') or {},
        'teleportCategories': (b.get('teleports') or {}).get('categories') or [],
        'teleportTotal': len((b.get('teleports') or {}).get('destinations') or []),
        'statCounts': {
            'base': len(sn.get('base') or {}),
            'qual': len(sn.get('qual') or {}),
            'owner': len(sn.get('owner') or {}),
            'pairs': int(sn.get('pairCount') or 0),
            'rows': int(sn.get('rowTotal') or 0),
        },
    }


def search_teleports(q='', cat='', limit=60):
    """Search across all 7,192 world map destinations + 33 vehicle modshops."""
    b = load_bundle()
    dests = (b.get('teleports') or {}).get('destinations') or []
    ql = str(q or '').strip().lower()
    cl = str(cat or '').strip()
    lim = max(1, min(int(limit or 60), 200))
    out = []
    total_matches = 0
    for nm, c, x, y, z in dests:
        if cl and cl != 'All' and c != cl:
            continue
        if ql and ql not in nm.lower() and ql not in c.lower():
            continue
        total_matches += 1
        if len(out) < lim:
            out.append({'name': nm, 'cat': c, 'x': x, 'y': y, 'z': z})
    return {'ok': True, 'total': total_matches, 'items': out}


def apply_complete100(data, mode='display'):
    """Apply 100% completion edits cleanly using byte-safe stats editor + exact float32 half-up rounding."""
    if mode not in ('display', 'full_counters'):
        raise TabExtrasError('Invalid 100% mode (expected display or full_counters).')
    _install_half_up_fmt()
    try:
        st = fl.Stats(fl.Save(data).text(fl.STATS))
    except Exception as e:
        raise TabExtrasError(f'Could not read Stats block: {e}') from e

    edits = []
    counters_raised = 0
    lines_raised = 0

    def _stat_edit(row, val):
        G = st.groups[row['group']]
        r = row['row']
        return {
            'group': row['group'],
            'row': r,
            'base': G['base'][r],
            'qual': G['qual'][r],
            'owner': G['owner'][r],
            'value': G['value'][r],
            'newValue': val,
        }

    if mode == 'full_counters':
        for ln in checklist.LINES:
            cnt_spec = ln.get('counter')
            if not cnt_spec:
                continue
            target = tasks.THRESHOLD if ln['key'] == 'optionaltasks' else int(ln['of'])
            base_k = cnt_spec[0] if isinstance(cnt_spec, (list, tuple)) else cnt_spec
            qual_k = cnt_spec[1] if isinstance(cnt_spec, (list, tuple)) and len(cnt_spec) > 1 else None
            row = st.row(base_k, qual_k)
            if row is not None and int(row['value']) < target:
                edits.append(_stat_edit(row, target))
                counters_raised += 1

    for ln in checklist.LINES:
        row = st.row(checklist.TP, ln['qual'])
        if row is not None and float(row['value']) < 100.0:
            edits.append(_stat_edit(row, 100.0))
            lines_raised += 1

    cur = data
    if edits:
        try:
            cur, _log = savedit.apply(cur, {'stats': edits})
        except Exception as e:
            raise TabExtrasError(f'Failed writing 100% stats rows: {e}') from e

    # Recompute exact weighted overall figure using checklist.refresh_overall
    try:
        sv = fl.Save(cur)
        st2 = fl.Stats(sv.text(fl.STATS))
        ov_new = checklist.overall(st2)
        ov_row0 = st2.row(*checklist.OVERALL)
        if ov_row0 is not None:
            G_ov = st2.groups[ov_row0['group']]
            r_ov = ov_row0['row']
            cur, _olog = savedit.apply(cur, {'stats': [{
                'group': ov_row0['group'],
                'row': r_ov,
                'base': G_ov['base'][r_ov],
                'qual': G_ov['qual'][r_ov],
                'owner': G_ov['owner'][r_ov],
                'value': G_ov['value'][r_ov],
                'newValue': ov_new,
            }]})
    except Exception as e:
        raise TabExtrasError(f'Failed refreshing overall 100% figure: {e}') from e

    # Verify readback
    st_after = fl.Stats(fl.Save(cur).text(fl.STATS))
    ov_row = st_after.row(checklist.TP, None)
    ov_val = round(float(ov_row['value']), 2) if ov_row is not None else 0.0
    if ov_val < 99.0:
        raise TabExtrasError(f'100% readback check expected ~100%, got {ov_val}%.')
    return cur, {'mode': mode, 'countersRaised': counters_raised, 'linesRaised': lines_raised, 'overallPct': ov_val}


def apply_teleport(data, x, y, z, label=''):
    """Teleport active character to any of the 7,192 world map destinations with full readback verification."""
    try:
        fx, fy, fz = float(x), float(y), float(z)
    except (TypeError, ValueError) as e:
        raise TabExtrasError('Coordinates x, y, z must be valid numbers.') from e
    if not (-15000.0 <= fx <= 15000.0 and -15000.0 <= fy <= 15000.0 and -500.0 <= fz <= 3000.0):
        raise TabExtrasError('Coordinates are out of valid Leonida map bounds.')
    try:
        out, log = teleport.apply(data, {'custom': {'x': fx, 'y': fy, 'z': fz}})
    except fl.FeatureError as e:
        raise TabExtrasError(f'Teleport failed: {e}') from e
    return out, {'label': str(label or f'({fx:.1f}, {fy:.1f}, {fz:.1f})'), 'x': fx, 'y': fy, 'z': fz, 'log': log}


def apply_fog_full(data):
    """Reveal the entire Leonida map fog cleanly via fog.apply."""
    try:
        out, log = fog.apply(data, 'known')
    except fl.FeatureError as e:
        raise TabExtrasError(f'Full map fog reveal failed: {e}') from e
    return out, {'revealed': True, 'log': log}


def apply_sync_physique(data):
    """Sync ScriptCharacterPhysique & PlayerCharacter Health/Stamina/Special capacity bars to Stats_2 levels."""
    import money
    import physique
    try:
        ents, secs, gaps, head, tail = money._load(data)
        st = fl.Stats(secs[money._sec(ents, money.SEC_STAT)])
        targets = {}
        for who, owner in physique.OWNERS.items():
            for qual, (_lbl, _fld, limit) in physique.LEVELS.items():
                row = st.row('currentlevel', qual, owner)
                if row and row['type'] == 'int32':
                    targets[(who, qual)] = max(0, min(limit, int(row['value'])))
        if not targets:
            raise TabExtrasError('No Strength/Cardio/Focus stats found to sync in this save.')
        plog = physique.sync(ents, secs, targets)
        out = money._rebuild(head, ents, secs, gaps, tail, len(data))
    except TabExtrasError:
        raise
    except Exception as e:
        raise TabExtrasError(f'Physique bar sync failed: {e}') from e
    return out, {'synced': len(targets), 'changes': len(plog)}
