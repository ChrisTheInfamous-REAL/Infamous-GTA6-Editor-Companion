"""InfamousGTA6 Editor — Garage Extras Engine.

Adds:
  1. 569 Astraxo Custom Rims catalog + byte-safe rim applier on parked vehicles
  2. 125 Special / Rare / Police / Standout / Site-Pass vehicle build applier
  3. 157 Unseen Garage Vehicles + 280 Named Vehicle Versions catalog with local artwork
  4. 33 Modshop Teleport spots (via battle-tested teleport.apply)
  5. Clean Stolen-Vehicle & Tracker Guard (via garage.apply + garagetracker.apply)
  6. 593 extra vehicle model names + 472 extra vehicle part names
"""
import gzip
import json
from pathlib import Path

import featurelib as fl
import garage
import garagetracker
import teleport

_DATA_PATH = Path(__file__).resolve().parent / 'data' / 'garage-extras.json.gz'
_CACHE = {}
M32 = 0xFFFFFFFF


class GarageExtrasError(Exception):
    pass


def load_bundle():
    if 'bundle' not in _CACHE:
        if not _DATA_PATH.is_file():
            raise GarageExtrasError('garage-extras.json.gz is missing.')
        data = json.loads(gzip.decompress(_DATA_PATH.read_bytes()).decode('utf-8'))
        rim_hashes = {}
        rim_families = {}
        for r in data.get('rims') or []:
            u = int(r['hash'], 16) & M32
            rim_hashes[u] = r
            fam = r.get('family') or 'Other'
            rim_families[fam] = rim_families.get(fam, 0) + 1
        builds_by_id = {b['id']: b for b in (data.get('builds') or [])}
        _CACHE['bundle'] = {
            'raw': data,
            'rim_by_u32': rim_hashes,
            'rim_families': sorted(rim_families.items(), key=lambda kv: (-kv[1], kv[0])),
            'builds_by_id': builds_by_id,
        }
    return _CACHE['bundle']


def _norm_u32(val):
    if isinstance(val, int):
        return val & M32
    s = str(val or '').strip().lower()
    if s.startswith('0x'):
        s = s[2:]
    if not s or len(s) > 8:
        raise ValueError('bad_hex')
    return int(s, 16) & M32


def _find_car_record(s, guid_hex):
    """Find a parked vehicle's Vehicles-section record index and decoded words by its 16-hex GUID."""
    g_clean = str(guid_hex or '').strip().lower()
    if g_clean.startswith('0x'):
        g_clean = g_clean[2:]
    if not g_clean:
        raise GarageExtrasError('Select a parked vehicle first.')
    try:
        g_int = int(g_clean, 16)
    except ValueError as e:
        raise GarageExtrasError('Invalid vehicle GUID.') from e
    t_inv = s.text(garage.SEC_INV)
    v = garage._view(t_inv)
    vt = s.text(garage.SEC_VEH)
    whole = fl.payload(vt, garage.SEC_VEH)
    recs = whole[garage.K_RECORDS]
    if not isinstance(recs, list):
        raise GarageExtrasError('Vehicles section layout is not recognized.')
    mods_map = garage._car_mods(v, recs)
    st = mods_map.get(g_int)
    if not st or st.get('index') is None:
        raise GarageExtrasError('Selected vehicle record was not found in this save.')
    rec_idx = st['index']
    rec = recs[rec_idx]
    raw_bytes = bytes(rec[garage.K_REC_BYTES]['$data'])
    words = garage.record_words(raw_bytes)
    if words is None:
        raise GarageExtrasError('Selected vehicle record has an unsupported binary layout.')
    return vt, whole, recs, rec_idx, tuple(words)


def _commit_record_words(s, vt, whole, recs, rec_idx, new_words):
    """Write updated word list into SEC_VEH using garage._write_record_edits and verify readback."""
    vt2, edited = garage._write_record_edits(vt, recs, [], [], sets=[{'index': rec_idx, 'words': list(new_words)}])
    whole2 = fl.payload(vt2, garage.SEC_VEH)
    if rec_idx not in edited:
        raise GarageExtrasError('Vehicle record did not update.')
    raw2 = bytes(whole2[garage.K_RECORDS][rec_idx][garage.K_REC_BYTES]['$data'])
    if garage.record_words(raw2) != tuple(new_words):
        raise GarageExtrasError('Vehicle record readback verification failed.')
    s.set_text(garage.SEC_VEH, vt2)
    return s.build()


def read(data):
    """Return Garage Extras catalog + active save's parked vehicles, tracker status, and artwork."""
    b = load_bundle()
    raw_bundle = b['raw']
    g = garage.read(data)
    art_map = raw_bundle.get('artByModel') or {}
    model_names = raw_bundle.get('modelNames') or {}
    rim_u32s = b['rim_by_u32']

    s = fl.Save(data)
    try:
        t_inv = s.text(garage.SEC_INV)
        v = garage._view(t_inv)
        recs = fl.payload(s.text(garage.SEC_VEH), garage.SEC_VEH)[garage.K_RECORDS]
        mods_map = garage._car_mods(v, recs)
    except Exception:
        mods_map = {}

    owned = []
    tracked_count = 0
    untag_count = 0
    for car in (g.get('vehicles') or []):
        guid = str(car.get('guid') or '').lower()
        mh = '0x' + str(car.get('model') or '').lower().zfill(8)
        lbl = car.get('label') or model_names.get(mh) or mh
        mkey = str(lbl).lower().replace(' ', '').replace('-', '')
        art = art_map.get(mkey) or art_map.get(str(car.get('specModel') or '').lower()) or ''
        try:
            st = mods_map.get(int(guid, 16)) or {}
        except ValueError:
            st = {}
        words = st.get('words') or ()
        if not words and st.get('index') is not None:
            try:
                raw_b = bytes(recs[st['index']][garage.K_REC_BYTES]['$data'])
                words = garage.record_words(raw_b) or ()
            except Exception:
                words = ()
        cur_rim = next((rim_u32s[w]['label'] for w in words if w in rim_u32s), '')
        if car.get('tracked'):
            tracked_count += 1
        owned.append({
            'guid': guid,
            'model': str(car.get('model') or ''),
            'label': lbl,
            'where': car.get('where') or '',
            'storage': car.get('storage') or '',
            'tracked': bool(car.get('tracked')),
            'trackerEdit': bool(car.get('trackerEdit')),
            'wordCount': len(words),
            'currentRim': cur_rim,
            'art': art,
        })
    untag_count = len((g.get('untag') or {}).get('cars') or []) if isinstance(g.get('untag'), dict) else 0
    try:
        tr_info = garagetracker.read(data)
    except Exception:
        tr_info = {'state': 'unknown'}

    return {
        'ok': True,
        'owned': owned,
        'trackedCount': tracked_count,
        'untagCount': untag_count,
        'trackerState': tr_info.get('state') or 'unknown',
        'rimFamilies': [{'name': k, 'count': c} for k, c in b['rim_families']],
        'rims': raw_bundle.get('rims') or [],
        'builds': raw_bundle.get('builds') or [],
        'unseen': raw_bundle.get('unseen') or [],
        'versions': raw_bundle.get('versions') or [],
        'modshops': raw_bundle.get('modshops') or [],
        'counts': {
            'rims': len(raw_bundle.get('rims') or []),
            'builds': len(raw_bundle.get('builds') or []),
            'unseen': len(raw_bundle.get('unseen') or []),
            'versions': len(raw_bundle.get('versions') or []),
            'modshops': len(raw_bundle.get('modshops') or []),
            'modelNames': len(model_names),
            'partNames': len(raw_bundle.get('partNames') or {}),
        },
    }


def apply_rim(data, guid, rim_hash):
    """Fit any of the 569 Astraxo custom rims onto a parked vehicle cleanly (replacing any previous Astraxo rim)."""
    b = load_bundle()
    try:
        rim_u32 = _norm_u32(rim_hash)
    except ValueError as e:
        raise GarageExtrasError('Invalid rim hash.') from e
    rim = b['rim_by_u32'].get(rim_u32)
    if not rim:
        raise GarageExtrasError('Unknown Astraxo rim hash.')
    if rim_u32 in garage.TRACKER_WORDS:
        raise GarageExtrasError('Refused: tracker word cannot be written as a rim.')

    s = fl.Save(data)
    vt, whole, recs, rec_idx, old_words = _find_car_record(s, guid)
    rim_set = set(b['rim_by_u32'].keys())
    new_words = [w for w in old_words if w not in rim_set]
    new_words.append(rim_u32)
    out = _commit_record_words(s, vt, whole, recs, rec_idx, new_words)
    return out, {'guid': str(guid).lower(), 'rim': rim['hash'], 'label': rim['label'], 'family': rim['family']}


def apply_build(data, guid, build_id):
    """Apply a curated Special / Rare / Police / Standout / Site-Pass build's verified part words onto a parked vehicle."""
    b = load_bundle()
    build = b['builds_by_id'].get(str(build_id or '').strip())
    if not build:
        raise GarageExtrasError('Unknown vehicle build ID.')
    part_u32s = []
    seen = set()
    for p in build.get('parts') or []:
        try:
            u = _norm_u32(p)
        except ValueError:
            continue
        if u in garage.TRACKER_WORDS or u in seen:
            continue
        seen.add(u)
        part_u32s.append(u)
    if not part_u32s:
        raise GarageExtrasError('This build has no verified part list to apply.')

    s = fl.Save(data)
    vt, whole, recs, rec_idx, old_words = _find_car_record(s, guid)
    keep = list(old_words)
    have = set(keep)
    added = 0
    for u in part_u32s:
        if u not in have:
            keep.append(u)
            have.add(u)
            added += 1
    if added == 0:
        raise GarageExtrasError('All parts from this build are already fitted on the selected vehicle.')
    out = _commit_record_words(s, vt, whole, recs, rec_idx, keep)
    return out, {'guid': str(guid).lower(), 'build': build['id'], 'name': build['name'], 'addedParts': added}


def clean_stolen(data):
    """Clean tracked/stolen vehicle flags and red tags across the garage + enable tracker removal if available."""
    g = garage.read(data)
    cur = data
    untracked = 0
    untagged = 0
    tracker_unlocked = False

    to_untrack = [str(c['guid']) for c in (g.get('vehicles') or []) if c.get('tracked') and c.get('trackerEdit')]
    untag_info = g.get('untag') if isinstance(g.get('untag'), dict) else {}
    to_untag = [str(c['guid']) for c in (untag_info.get('cars') or []) if c.get('guid')]

    if to_untrack or to_untag:
        req = {}
        if to_untrack:
            req['untrack'] = to_untrack
        if to_untag:
            req['untag'] = to_untag
        try:
            cur, _log = garage.apply(cur, req)
            untracked = len(to_untrack)
            untagged = len(to_untag)
        except fl.FeatureError as e:
            raise GarageExtrasError(str(e)) from e

    try:
        tr = garagetracker.read(cur)
        if tr.get('state') == 'available':
            cur, _tlog = garagetracker.apply(cur)
            tracker_unlocked = True
    except fl.FeatureError:
        pass

    if untracked == 0 and untagged == 0 and not tracker_unlocked:
        raise GarageExtrasError('No tracked vehicles, red tags, or pending tracker unlocks were found in this save.')
    return cur, {'untracked': untracked, 'untagged': untagged, 'trackerUnlocked': tracker_unlocked}


def teleport_modshop(data, spot_index):
    """Teleport the active character cleanly to any of the 33 GTA VI vehicle modshop coordinates."""
    b = load_bundle()
    spots = b['raw'].get('modshops') or []
    try:
        idx = int(spot_index)
    except (TypeError, ValueError) as e:
        raise GarageExtrasError('Invalid modshop spot index.') from e
    if idx < 0 or idx >= len(spots):
        raise GarageExtrasError('Modshop spot index out of range.')
    sp = spots[idx]
    try:
        out, log = teleport.apply(data, {'custom': {'x': float(sp['x']), 'y': float(sp['y']), 'z': float(sp['z'])}})
    except fl.FeatureError as e:
        raise GarageExtrasError(f'Modshop teleport failed: {e}') from e
    return out, {'index': idx, 'label': sp.get('label') or f'Modshop #{idx + 1}', 'x': sp['x'], 'y': sp['y'], 'z': sp['z'], 'log': log}
