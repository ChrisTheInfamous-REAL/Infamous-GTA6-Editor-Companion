# InfamousGTA6 Editor 1.0.0

Windows 10/11 x64 · Modified version of Save Garage (not official; not made, checked, or supported by NotHGM) · Unsigned

## Start with a copy

Run InfamousGTA6-Editor-Setup-x64.exe on your Windows PC. The installer includes Electron, Python and the save engine. It installs for your account. It creates a desktop shortcut and an entry under installed apps. Close an older copy of the program before updating. Review the source and verify your download. This build has no publisher signing certificate.

1. Open a file, ZIP or folder on Overview, or drop it into the window. Multiple individual files become one set. For several game saves, import each folder separately. Select a slot in Save vault. An import is an independent local backup.
2. For a decrypted GTA VI story slot marked **GTA VI**, use **Edit in GTA VI**. Apply your changes with **Save edits**. Choose **Save to vault** in the top bar to create a new revision containing the edited slot and all the other original files. **Workspace** returns to your vault. If another save is already open, close its Studio window first.
3. **Replace in copy** swaps in one already edited file without changing its path. **Export ZIP** retains the complete file tree. **Export file** writes just the selected file. Use new output names. Check the title, slot and contents before a return.
4. For GTA V, the violet workspace recognizes SGTA5 slots and supported title IDs. **Inspect bytes** edits a single page of a raw file at a time. Save each page to a separate revision. The inspector keeps the byte count fixed and does not calculate game-specific checksums. GTA V has file tools and no GTA VI-style field editor. Encrypted images, metadata and JSAV slots are read only in the inspector.
5. Ctrl+K finds tools and local saves. Ctrl+O opens the file picker. The pause control stops workspace effects. **Settings** contains an optional switch for extra catalog artwork, effective the next time you launch Studio.

## PS5

Use only consoles, accounts and saves you control. Keep a second, independent backup. Returning a save can replace or remove console data. Do not delete a console original without a tested recovery option. Decline any transfer you cannot verify.

- **Connect GarlicSaves** starts device authorization in your browser. Sign in on garlicsaves.com and approve your installation. No credentials are included. The main workspace protects its installation key with Electron safeStorage on Windows. Revoke the installation in GarlicSaves if you retire the PC. Separate legacy services under Studio may require their own login. Prefer the main workspace for PS5 work.
- **My console** opens the built-in GarlicTransfer console selector. Your PS5 and PC must be on the same trusted LAN. Use current supported console firmware. Choose your PS5, check the account and follow the console's data transfer prompts. In **Pull saves**, filter the title list, select the saves and download. Let the console finish.
- **Save library** manages downloaded containers. Choose a supported save for **Decrypt & edit** or **Resign**. Check the target account carefully. **Copy to vault** keeps a separate snapshot of an open decrypted workspace.
- **Save tools** offers the external workflows for encrypted images and decrypted ZIPs or folders. Keep the entire decrypted tree, including required metadata. Use **Prepare encryption** from a vault entry or use **Encrypt** in Save tools, check the destination, then save and encrypt. A raw story slot alone might not contain everything needed to reconstruct a console save. If so, start from a complete decrypted copy of your own save and replace that one file.
- Use **Return saves** only with the intended compatible encrypted output and the correct title and user. Review the final confirmation. Stop if any account or title differs. Do not interrupt a running transfer.
- PS5 transfer is title-independent within GarlicTransfer's supported formats. Firmware, device authorization, network conditions, worker availability, file metadata and game-specific checks can all affect compatibility. There is no guarantee for every title. No live console or production account was used to test this build. Try a nonessential backed-up save first.

## Privacy and limits

File selection never automatically uploads the original or runs imported files. Unknown file types can be preserved and exported. Inputs are limited to 2 GiB and 4,096 files per import. Unsafe paths, links, duplicate names and password-protected archives are rejected. Decrypted story slots use Vice Custom's format and size checks. A backup is rechecked against its SHA-256 digest before export. Hashes detect accidental changes and do not prove authenticity.

Your files stay on your PC for local workflows. Remote save processing sends selected data to GarlicSaves and its workers. Account status, community features, catalog artwork and 3D models use online services. The 3D catalog defaults to savegarage.dev. Models may also come from six.mics.dev. Their availability can change. Windows needs a working graphics driver. No jailbreak payload is included. The publisher's app updaters are disabled in this edition.

The vault is under %APPDATA%\InfamousGTA6 Editor\Save vault. Studio data is under %LOCALAPPDATA%\InfamousGTA6 Studio. The default PS5 folder is Documents\InfamousGTA6 Editor\PS5. Studio may make dated copies in Downloads\InfamousGTA6 Copies. Decrypted files in those folders are sensitive. Keep them private. Uninstalling leaves local user data and backups in place.

## Credits and license

This independent work is a modified version of Vice Custom by NexusRisen and Save Garage. This is not the official version. It is not made, verified or supported by NotHGM. No affiliation with Sony, Rockstar Games or Take-Two Interactive is claimed.

Based on Save Garage by NotHGM (https://github.com/NotHGM/save-garage)

- Vice Custom v1.1.55, https://github.com/NexusRisen/Vice-Custom at fac627dc04fe4486703205c6ec6ad7944ba71dd9. Used the public source snapshot because the original ZIP was unavailable in this build environment.
- GarlicTransfer v0.4.27 by earthonion, https://github.com/earthonion/GarlicTransfer at 1703dfc7a386a502012b14d6e03890ace500a0b4. This modified build integrates its console and save workflows, with console transfer fixes from v0.4.32. The network services have separate operators.
- Infamous Helper (poc/local_worker), a renamed build of the GarlicTransfer v0.4.32 local helper, built on garlic-worker v1.6.6 by earthonion, https://github.com/earthonion/garlic-worker. Its startup code for newer firmware is from ps5upload v14.0.12 by PhantomPtr, https://github.com/phantomptr/ps5upload. GNU GPL v3; source and licence are included.
- InfamousFTP (poc/payloads), a modified ftpsrv by John Törnblom, https://github.com/ps5-payload-dev/ftpsrv, and nanoDNS 0.4a by Drakmor, https://github.com/drakmor/nanoDNS. GNU GPL v3; source and licences are included.
- New contributions include the shell, visual themes, animation, vault, safe archive intake, inspector, editor bridge, platform packaging and modified UI. The skull artwork was adapted from the user's logo. Tool illustrations were generated for this edition.
- Distributed under GNU GPL v3, with Save Garage's additional terms in infamous/NOTICE for the material they cover. No warranty. Keep those notices and the corresponding source with redistributions. See LICENSE, infamous/LICENSE, infamous/NOTICE, infamous/CREDITS.md, infamous/ui/art/CREDITS.md and the licenses folder. Third-party artwork, fonts, title data, icons, runtimes and libraries retain their own licenses. See the separately distributed source archive for rebuild information.

