# Research module for the owner's modified Save Garage engine (Save Garage is (C) 2026 NotHGM, GNU GPL v3 with the
# additional terms in NOTICE). Uses the engine's own stats editor; nothing is re-serialised.
"""Keep the 100% checklist in step after a plain stats edit (the all-stats browser and the featured stats).

THE PROBLEM (shown by s06_stats.py on a real save through xk_bridge.patch)
  * editing a cached line percentage (totalprogressmade.<line>) leaves the overall figure as it was: stored 20.746851,
    formula 21.546850. The game stores the formula's value in 151 of 152 saves, the exception being an edited one;
  * editing a line's counter (sidetaskscompleted 25 -> 60) leaves the line's cached percentage at 24.75;
  * editing the overall figure itself (featured stat 'overall_pct') writes a value the formula does not give.

sync(before, after) -> (bytes, log): 'after' is the result of a stats edit of 'before'.
  * every checklist line whose counter row changed gets its cached percentage recomputed from the new counter;
  * if any counter, cached line percentage or the overall row changed, the overall figure is recomputed.
Lines whose counter was not edited are left alone, so a cache-only state made on purpose is kept.
"""
import featurelib as fl
import checklist
import tasks

TP = checklist.TP


def percent_for(key, count):
    if key == 'optionaltasks':
        return tasks.percent_for(count)          # float32 at every step; checklist.percent_for is one step off in rare cases
    return checklist.percent_for(key, count)


def sync(before, after):
    s0, s1 = fl.Stats(fl.Save(before).text(fl.STATS)), fl.Stats(fl.Save(after).text(fl.STATS))
    changed = set()
    for g, G in s1.groups.items():
        old = s0.groups[g]['value']
        for r, v in enumerate(G['value']):
            if v != old[r]:
                changed.add((g, r))
    if not changed:
        return after, []
    touched, log = False, []
    for ln in checklist.LINES:
        cache = s1.row(TP, ln['qual'])
        if cache is None:
            raise fl.FeatureError('layout_changed')
        if (cache['group'], cache['row']) in changed:
            touched = True
        if ln['counter'] and ln['of']:
            base, qual, owner = ln['counter']
            c = s1.row(base, qual, owner)
            if c and (c['group'], c['row']) in changed and not isinstance(c['value'], bool):
                new = percent_for(ln['key'], c['value'])
                s1.set(TP, ln['qual'], new, ln['label'] + ' (cached percentage)')
                log.append({'what': 'cache', 'line': ln['key'], 'from': cache['value'], 'to': new})
                touched = True
    o = s1.row(*checklist.OVERALL)
    if o and (o['group'], o['row']) in changed:
        touched = True
    if not touched:
        return after, []
    res = checklist.refresh_overall(s1)
    if res is None:
        raise fl.FeatureError('layout_changed')
    txt, slog = s1.apply()
    if not slog:
        return after, log
    log.append({'what': 'overall', 'from': res[0], 'to': res[1]})
    s = fl.Save(after)
    s.set_text(fl.STATS, txt)
    return s.build(), log
