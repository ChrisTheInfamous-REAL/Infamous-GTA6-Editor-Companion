"""Pre-encrypt validator & normalizer for GTA VI PS5 saves (including Jailbroken PS5 FTP saves).

Runs on a temporary copy of a decrypted PS5 save workspace right before GarlicSaves encrypt:
  1. Verifies sce_sys/param.sfo and the 96-byte sce_sys/keystone (missing keystone causes CORRUPTED / COULDN'T LOAD).
  2. Supports unactivated Jailbroken PS5 accounts (ACCOUNT_ID = 0000000000000000) cleanly.
  3. Stamps chives.dat's ASAV header timestamp (0x20) + header checksum (0x160) so Continue loads the edited save.
  4. Ensures chives.dat has room for compressed JSAV re-pack (roomy_chives) so the save doesn't bloat 3.2x.
  5. Runs normalize_allocation + CoW geometry check (syncing SAVEDATA_BLOCKS in param.sfo and chives.json).

Non-GTA-VI saves (no chives.dat / SARCnnnn / memory.dat) are passed through untouched.
"""
import json
import os
import re
import shutil
import sys
from pathlib import Path

ENGINE_DIR = Path(__file__).resolve().parent
if str(ENGINE_DIR) not in sys.path:
    sys.path.insert(0, str(ENGINE_DIR))

import encsave  # noqa: E402

SLOT_RE = re.compile(r'^(SARC[0-9]{4}|memory\.dat)$')


def _find_inner_slot(root: Path):
    for name in sorted(os.listdir(root)):
        if SLOT_RE.fullmatch(name) and (root / name).is_file():
            return name
    return None


def prepare_workspace(src: Path, dst: Path, account_id: str = ''):
    notes = []
    if dst.exists():
        shutil.rmtree(dst)
    shutil.copytree(src, dst)

    chives_path = dst / 'chives.dat'
    inner = _find_inner_slot(dst)
    if not chives_path.is_file() or not inner:
        return {'ok': True, 'gta6': False, 'notes': ['Non-GTA6 workspace; passed through unchanged.']}

    # 1. Verify sce_sys/param.sfo and exact 96-byte sce_sys/keystone
    prob = encsave.sce_sys_problem(str(dst))
    if prob:
        raise encsave.EncSaveError(
            'enc_bad_sce_sys',
            f'Missing or invalid PS5 sce_sys files ({prob}). Always decrypt the original sdimg_ file with sce_sys/keystone intact before encrypting.'
        )
    notes.append('Verified sce_sys/param.sfo and 96-byte keystone.')

    # 2. Validate / sync ACCOUNT_ID (explicitly allowing 0000000000000000 for unactivated JB PS5s)
    sfo_path = dst / 'sce_sys' / 'param.sfo'
    sfo_bytes = sfo_path.read_bytes()
    cur_acct = encsave.account_of(sfo_bytes)
    target_acct = encsave.checked_account(account_id) if account_id else cur_acct
    if target_acct != cur_acct:
        sfo_path.write_bytes(encsave.with_account(sfo_bytes, target_acct))
        notes.append(f'Updated param.sfo ACCOUNT_ID to {target_acct}.')
    elif cur_acct == '0000000000000000':
        notes.append('Preserved unactivated JB PS5 ACCOUNT_ID (0000000000000000).')

    # 3. Stamp chives.dat ASAV header timestamp + 0x160 checksum
    chives_bytes = chives_path.read_bytes()
    chives_bytes, when = encsave.newer_chives(chives_bytes)
    notes.append(f'Stamped chives.dat ASAV header time ({when}) and checksum.')

    # 4. Ensure chives.dat has room for compressed JSAV re-pack
    slot_bytes = (dst / inner).read_bytes()
    if slot_bytes[:4] == b'JSAV':
        chives_bytes, before_len, after_len = encsave.roomy_chives(chives_bytes, slot_bytes, inner)
        if before_len is not None and after_len is not None and after_len != before_len:
            notes.append(f'Expanded chives.dat template room ({before_len} -> {after_len} bytes) for compressed re-pack.')
    chives_path.write_bytes(chives_bytes)

    # 5. Normalize SAVEDATA_BLOCKS allocation & verify PS5 CoW layout
    report = encsave.normalize_allocation(str(dst))
    notes.append(encsave.allocation_line(inner, report))

    return {'ok': True, 'gta6': True, 'slot': inner, 'account': target_acct, 'allocation': report.get('status'), 'notes': notes}


def main():
    if len(sys.argv) < 3:
        print(json.dumps({'ok': False, 'error': 'usage: jb_prep.py <src_dir> <dst_dir> [account_id]'}))
        raise SystemExit(2)
    src = Path(sys.argv[1])
    dst = Path(sys.argv[2])
    acct = sys.argv[3].strip() if len(sys.argv) > 3 else ''
    try:
        res = prepare_workspace(src, dst, acct)
        print(json.dumps(res))
    except encsave.EncSaveError as e:
        print(json.dumps({'ok': False, 'code': e.code, 'error': e.detail or e.code}))
        raise SystemExit(1)
    except Exception as e:
        print(json.dumps({'ok': False, 'code': 'jb_prep_error', 'error': str(e)}))
        raise SystemExit(1)


if __name__ == '__main__':
    main()
