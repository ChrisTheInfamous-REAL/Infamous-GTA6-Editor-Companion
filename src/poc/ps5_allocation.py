"""Keep PS5 SFO allocation consistent with the source PFS image (CE-100028-1 fix).

Some reconstructed/resigned PS5 save images retain a SAVEDATA_BLOCKS declaration
short by one SYSTEM_BLOCKS region, causing PS Plus cloud downloads to fail with
CE-100028-1 despite ample SSD space. Only that measured extra-system-region
pattern is repaired; matching native images remain byte-identical.
"""
import io
import json
import re
import struct
import zipfile

BLOCK = 65536
MAX_IMAGE = 512 * 1024 * 1024


def _fields(raw):
    if len(raw) < 20 or raw[:4] != b'\0PSF':
        raise ValueError('Invalid PS5 allocation metadata')
    _, _, keys, data, count = struct.unpack_from('<5I', raw)
    if not 20 <= keys <= data <= len(raw) or count > (keys - 20) // 16:
        raise ValueError('Invalid PS5 metadata table bounds')
    fields = {}
    for i in range(count):
        ko, fmt, size, capacity, off = struct.unpack_from('<HHIII', raw, 20 + 16 * i)
        key_at, at = keys + ko, data + off
        stop = raw.find(b'\0', key_at, data)
        if not keys <= key_at < data or stop < key_at or size > capacity or at + capacity > len(raw):
            raise ValueError('Invalid PS5 allocation field bounds')
        key = raw[key_at:stop].decode('ascii')
        if key in fields:
            raise ValueError('Duplicate PS5 metadata field')
        fields[key] = (at, size, fmt)
    return fields


def normalize(files):
    """Return (entries, report); fail before writing anything on unsupported geometry."""
    entries = dict(files)
    if len(entries) != len(files):
        raise ValueError('Duplicate allocation archive paths')
    replacements, checked, skipped = {}, [], []
    for name, raw in files:
        if not name.endswith('/sce_sys/param.sfo'):
            continue
        top = name[:-len('/sce_sys/param.sfo')]
        if not re.fullmatch(r'sdimg_[A-Za-z0-9_]{1,64}', top):
            raise ValueError('Unexpected PS5 save folder for allocation check')
        companion = entries.get(top + '/chives.json')
        if companion is None:
            skipped.append(top)
            continue
        meta = json.loads(companion)
        if meta.get('platform') != 'PS5':
            raise ValueError('Allocation check requires PS5 source metadata')
        pfs = meta.get('pfs', {})
        size, blocks, block_size = meta.get('original_image_size_bytes'), pfs.get('block_count'), pfs.get('block_size_bytes')
        if any(type(v) is not int for v in (size, blocks, block_size)) or block_size != BLOCK or not 0 < size <= MAX_IMAGE or size != blocks * block_size:
            raise ValueError('PS5 image size and PFS geometry disagree; original retained')
        if meta.get('encrypted_name', top) != top:
            raise ValueError('PS5 allocation metadata names a different container')
        fields = _fields(raw)
        values = {}
        for key in ('SAVEDATA_BLOCKS', 'SYSTEM_BLOCKS'):
            at, length, fmt = fields.get(key, (0, 0, 0))
            if (fmt, length) not in ((0x004, 8), (0x404, 4)):
                raise ValueError('Missing or unsupported PS5 allocation field')
            values[key] = int.from_bytes(raw[at:at + length], 'little')
        saved, system = values['SAVEDATA_BLOCKS'], values['SYSTEM_BLOCKS']
        if saved <= 0 or system <= 0 or saved + system > MAX_IMAGE // BLOCK:
            raise ValueError('Invalid PS5 declared allocation')
        changed = saved + system != blocks
        new_saved = saved
        if changed:
            if pfs.get('version') != 2 or pfs.get('mode_raw') != 13 or pfs.get('fs_ext') != system or blocks != saved + 2 * system:
                raise ValueError('Unrecognized PS5 allocation mismatch; original retained')
            new_saved = blocks - system
            at, length, _ = fields['SAVEDATA_BLOCKS']
            patched = raw[:at] + new_saved.to_bytes(length, 'little') + raw[at + length:]
            assert patched[:at] == raw[:at] and patched[at + length:] == raw[at + length:]
            replacements[name] = patched
        checked.append({
            'container': top,
            'old_savedata_blocks': saved,
            'savedata_blocks': new_saved,
            'system_blocks': system,
            'image_bytes': size,
            'changed': changed,
        })
    result = [(n, replacements.get(n, b)) for n, b in files]
    return result, {
        'changed': bool(replacements),
        'repaired': len(replacements),
        'checked': checked,
        'unchecked_missing_geometry': skipped,
    }


def normalize_zip_bytes(zip_bytes):
    """Inspect a PS5 save ZIP in memory and return (possibly_patched_bytes, report)."""
    with zipfile.ZipFile(io.BytesIO(zip_bytes), 'r') as zin:
        infos = zin.infolist()
        files = [(info.filename, zin.read(info.filename)) for info in infos]
    patched_files, report = normalize(files)
    if not report['changed']:
        return zip_bytes, report
    out = io.BytesIO()
    by_name = dict(patched_files)
    with zipfile.ZipFile(out, 'w', compression=zipfile.ZIP_DEFLATED) as zout:
        for info in infos:
            zout.writestr(info, by_name[info.filename])
    return out.getvalue(), report
