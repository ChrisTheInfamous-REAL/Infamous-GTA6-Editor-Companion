# Save Garage - Copyright (C) 2026 NotHGM - GNU GPL v3 with the additional terms in NOTICE; see LICENSE.
"""Time of day, health and armour.

Time of day lives in three places that the game always keeps equal: the clock in SimpleVariables, a copy of the clock
in Persistence, and ScriptInitialSpawn's LastTimeOfDay (the in-game clock as seconds since 1970). Only the hour, minute
and second change here; the date stays as it is, because moving it would leave the game's timers (cooldowns, expiries)
in the wrong place.

Health is PlayerPed's fHealth for the character the save was made as. The game writes values up to 250 while
fMaxHealth stays 100 (overpowered health), so edits stay within 1..250. Armour is fArmour on each armour part of both
characters' saved outfits, up to that part's fMaxArmour.
"""
import calendar

import featurelib as fl
import jsonedit as je
import money

CODE, SCRIPT = '$0x7a47cb05', '$0x24d043f2'
SIMPLE, PERSIST, SPAWN, PED, LOOKS = 0x765fb4e3, 0x5399d3f4, 0xec2a7ce9, 0xe528fe31, 0x9653b39d
TUT_SEC, SHOP_SEC = 0xf0e30b1d, 0x7459c1a4
TUT_ROOT = '$0x45a134ec'
TUT_ESC_KEY, TUT_ID_KEY, TUT_LVL_KEY = '$0xf5f9b274', '$0xea9ac82e', '$0xff72c0fd'
SHOP_INT_KEY, SHOP_ID_KEY, SHOP_SEEN_KEY = '$0x0328bf05', '$0x94c33bd6', '$0x36671760'
TUTORIAL_TARGETS = {
    '0x3a8ae65c': 2, '0x90ee7a69': 3, '0x787e12da': 3,
    '0x49dfa864': 3, '0x58d2e942': 3, '0xb8674e58': 1,
}
SHOP_INTRO_IDS = {
    '0xfab575e7', '0xa18dfe8c', '0x668b6175', '0x9acba35c',
    '0x7ccf6b5b', '0xb141812b', '0xa12c7e4e', '0x4af2946e', '0xf780caa4',
}
K = {'hour': '$0xc8893d05', 'minute': '$0xfb8c5018', 'second': '$0xae65d6cb', 'day': '$0xdbcb068b', 'month': '$0xbb64a995',
     'year': '$0x9ebbbabf'}
WEATHER_CYCLE, WEATHER_SEASON = '$0x48981adb', '$0xd0186cd3'
# Verified GTA VI 01.002.001 story season & weather cycle pairs + direct weather overrides (joaat hashes of weather names).
WEATHER_PRESETS = (
    ('winter1',    'Winter — Clear & Mild (Ch. 1)',     0x3eac282a, 0xd74c17e3),
    ('spring0',    'Spring — Breezy & Showers (Ch. 2)', 0x6a4fdbc9, 0x011cfbc6),
    ('spring1',    'Spring — Active Weather (Ch. 3)',   0x6a4fdbc9, 0x6f9d6d8a),
    ('summer0',    'Summer — Tropical Storms (Ch. 4)',  0x91f6d955, 0xe402eeea),
    ('autumn0',    'Autumn — Hurricane Season (Ch. 5)', 0x6c51f409, 0xb0f34e0c),
    ('snow',       'Snow (Direct Override)',            fl.joaat('SNOW'),       fl.joaat('SNOW')),
    ('blizzard',   'Blizzard (Heavy Snowstorm)',        fl.joaat('BLIZZARD'),   fl.joaat('BLIZZARD')),
    ('snowlight',  'Snowlight (Light Snow)',            fl.joaat('SNOWLIGHT'),  fl.joaat('SNOWLIGHT')),
    ('xmas',       'Xmas (Full Snow Cover)',            fl.joaat('XMAS'),       fl.joaat('XMAS')),
    ('halloween',  'Halloween (Spooky Atmosphere)',     fl.joaat('HALLOWEEN'),  fl.joaat('HALLOWEEN')),
    ('thunder',    'Thunderstorm',                      fl.joaat('THUNDER'),    fl.joaat('THUNDER')),
    ('rain',       'Rain',                              fl.joaat('RAIN'),       fl.joaat('RAIN')),
    ('foggy',      'Foggy',                             fl.joaat('FOGGY'),      fl.joaat('FOGGY')),
    ('overcast',   'Overcast',                          fl.joaat('OVERCAST'),   fl.joaat('OVERCAST')),
    ('smog',       'Smog',                              fl.joaat('SMOG'),       fl.joaat('SMOG')),
    ('clouds',     'Clouds',                            fl.joaat('CLOUDS'),     fl.joaat('CLOUDS')),
    ('clearing',   'Clearing',                          fl.joaat('CLEARING'),   fl.joaat('CLEARING')),
    ('clear',      'Clear',                             fl.joaat('CLEAR'),      fl.joaat('CLEAR')),
    ('extrasunny', 'Extra Sunny',                       fl.joaat('EXTRASUNNY'), fl.joaat('EXTRASUNNY')),
    ('neutral',    'Neutral',                           fl.joaat('NEUTRAL'),    fl.joaat('NEUTRAL')),
)
WEATHER_BY_ID = {pid: (lbl, sn, cy) for pid, lbl, sn, cy in WEATHER_PRESETS}
WEATHER_BY_PAIR = {(sn, cy): (pid, lbl) for pid, lbl, sn, cy in WEATHER_PRESETS}
SEASON_NAMES = {0x3eac282a: 'Winter', 0x6a4fdbc9: 'Spring', 0x91f6d955: 'Summer', 0x6c51f409: 'Autumn'}
SPAWN_DATA, LAST_TIME = '$0xdee94c27', '$0x98775f68'
HEALTH, MAX_HEALTH = '$0x0834e1d0', '$0x4802abf7'
OUTFITS, ARMOUR_PARTS, ARMOUR, MAX_ARMOUR = '$0x32fe6867', '$0x5e8a4ee1', '$0x45b925e3', '$0x9f8e2fa0'
HEALTH_MAX = 250.0


class WorldError(Exception):
    pass


def _code(h):
    return [CODE, '$0x%08x' % h]


def _spawn():
    return [SCRIPT, '$0x%08x' % SPAWN, '$0x45a134ec', SPAWN_DATA]


def _num(raw):
    return float(raw) if b'.' in raw else int(raw)


def _opt_raw(sec_txt, path):
    try:
        raw = je.get(sec_txt, path)
    except je.PathError:
        return None
    if raw.startswith(b'"') and raw.endswith(b'"'):
        return raw[1:-1].decode('utf-8', 'replace')
    try:
        return _num(raw)
    except ValueError:
        return raw.decode('utf-8', 'replace')


def read(b):
    ents, secs, gaps, head, tail = money._load(b)
    sec = lambda h: secs[money._sec(ents, h)]
    simple = sec(SIMPLE)
    clock = {k: _num(je.get(simple, _code(SIMPLE) + [v])) for k, v in K.items()}
    clock['month'] += 1                                    # the save counts months from 0
    if 1 <= clock['month'] <= 12 and clock['year'] >= 1:
        clock['maxDay'] = calendar.monthrange(clock['year'], clock['month'])[1]
    weather = {}
    wc = _opt_raw(simple, _code(SIMPLE) + [WEATHER_CYCLE])
    ws = _opt_raw(simple, _code(SIMPLE) + [WEATHER_SEASON])
    if wc is not None:
        weather['cycle'] = wc
    if ws is not None:
        weather['season'] = ws
    if isinstance(ws, int) and isinstance(wc, int):
        hit = WEATHER_BY_PAIR.get((ws & 0xffffffff, wc & 0xffffffff))
        if hit:
            weather['preset'], weather['label'] = hit
        else:
            sn = SEASON_NAMES.get(ws & 0xffffffff, 'Custom')
            weather['label'] = '%s (0x%08x / 0x%08x)' % (sn, ws & 0xffffffff, wc & 0xffffffff)
        weather['presets'] = [{'id': pid, 'label': lbl, 'season': sn, 'cycle': cy} for pid, lbl, sn, cy in WEATHER_PRESETS]
    ped = sec(PED)
    health = _num(je.get(ped, _code(PED) + [HEALTH]))
    looks = sec(LOOKS)
    parts = []
    for c, _ in je.members(looks, _code(LOOKS) + [OUTFITS]):
        for p, _ in je.members(looks, _code(LOOKS) + [OUTFITS, c, ARMOUR_PARTS]):
            base = _code(LOOKS) + [OUTFITS, c, ARMOUR_PARTS, p]
            parts.append({'character': c, 'part': p, 'armour': _num(je.get(looks, base + [ARMOUR])),
                          'max': _num(je.get(looks, base + [MAX_ARMOUR]))})
    return {'clock': clock, 'weather': weather or None, 'health': health, 'healthMax': HEALTH_MAX,
            'armour': sum(x['armour'] for x in parts), 'armourMax': sum(x['max'] for x in parts),
            'tutorials': _read_tutorials(ents, secs)}


def _read_tutorials(ents, secs):
    import json as _json
    rem_esc = rem_shop = tot_esc = tot_shop = 0
    try:
        t_idx = money._sec(ents, TUT_SEC)
        node = _json.loads(secs[t_idx]).get(SCRIPT, {}).get(f'$0x{TUT_SEC:08x}', {}).get(TUT_ROOT, {})
        for row in node.get(TUT_ESC_KEY, []):
            tid = str((row.get(TUT_ID_KEY) or {}).get('$data', '')).lower()
            tgt = TUTORIAL_TARGETS.get(tid)
            if tgt is not None:
                tot_esc += 1
                if int(row.get(TUT_LVL_KEY, 0)) < tgt:
                    rem_esc += 1
    except Exception:
        pass
    try:
        s_idx = money._sec(ents, SHOP_SEC)
        node = _json.loads(secs[s_idx]).get(SCRIPT, {}).get(f'$0x{SHOP_SEC:08x}', {}).get(TUT_ROOT, {})
        for row in node.get(SHOP_INT_KEY, []):
            sid = str((row.get(SHOP_ID_KEY) or {}).get('$data', '')).lower()
            if sid in SHOP_INTRO_IDS:
                tot_shop += 1
                if int(row.get(SHOP_SEEN_KEY, 0)) == 0:
                    rem_shop += 1
    except Exception:
        pass
    return {'remainingEscalations': rem_esc, 'remainingShopIntros': rem_shop,
            'total': tot_esc + tot_shop, 'allSilent': (rem_esc + rem_shop) == 0}


def _int_field(obj, key, default):
    if key not in obj or obj[key] is None:
        return default
    v = obj[key]
    if isinstance(v, bool) or not isinstance(v, (int, float)) or (isinstance(v, float) and not v.is_integer()):
        raise WorldError('bad_time')
    return int(v)


def apply(b, edit):
    """edit: {'time': {'hour', 'minute', 'second', 'month', 'day'}, 'health': value, 'armour': 'full'}; any key may be missing.
    Month is 1..12 (stored 0-indexed as 0..11 in the save), day is validated for the chosen month and year."""
    ents, secs, gaps, head, tail = money._load(b)
    log = []
    i_simple, i_persist, i_spawn = money._sec(ents, SIMPLE), money._sec(ents, PERSIST), money._sec(ents, SPAWN)
    if edit.get('time') is not None:
        te = edit['time']
        if not isinstance(te, dict) or not (set(te) & {'hour', 'minute', 'second', 'month', 'day'}):
            raise WorldError('bad_time')
        if set(te) - {'hour', 'minute', 'second', 'month', 'day'}:
            raise WorldError('bad_time')
        now = {k: _num(je.get(secs[i_simple], _code(SIMPLE) + [v])) for k, v in K.items()}
        cur_month = now['month'] + 1
        h = _int_field(te, 'hour', now['hour'])
        m = _int_field(te, 'minute', now['minute'])
        # Preserve original behavior: when only hour/minute are passed (no second/month/day), second defaults to 0.
        default_s = 0 if ('hour' in te or 'minute' in te) and 'second' not in te and 'month' not in te and 'day' not in te else now['second']
        s = _int_field(te, 'second', default_s)
        mo = _int_field(te, 'month', cur_month)
        if not (0 <= h <= 23 and 0 <= m <= 59 and 0 <= s <= 59 and 1 <= mo <= 12):
            raise WorldError('bad_time')
        max_day = calendar.monthrange(now['year'], mo)[1]
        d = _int_field(te, 'day', min(now['day'], max_day))
        if not 1 <= d <= max_day:
            raise WorldError('bad_time')
        for i, h_sec in ((i_simple, SIMPLE), (i_persist, PERSIST)):
            t = secs[i]
            for k, v in (('hour', h), ('minute', m), ('second', s), ('day', d), ('month', mo - 1)):
                t = je.put(t, _code(h_sec) + [K[k]], je.fmt_int(v))
            secs[i] = t
        epoch = calendar.timegm((now['year'], mo, d, h, m, s))
        secs[i_spawn] = je.put(secs[i_spawn], _spawn() + [LAST_TIME], je.fmt_int(epoch))
        date_changed = (mo != cur_month or d != now['day'])
        sec_changed = (s != now['second'] and ('second' in te))
        if date_changed:
            log.append({'what': 'world', 'label': 'Date & time',
                        'from': '%04d-%02d-%02d %02d:%02d:%02d' % (now['year'], cur_month, now['day'], now['hour'], now['minute'], now['second']),
                        'to': '%04d-%02d-%02d %02d:%02d:%02d' % (now['year'], mo, d, h, m, s)})
        elif sec_changed:
            log.append({'what': 'world', 'label': 'Time of day',
                        'from': '%02d:%02d:%02d' % (now['hour'], now['minute'], now['second']),
                        'to': '%02d:%02d:%02d' % (h, m, s)})
        else:
            log.append({'what': 'world', 'label': 'Time of day',
                        'from': '%02d:%02d' % (now['hour'], now['minute']),
                        'to': '%02d:%02d' % (h, m)})
    if edit.get('weather') is not None:
        we = edit['weather']
        if isinstance(we, str) and we in WEATHER_BY_ID:
            to_lbl, new_season, new_cycle = WEATHER_BY_ID[we]
        elif isinstance(we, dict) and isinstance(we.get('season'), int) and isinstance(we.get('cycle'), int):
            new_season, new_cycle = we['season'] & 0xffffffff, we['cycle'] & 0xffffffff
            hit = WEATHER_BY_PAIR.get((new_season, new_cycle))
            to_lbl = hit[1] if hit else ('0x%08x / 0x%08x' % (new_season, new_cycle))
        else:
            raise WorldError('bad_weather')
        old_s = _opt_raw(secs[i_simple], _code(SIMPLE) + [WEATHER_SEASON])
        old_c = _opt_raw(secs[i_simple], _code(SIMPLE) + [WEATHER_CYCLE])
        if old_s is None or old_c is None:
            raise WorldError('bad_weather')
        if old_s != new_season or old_c != new_cycle:
            for i_sec, h_sec in ((i_simple, SIMPLE), (i_persist, PERSIST)):
                t = secs[i_sec]
                if _opt_raw(t, _code(h_sec) + [WEATHER_SEASON]) is not None:
                    t = je.put(t, _code(h_sec) + [WEATHER_SEASON], je.fmt_int(new_season))
                if _opt_raw(t, _code(h_sec) + [WEATHER_CYCLE]) is not None:
                    t = je.put(t, _code(h_sec) + [WEATHER_CYCLE], je.fmt_int(new_cycle))
                secs[i_sec] = t
            old_hit = WEATHER_BY_PAIR.get((old_s & 0xffffffff, old_c & 0xffffffff)) if isinstance(old_s, int) and isinstance(old_c, int) else None
            from_lbl = old_hit[1] if old_hit else ('0x%08x / 0x%08x' % (old_s & 0xffffffff, old_c & 0xffffffff) if isinstance(old_s, int) and isinstance(old_c, int) else str(old_s))
            log.append({'what': 'world', 'label': 'Weather season & cycle', 'from': from_lbl, 'to': to_lbl})
    if edit.get('health') is not None:
        v = float(edit['health'])
        if not 1 <= v <= HEALTH_MAX:
            raise WorldError('out_of_range')
        i = money._sec(ents, PED)
        old = _num(je.get(secs[i], _code(PED) + [HEALTH]))
        secs[i] = je.put(secs[i], _code(PED) + [HEALTH], je.fmt_float(v))
        log.append({'what': 'world', 'label': 'Health', 'from': old, 'to': v})
    if edit.get('armour') == 'full':
        i = money._sec(ents, LOOKS)
        t = secs[i]
        before = after = 0.0
        for c, _ in je.members(t, _code(LOOKS) + [OUTFITS]):
            for p, _ in je.members(t, _code(LOOKS) + [OUTFITS, c, ARMOUR_PARTS]):
                base = _code(LOOKS) + [OUTFITS, c, ARMOUR_PARTS, p]
                cur, mx = _num(je.get(t, base + [ARMOUR])), _num(je.get(t, base + [MAX_ARMOUR]))
                before += cur; after += max(cur, mx)
                if mx > cur:
                    t = je.put(t, base + [ARMOUR], je.fmt_float(mx))
        secs[i] = t
        log.append({'what': 'world', 'label': 'Armour', 'from': before, 'to': after})
    if edit.get('skipTutorials'):
        import json as _json
        changed = 0
        try:
            t_idx = money._sec(ents, TUT_SEC)
            t = secs[t_idx]
            rows = _json.loads(t).get(SCRIPT, {}).get(f'$0x{TUT_SEC:08x}', {}).get(TUT_ROOT, {}).get(TUT_ESC_KEY, [])
            for idx_r, row in enumerate(rows):
                tid = str((row.get(TUT_ID_KEY) or {}).get('$data', '')).lower()
                tgt = TUTORIAL_TARGETS.get(tid)
                if tgt is not None and int(row.get(TUT_LVL_KEY, 0)) < tgt:
                    t = je.put(t, [SCRIPT, f'$0x{TUT_SEC:08x}', TUT_ROOT, TUT_ESC_KEY, idx_r, TUT_LVL_KEY], je.fmt_int(tgt))
                    changed += 1
            secs[t_idx] = t
        except Exception:
            pass
        try:
            s_idx = money._sec(ents, SHOP_SEC)
            t = secs[s_idx]
            rows = _json.loads(t).get(SCRIPT, {}).get(f'$0x{SHOP_SEC:08x}', {}).get(TUT_ROOT, {}).get(SHOP_INT_KEY, [])
            for idx_r, row in enumerate(rows):
                sid = str((row.get(SHOP_ID_KEY) or {}).get('$data', '')).lower()
                if sid in SHOP_INTRO_IDS and int(row.get(SHOP_SEEN_KEY, 0)) == 0:
                    t = je.put(t, [SCRIPT, f'$0x{SHOP_SEC:08x}', TUT_ROOT, SHOP_INT_KEY, idx_r, SHOP_SEEN_KEY], je.fmt_int(1))
                    changed += 1
            secs[s_idx] = t
        except Exception:
            pass
        if changed:
            log.append({'what': 'world', 'label': 'Silence tutorial pop-ups', 'from': f'{changed} pending', 'to': 'All silenced'})
    if not log:
        return b, log
    return money._rebuild(head, ents, secs, gaps, tail, len(b)), log
