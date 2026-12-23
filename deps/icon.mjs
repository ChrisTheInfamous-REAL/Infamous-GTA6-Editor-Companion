import * as ResEdit from 'resedit';
import * as PE from 'pe-library';
import fs from 'node:fs';
const exe=PE.NtExecutable.from(fs.readFileSync('deps/win32/electron.exe'),{ignoreCert:true});
const res=PE.NtExecutableResource.from(exe);
const ico=ResEdit.Data.IconFile.from(fs.readFileSync('src/infamous.ico'));
ResEdit.Resource.IconGroupEntry.replaceIconsForResource(res.entries,1,1033,ico.icons.map(x=>x.data));
const vi=ResEdit.Resource.VersionInfo.fromEntries(res.entries)[0];
vi.setFileVersion(1,0,0,0,1033);
vi.setProductVersion(1,0,0,0,1033);
vi.setStringValues({lang:1033,codepage:1200},{FileDescription:'InfamousGTA6 Editor',ProductName:'InfamousGTA6 Editor',InternalName:'InfamousGTA6 Editor',OriginalFilename:'InfamousGTA6 Editor.exe',CompanyName:'Infamous',LegalCopyright:'InfamousGTA6 Editor contributors and upstream authors. See licenses.'});
vi.outputToResourceEntries(res.entries);res.outputResource(exe);
fs.writeFileSync('build/win/InfamousGTA6 Editor.exe',Buffer.from(exe.generate()));

