"""Reads pasted Leonida vehicle XML for the Infernal Circle page, which has no open save.

stdin: {"xml": "..."}  stdout: the car's parts, plate, neon and model, plus the models to choose from.
The parts are read the same way the Modded/Community Vehicles tab reads them (parseLeonidaXml).
"""
import json
import re
import sys
import xml.etree.ElementTree as ET

import vehicleshare

NEON = ('', '#ff2a2a', '#22c55e', '#3b82f6', '#ec4899', '#a855f7', '#f8fafc', '#06b6d4', '#facc15', '#f97316', '#ff2a85')
PLATE = ' 0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ'


def number(raw):
    text = (raw or '').strip()
    if re.fullmatch(r'0x[0-9a-fA-F]{1,8}', text):
        return int(text, 16)
    if re.fullmatch(r'[0-9]+', text):
        return int(text) if int(text) <= 0xffffffff else None
    return int(text, 16) if re.fullmatch(r'[0-9a-fA-F]{8}', text) else None


def read(text):
    try:
        root = ET.fromstring(text.strip())
    except ET.ParseError:
        return {'error': 'Invalid XML. Paste a whole Leonida <Vehicle> file.'}
    car = root if root.tag == 'Vehicle' else root.find('.//Vehicle')
    if car is None:
        return {'error': 'Missing <Vehicle> root tag.'}
    props = car.find('.//VehicleProperties')
    props = car if props is None else props
    parts, pairs, bad_plate = [], {}, False
    for el in props.iter('Part'):
        value = number(el.get('hash'))
        if not value:
            continue
        if value >> 16 == 0xfeec and value != 0xfeec40d2:  # menu-only tags
            k = (value >> 12) & 0xf
            if 9 <= k <= 0xc:
                a, b = (value >> 6) & 0x3f, value & 0x3f
                if a >= len(PLATE) or b >= len(PLATE) or k in pairs:
                    bad_plate = True
                else:
                    pairs[k] = PLATE[a] + PLATE[b]
                continue
            if k <= 8 or k >= 0xd:
                continue
        word = '0x%08x' % value
        if word not in parts:
            parts.append(word)
    if not parts:
        return {'error': 'No valid <Part hash="0x..."/> tags found in this XML.'}
    plate = '' if bad_plate or not pairs else ''.join(pairs.get(k, '  ') for k in (9, 10, 11, 12)).strip()
    try:
        neon = int((props.get('neon') or car.get('neon') or '0').strip())
    except ValueError:
        neon = 0
    raw = (car.get('model') or car.findtext('.//ModelHash') or '').strip()
    hit = vehicleshare.resolve_xml_model_info(raw, parts) or {}
    return {'parts': parts[:250], 'plate': plate, 'neon': NEON[neon] if 0 < neon < len(NEON) else '',
            'model': hit.get('model') or ''}


def models():
    rows = [{'model': '%08x' % code, 'label': info.get('label') or info.get('name') or '%08x' % code}
            for code, info in vehicleshare.g.MODELS.items() if info.get('tag') != 'edition']
    return sorted(rows, key=lambda row: row['label'].lower())


if __name__ == '__main__':
    result = read(str(json.load(sys.stdin).get('xml') or ''))
    if 'error' not in result:
        result['models'] = models()
    json.dump(result, sys.stdout)
