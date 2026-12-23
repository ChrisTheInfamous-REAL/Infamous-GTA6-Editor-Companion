"""The three per-character level stats (strength, cardio, focus) and everything the game keeps in step with them.

A level lives in two places, and the game reads the script copy (a level changed only in the stats reverts on load):
  * Stats_2: currentlevel / Muscle|Cardio|Focus / CharLucia|CharJason           (written by savedit._apply_stats)
  * ScriptCharacterPhysique 46f14889: one record per character, found by its model hash (player_lucia / player_jason)

When the game itself changes a level it also moves the values listed below. Writing the level alone leaves them at the
old level, which is what "max level but the bars stay low" looks like. sync() writes the same set, each value an
in-place splice of one token (the rolling log is the one exception: it is replaced by the game's own empty form).

  ScriptCharacterPhysique record (per character)
    level   $0x2c4379f2 strength   $0x381bd0ae cardio   $0xd3de8c6b focus
    points  $0x6d5fdcac strength   $0xbbacaf36 cardio   $0x168792d9 focus
            Points are the sum of that stat's rolling log, the 1st/2nd/3rd array after the record
            (entries {"$0x84e05b57": game time, "$0xeacdf214": amount}); an empty log is one zero entry. A level change
            in a game-written save leaves points 0 and the log empty, so both are reset when a level changes here.
    counter $0x9e5680ec strength   $0x62d12a89 cardio   (0..3; 3 is only ever seen at the level ceiling; 0 after a change)
    muscle  $0x98a91935 = 4 x strength level in game-written saves
  PlayerCharacter 22a87829, attributeSet, attributes (37 ints) of the same character
    slot 0 health capacity   <- strength   slot 1 stamina capacity <- cardio   slot 3 special capacity <- focus
    slots 30, 31, 33 are their copies (always equal). The game moves them by 10 per level and does not recompute them
    on load, so they are moved by 10 x (new level - old level) here, kept within base + 10 x level .. 100.
    slot 29 follows strength: 40/60/80/100 for Jason, 40/60/80/90 for Lucia.
  Stats_2 rank and points / healthmax|staminamax|specialabilitymax per character
    A copy of the capacity the last time it grew (it is not lowered when a level drops). Raised to the new capacity.

Level range: 0..3 for all three. No game-written save in the corpus holds strength 4; an old export that does is still
read, and can be brought back to 3.

Applying the same target twice changes nothing. With an unchanged level only the floors are applied (capacity and
slot 29 at least what the level gives, muscle at least 4 x level), which repairs a save whose level was raised alone.
REFUSED (SaveError, nothing written): physique_layout (record, counter or log not as described),
physique_points_layout, out_of_range, verify_failed. A capacity that is not a plain 0..100 value with an equal copy is left alone and reported in the log.
"""
import json
import re

import featurelib as fl
import jsonedit as je

SECTION = 0x46f14889
ROOT = ('$0x24d043f2', fl.key(SECTION), '$0x45a134ec')
MODEL = '$0xcd1245e5'
OWNERS = {'Lucia': 0xb3634b85, 'Jason': 0x25350e5c}
CEILING = 3            # highest level in any game-written save, for all three stats
READ_MAX = 4           # a stored 4 (older exports) is still listed so it can be corrected
# Cardio and focus are distinguishable in saves where their levels differ (issue #4).
LEVELS = {'muscle': ('Strength level', '$0x2c4379f2', CEILING),
          'cardio': ('Cardio level', '$0x381bd0ae', CEILING),
          'focus': ('Focus level', '$0xd3de8c6b', CEILING)}
POINTS = {'muscle': '$0x6d5fdcac', 'cardio': '$0xbbacaf36', 'focus': '$0x168792d9'}
COUNTER = {'muscle': '$0x9e5680ec', 'cardio': '$0x62d12a89'}
COUNTER_MAX = 3
MUSCLE, MUSCLE_PER_LEVEL = '$0x98a91935', 4
LOG_INDEX = {'muscle': 1, 'cardio': 2, 'focus': 3}       # position after the character's record
LOG_KEYS = {'Lucia': ('$0xec153618', '$0xbb2bc1be', '$0xc5719128'), 'Jason': ('$0xc3bb1f49', '$0x012c0d77', '$0x211db048')}
LOG_EMPTY = b'[{"$0x84e05b57":0,"$0xeacdf214":0}]'
_LOG = re.compile(rb'\[\{"\$0x84e05b57":-?\d+,"\$0xeacdf214":-?\d+\}(?:,\{"\$0x84e05b57":-?\d+,"\$0xeacdf214":-?\d+\})*\]')

CHARACTER = 0x22a87829
CODE, ATTR_SETS, ATTR_NAME, ATTRS = '$0x7a47cb05', '$0xdad204f6', '$0xacec22be', '$0x749dbb9e'
N_ATTRS, COPY = 37, 30
# stat -> (attribute slot, Stats_2 qualifier, label)
CAPACITY = {'muscle': (0, 'healthmax', 'Health capacity'), 'cardio': (1, 'staminamax', 'Stamina capacity'),
            'focus': (3, 'specialabilitymax', 'Focus capacity')}
# the capacity a character has at level 0 (lowest value in game-written saves)
CAPACITY_BASE = {'Lucia': {'muscle': 65, 'cardio': 65, 'focus': 50}, 'Jason': {'muscle': 65, 'cardio': 60, 'focus': 55}}
CAPACITY_STEP, CAPACITY_MAX = 10, 100
POWER_SLOT = 29
POWER = {'Lucia': (40, 60, 80, 90), 'Jason': (40, 60, 80, 100)}

CURRENT_LEVEL = fl.h('currentlevel')
STAT_KEYS = {(fl.h(qual), owner): (who, qual) for who, owner in OWNERS.items() for qual in LEVELS}


def _error(code):
    from savedit import SaveError
    return SaveError(code)


def character_blocks(text):
    root = json.loads(text)
    for key in ROOT:
        root = root.get(key) if isinstance(root, dict) else None
    if not isinstance(root, dict):
        return {}
    blocks = {}
    for who in OWNERS:
        model = fl.h('player_' + who.lower())
        matches = [(key, block) for key, block in root.items() if isinstance(block, dict)
                   and type(block.get(MODEL)) is int and block[MODEL] & 0xffffffff == model]
        if len(matches) == 1:
            blocks[who] = matches[0]
    return blocks


def stat_entries(stats):
    for who, owner in OWNERS.items():
        for qual, (label, field, limit) in LEVELS.items():
            row = stats.row('currentlevel', qual, owner)
            if row and row['type'] == 'int32':
                yield who, label, field, limit, row


def read(text, stats):
    blocks = character_blocks(text)
    rows = []
    for who, label, field, limit, row in stat_entries(stats):
        if who not in blocks:
            continue
        stored = blocks[who][1].get(field)
        if type(stored) is int and 0 <= stored <= READ_MAX:
            qual = next(q for q, entry in LEVELS.items() if entry[1] == field)
            points = blocks[who][1].get(POINTS[qual])
            rows.append(dict(row, who=who, label=label, maximum=limit, physique=stored,
                             points=points, pointsMapped=type(points) is int and points >= 0))
    return rows


def _int_field(block, field):
    value = block.get(field)
    if type(value) is not int:
        raise _error('physique_layout')
    return value


def _log_path(text, who, key, qual):
    """Path of the stat's rolling log: the array LOG_INDEX places after the character's record."""
    names = [k for k, _ in je.members(text, ROOT)]
    at = names.index(key) + LOG_INDEX[qual]
    if at >= len(names) or names[at] != LOG_KEYS[who][LOG_INDEX[qual] - 1]:
        raise _error('physique_layout')
    path = (*ROOT, names[at])
    if not _LOG.fullmatch(je.get(text, path)):
        raise _error('physique_layout')
    return path


def _attributes(text, who):
    """(path of the character's attributes "$data", its 37 ints) or None when the layout is not the known one."""
    try:
        sets = json.loads(text)[CODE][fl.key(CHARACTER)][ATTR_SETS]
    except (KeyError, TypeError, ValueError):
        return None
    if not isinstance(sets, list):
        return None
    name = '0x%08x' % fl.h(who.lower())
    hits = [i for i, entry in enumerate(sets) if isinstance(entry, dict) and isinstance(entry.get(ATTR_NAME), dict)
            and str(entry[ATTR_NAME].get('$data')).lower() == name]
    if len(hits) != 1:
        return None
    values = sets[hits[0]].get(ATTRS)
    values = values.get('$data') if isinstance(values, dict) else None
    if not isinstance(values, list) or len(values) != N_ATTRS or not all(type(v) is int for v in values):
        return None
    return [CODE, fl.key(CHARACTER), ATTR_SETS, hits[0], ATTRS, '$data'], values


def _set_slot(text, path, slot, old, new):
    if je.get(text, path + [slot]) != je.fmt_int(old):
        raise _error('verify_failed')
    return je.put(text, path + [slot], je.fmt_int(new))


def sync(entities, sections, targets, full_counter=False):
    """Bring the script record, the attributes and the capacity stats in line with the requested levels.

    targets: {(who, qual): level}. full_counter=True also sets the strength/cardio counter to 3 for a stat put at the
    ceiling (a state the game writes, but its effect on screen is not console-tested; off by default).
    Nothing in `sections` is replaced unless every target passes its checks."""
    indices = [i for i, entry in enumerate(entities) if entry[0] == SECTION]
    if len(indices) != 1:
        raise _error('physique_layout')
    index = indices[0]
    text = sections[index]
    blocks = character_blocks(text)
    char_at = [i for i, entry in enumerate(entities) if entry[0] == CHARACTER]
    stat_at = [i for i, entry in enumerate(entities) if entry[0] == fl.STATS]
    ctext = sections[char_at[0]] if len(char_at) == 1 else None
    stats = fl.Stats(sections[stat_at[0]]) if len(stat_at) == 1 else None
    log = []
    for (who, qual), target in targets.items():
        label, field, limit = LEVELS[qual]
        if type(target) is not int or not 0 <= target <= limit:
            raise _error('out_of_range')
        key, block = blocks.get(who, (None, {}))
        old = block.get(field)
        if type(old) is not int or not 0 <= old <= READ_MAX:
            raise _error('physique_layout')
        base = (*ROOT, key)
        changed = old != target
        if changed:
            points = block.get(POINTS[qual])
            if type(points) is not int or points < 0:
                raise _error('physique_points_layout')
            path = _log_path(text, who, key, qual)
            text = je.put(text, (*base, field), je.fmt_int(target))
            log.append({'what': 'physique', 'label': who + ' / ' + label + ' (physique)', 'from': old, 'to': target})
            if points != 0:
                text = je.put(text, (*base, POINTS[qual]), je.fmt_int(0))
                log.append({'what': 'physique_points', 'label': who + ' / ' + label + ' training points', 'from': points, 'to': 0})
            if je.get(text, path) != LOG_EMPTY:
                text = je.put(text, path, LOG_EMPTY)
                log.append({'what': 'physique_points', 'label': who + ' / ' + label + ' training log', 'from': 'entries', 'to': 'empty'})
        if qual in COUNTER:
            counter = _int_field(block, COUNTER[qual])
            want = 0 if changed else counter
            if full_counter and target == limit:
                want = COUNTER_MAX
            if want != counter:
                text = je.put(text, (*base, COUNTER[qual]), je.fmt_int(want))
                log.append({'what': 'physique', 'label': who + ' / ' + label + ' counter', 'from': counter, 'to': want})
        if qual == 'muscle':
            muscle = _int_field(block, MUSCLE)
            want = MUSCLE_PER_LEVEL * target if changed else max(muscle, MUSCLE_PER_LEVEL * target)
            if want != muscle:
                text = je.put(text, (*base, MUSCLE), je.fmt_int(want))
                log.append({'what': 'physique', 'label': who + ' / Muscle', 'from': muscle, 'to': want})
        # attributes: the capacity and its copy and, for strength, slot 29
        found = _attributes(ctext, who) if ctext is not None else None
        slot, stat_qual, cap_label = CAPACITY[qual]
        if found is None:
            log.append({'what': 'physique', 'label': who + ' / ' + cap_label, 'skipped': 'attributes_layout'})
            continue
        path, values = found
        capacity = values[slot]
        if not 0 <= capacity <= CAPACITY_MAX or values[slot + COPY] != capacity:
            log.append({'what': 'physique', 'label': who + ' / ' + cap_label, 'skipped': 'capacity_layout'})
        else:
            floor = CAPACITY_BASE[who][qual] + CAPACITY_STEP * target
            want = min(CAPACITY_MAX, max(capacity + CAPACITY_STEP * (target - old), floor))
            if want != capacity:
                for at in (slot, slot + COPY):
                    ctext = _set_slot(ctext, path, at, capacity, want)
                log.append({'what': 'physique', 'label': who + ' / ' + cap_label, 'from': capacity, 'to': want})
            if stats is not None:
                owner = OWNERS[who]
                rows = [stats.row(name, stat_qual, owner) for name in ('points', 'rank')]
                if all(r is not None and r['type'] == 'int32' and type(r['value']) is int for r in rows):
                    for name, r in zip(('points', 'rank'), rows):
                        if r['value'] < want:
                            stats.set(name, stat_qual, want, cap_label, owner)
        if qual == 'muscle':
            power = values[POWER_SLOT]
            table = POWER[who]
            if 0 <= power <= CAPACITY_MAX:
                want = min(CAPACITY_MAX, max(power + table[target] - table[min(old, CEILING)], table[target]))
                if want != power:
                    ctext = _set_slot(ctext, path, POWER_SLOT, power, want)
                    log.append({'what': 'physique', 'label': who + ' / Strength attribute', 'from': power, 'to': want})
    verified = character_blocks(text)
    for (who, qual), target in targets.items():
        original = blocks[who][1]
        updated = verified.get(who, (None, {}))[1]
        if updated.get(LEVELS[qual][1]) != target or (original.get(LEVELS[qual][1]) != target and updated.get(POINTS[qual]) != 0):
            raise _error('verify_failed')
    new_stats = stats.apply()[0] if stats is not None and stats.changes else None
    sections[index] = text
    if ctext is not None:
        sections[char_at[0]] = ctext
    if new_stats is not None:
        sections[stat_at[0]] = new_stats
    return log
