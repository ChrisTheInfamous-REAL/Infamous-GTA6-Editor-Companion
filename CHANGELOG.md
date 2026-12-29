# Changelog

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
