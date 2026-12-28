# Infamous Helper

The PS5 payload InfamousGTA6 Editor sends to a jailbroken console for local mode: decrypt, encrypt and resign saves
and make the transfer keys on the console, without GarlicSaves.

Ports: 9023 save jobs, 9022 transfer keys, 9024 shutdown. Its files on the console are under /data/infamous.
The network protocol names (garlic-local-v1) are unchanged so the editor and GarlicTransfer stay compatible.

Build: `bash build.sh` (uses nix for clang/lld 19 and downloads ps5-payload-sdk v0.50).

## Firmware

SDK v0.50 only knows firmware up to 14.22. The startup code in third_party/sdk-crt (with sdk-crt.mk) adds 14.23,
14.40 and 14.42. It is copied from ps5upload v14.0.12 by PhantomPtr (https://github.com/phantomptr/ps5upload), GPL v3,
and is itself the ps5-payload-sdk startup code by John Tornblom with ps5upload's changes (see its README.md).

## Credit and licence

Infamous Helper is a modified version of the GarlicTransfer local helper (v0.4.32), which is built on
garlic-worker v1.6.6 by earthonion (https://github.com/earthonion/garlic-worker, commit 4d160284).
Licensed under the GNU GPL version 3, see LICENSE. It comes with no warranty.

Modified by InfamousGTA6 Editor, 27 December 2026: renamed, moved its console folders to /data/infamous,
removed the PS4-console worker sources and rebuilt. PS5 save handling is otherwise unchanged.
Also added the ps5upload startup code described above for newer firmware.
