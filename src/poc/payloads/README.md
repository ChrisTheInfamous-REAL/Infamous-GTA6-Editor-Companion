# Bundled PS5 payloads

Build with `bash build.sh`. Both use the startup code in ../local_worker/third_party/sdk-crt (from ps5upload, see
../local_worker/README.md) so that they start on firmware up to 14.42. GNU GPL v3, no warranty.

- **InfamousFTP** (port 2121) is a modified version of ftpsrv by John Törnblom,
  https://github.com/ps5-payload-dev/ftpsrv, commit 0bda5c683eb6f880a948ae3406f70db34cfee346.
  Modified by InfamousGTA6 Editor on 27 December 2026: renamed, SELF decryption disabled (it can crash 14.xx consoles),
  PS4 and Linux files removed, PSLIST and PSKILL commands added (procs.c) to list and stop payloads.
- **nanoDNS** 0.4a by Drakmor, https://github.com/drakmor/nanoDNS. Source unchanged; only rebuilt.
