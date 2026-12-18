# ⛧ InfamousGTA6 Editor & Companion

**Windows x64 Desktop Save Editor, GTA VI Studio & PS5 Direct Save Transfer Companion — forged in the Demonic Hellforge theme.**

[![Latest Release](https://img.shields.io/github/v/release/ChrisTheInfamous-REAL/Infamous-GTA6-Editor-Companion?style=for-the-badge&color=b91c1c&label=LATEST%20RELEASE)](https://github.com/ChrisTheInfamous-REAL/Infamous-GTA6-Editor-Companion/releases/latest)
[![Platform](https://img.shields.io/badge/PLATFORM-WINDOWS%20x64-1a1a1d?style=for-the-badge&logo=windows)](https://github.com/ChrisTheInfamous-REAL/Infamous-GTA6-Editor-Companion/releases/latest)

---

## Downloads (Windows x64)

Grab the latest build from the **[Releases Page](https://github.com/ChrisTheInfamous-REAL/Infamous-GTA6-Editor-Companion/releases/latest)**:

| Package | Best For | Direct Link |
| --- | --- | --- |
| **InfamousGTA6-Editor-Setup-x64.exe** | Full Windows install + Start Menu shortcut + silent auto-updates *(Recommended)* | [Download Installer](https://github.com/ChrisTheInfamous-REAL/Infamous-GTA6-Editor-Companion/releases/latest/download/InfamousGTA6-Editor-Setup-x64.exe) |
| **InfamousGTA6-Editor-Portable-x64.zip** | No-install portable run — unzip anywhere and launch `InfamousGTA6 Editor.exe` | [Download Portable ZIP](https://github.com/ChrisTheInfamous-REAL/Infamous-GTA6-Editor-Companion/releases/latest/download/InfamousGTA6-Editor-Portable-x64.zip) |

---

## What's Inside

- **Demonic Hellforge Grimoire UI** — Custom obsidian, hellfire crimson, and molten ember interface across every screen: Workspace, PS5 Transfer, Preferences, Help & Support, and GTA VI Studio.
- **GTA VI Studio Save Editor** — Open `SARC0000` saves with a sticky Save Relic monolith, asymmetric Bento layout, persistent left Command Rail across all 12 editor sections, Starter God Save deck, and interactive 3D Garage viewer.
- **PS5 Direct Transfer & Save Vault** — Pull and push saves between your PS5 and Windows PC over your local network with SHA-256 verified intake and versioned save backups.
- **One-Click Windows PS5 Network & Firewall Fixer** — Built into **Help & Support** (`Infamous-PS5-Network-Fixer.bat`). Automatically elevates with UAC, checks active adapters & VPNs, configures Private/LocalSubnet firewall rules (TCP 1004–1005, UDP 1006, UDP 9302, app & Python), clears stale Block rules, checks IPv6 & port conflicts, and tests PC ↔ PS5 UDP 9302 discovery.
- **Offline PS5 Error Codex** — 20 verified PS5 & Data Transfer error codes with instant troubleshooting steps right inside **Help & Support**.
- **SHA-256 Verified Auto-Updater** — Automatically checks GitHub Releases for new versions and installs updates silently in place.

---

## Quick Start

1. Download **InfamousGTA6-Editor-Setup-x64.exe** (recommended) or **InfamousGTA6-Editor-Portable-x64.zip** from the [Latest Release](https://github.com/ChrisTheInfamous-REAL/Infamous-GTA6-Editor-Companion/releases/latest).
2. Run the installer (or extract the portable ZIP and open `InfamousGTA6 Editor.exe`).
3. Connect your PS5 and PC to the same local network — if your PS5 isn't detected right away, open **Help & Support** and click **Run PS5 Network Fixer** to configure Windows Firewall automatically.
4. Pull your save into the **Save Vault**, open it in **GTA VI Studio**, edit away, and push it back to your console.

---

## Building from Source

See [`BUILD.md`](BUILD.md) for Windows x64 Electron + embedded Python + NSIS packaging instructions, and `.github/workflows/release.yml` for the automated GitHub Actions release pipeline.

### Offline Vault Verification

```bash
python3 -B qa/vault_checks.py
```

---

## Credits & License

**InfamousGTA6 Editor** is a modified version of **Save Garage** and is **not** the official Save Garage release. It is not made, checked, or supported by NotHGM.

Based on Save Garage by NotHGM (https://github.com/NotHGM/save-garage)

Distributed under the **GNU General Public License v3.0** (`LICENSE`), together with Save Garage's additional Section 7 terms in [`src/infamous/NOTICE`](src/infamous/NOTICE). See [`src/infamous/CREDITS.md`](src/infamous/CREDITS.md) and [`src/licenses/`](src/licenses/) for full upstream attributions.

---

*Forged by **ChrisTheInfamous**.*
