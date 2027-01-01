# Changelog

## v1.6.1 (January 1, 2027)

- Maintenance update.

## v1.6.0 (December 31, 2026)

- The payload list checks for updates to Leonida Enhanced Edition (leonida-ee.elf).
- Screenshots can be closed again (button or click the picture). The Modded/Community Vehicles cards and search row take less room.
- Forge uploads are smaller cards in a grid. Badges are green (working on PS5), yellow (waiting) and red (crashing or not approved). Staff can mark a car broken (needs the new server file). Reject no longer shows on approved uploads unless they are reported.
- The Forge shows uploads waiting for approval at the top of "Everything" for staff, and refreshes every 10 seconds.
- Mod Lab ride height now stops at +45 (was +60). The Sky-High Lifted 54s preset uses +45.
- Encrypting a save over one with the same name now works after you accept the replacement. The old save is kept in the backup folder.

## v1.5.0 (December 29, 2026)

### Added
- InfamousJB: the PS5 14.42 payload set is now covered by **Check for updates**, with **Get missing payloads** to download the ones you don’t have.
- InfamousJB: the payload list is grouped, searchable and collapsible. Favourite payloads, or use **Organise** to reorder, regroup and remove them.

### Fixed
- The 3D preview now shows parts added, swapped or removed under **All parts & compare cars**, including parts from other cars.
- Changing the plate or upgrades of a personal vehicle that isn’t in a numbered garage spot no longer fails.
- InfamousJB: file names with accents or other non-English characters are now written correctly to the PS5.

## v1.4.0 (December 29, 2026)

### New
- **The Infernal Circle** (first stage): Discord sign-in, your own username, a profile, roles, announcements and a member admin panel.
- **The Forge** in The Infernal Circle: share GTA saves and car, outfit, handling and garage codes, with screenshots, likes, reports and staff approval. Shared saves carry the game data only.
- A **Support Discord** button in Help & support, on the Infernal Circle page and in Settings.
- GTA VI Studio's tabs are now **Import/Export** and **Modded/Community Vehicles**, with community cars at the top. Modded cars can also be posted from the Infernal Circle page, and both lists refresh by themselves.
- **Community Modded Vehicles** in GTA VI Studio: post a car from a garage, a parking spot or pasted XML, and add members' cars straight into your open save.
- **Sign out** always shows in the Discord settings card.
- Discord sign-in now uses TheInfamousBot.
- InfamousJB saves now **download to a folder you choose**. **Download all** puts all of a game's saves together.
- **Delete all** in the Save vault, on the GTA VI Studio page and in Studio's Recent Saves, with a confirmation first.
- **InfamousJB Save Manager (Garlic SaveMgr integration):** one-click download and launch of `garlic-savemgr.elf` (port 8082) with full save reading (`param.sfo`, users, PS5/PS4/USB/backup saves), **Add whole save** (decrypted folder, decrypted single/multi-slot ZIP, encrypted PS5 save, encrypted PS4 `sdimg_*` + `.bin` with Account ID resign prompt, registered into `savedata.db`), **Mount & Browse** file inspector inside any save, **Pull to Save Vault** (1-click decrypt into InfamousGTA6's local Save Vault), whole-title encrypted/decrypted backups, USB dump/import, and single-save or whole-title deletion (disk + `savedata.db`). Keeps FTP fallback when SaveMgr is not running.

### Fixed
- InfamousJB no longer shows update notices for payloads included with the app. They update when the app does.

### Good to know
- Community features need the community server to be online.
- Cars you post or add from the community have not all been tried on a PS5. Back up your save first.
- The Mac downloads have not been tried on a Mac.

## v1.3.0 (December 29, 2026)

### New
- **Cloud Vault:** private GarlicSaves cloud backups (up to 25 GB and 500 backups, depending on your GarlicSaves account). Upload a file or ZIP, send a copy from your Save Vault, pull it back, add notes and delete.
- **Save DB:** its own tab for community saves on GarlicSaves. Search by game name or Title ID, then **Pull to Vault** or **Save ZIP**.
- **GarlicWorker** tab in InfamousJB: see whether it is running, start and stop it, keep it running, and read its log, with a live log that refreshes every 5 seconds.

### Safety fix
- A PS5 upload now stops at once if the console asks for a global registry change (the GarlicTransfer 0.4.33 fix).

### Good to know
- Cloud Vault and Save DB need GarlicSaves connected.
- GarlicWorker and the safety fix have not been tried on a PS5.
- The Mac downloads have not been tried on a Mac.

## v1.2.1 (December 29, 2026)

### Fixed
- The sidebar still showed v1.1.0. It now always shows the installed version.
- The v1.2.0 portable ZIP was packed with its files one folder too deep.

## v1.2.0 (December 28, 2026)

### New: InfamousJB, for jailbroken PS5 (firmware up to 14.42)
- Its own tab, with **Find my PS5** and live status for the loader, FTP server, helper and transfer keys. Transfers for official firmware are still there.
- **Saves:** browse by user and game, back up and replace.
- **Files:** browse, upload, download, rename, delete, make folders and replace files.
- **Edit files on the PS5** up to 256 MB, as text or hex, with pages and whole-file search. The previous version is backed up on your PC.
- **Payloads:** keep a library, launch and stop payloads, set a startup group and check for newer versions.
- Includes **Infamous Helper** (based on GarlicTransfer's helper by earthonion), **InfamousFTP** (based on ftpsrv by John Törnblom) and **nanoDNS** 0.4a by Drakmor.

### Fixed
- Returning a save on Windows could report "closed the connection before any save data was sent" after the PS5 had received it.
- The app now waits 3 more seconds before closing a finished transfer, so the PS5 can get to its restart.
- Importing a Leonida vehicle XML into an empty spot no longer fails for cars with no record to copy, such as the Dump.

### Good to know
- The return-save fix has been confirmed on a PS5.
- The file manager and editor, payload controls and XML Dump import have not been confirmed on a PS5. Adding the Dump this way is experimental.
- Keep backups of your saves. Using a jailbroken PS5 online risks a ban.
