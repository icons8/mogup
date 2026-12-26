// Builds the Debian package from dist/Mogup-linux-x64 on any system with dpkg-deb.
import {execFileSync as run} from 'node:child_process'
import {chmodSync,copyFileSync,cpSync,lstatSync,mkdirSync,mkdtempSync,readFileSync,readdirSync,rmSync,symlinkSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'

const {version}=JSON.parse(readFileSync('package.json'))
const dir=mkdtempSync(join(tmpdir(),'mogup-deb-'))
// An .icns file is a list of blocks: four letters of type, the length, a PNG.
function icons(file){
  const bytes=readFileSync(file),found={}
  for(let at=8;at<bytes.length;at+=bytes.readUInt32BE(at+4))
    found[bytes.toString('latin1',at,at+4)]=bytes.subarray(at+8,at+bytes.readUInt32BE(at+4))
  return {128:found.ic07,256:found.ic08,512:found.ic09}
}
try {
  for (const path of ['DEBIAN','opt','usr/bin','usr/share/applications','usr/share/doc/mogup'])
    mkdirSync(join(dir,path),{recursive:true})
  cpSync('dist/Mogup-linux-x64',join(dir,'opt/mogup'),{recursive:true})
  symlinkSync('/opt/mogup/mogup',join(dir,'usr/bin/mogup'))
  for(const [size,png] of Object.entries(icons('../tauri-metal/icons/icon.icns'))){
    const path=join(dir,'usr/share/icons/hicolor',size+'x'+size,'apps')
    mkdirSync(path,{recursive:true})
    writeFileSync(join(path,'mogup.png'),png)
  }
  copyFileSync('../../NOTICE',join(dir,'usr/share/doc/mogup/copyright'))
  writeFileSync(join(dir,'usr/share/applications/mogup.desktop'),`[Desktop Entry]
Type=Application
Name=Mogup
GenericName=Mockup Editor
Exec=/usr/bin/mogup
Icon=mogup
StartupWMClass=mogup
Terminal=false
Categories=Graphics;3DGraphics;
`)
  // The same permissions whatever the umask of the machine that builds.
  let size=0
  for(const entry of readdirSync(dir,{recursive:true,withFileTypes:true})){
    if(entry.isSymbolicLink())continue
    const path=join(entry.parentPath,entry.name),stat=lstatSync(path)
    chmodSync(path,entry.isDirectory()||stat.mode&0o100?0o755:0o644)
    size+=entry.isFile()?stat.size:0
  }
  chmodSync(dir,0o755)
  // Chromium's sandbox where the system does not let ordinary programs make user namespaces.
  chmodSync(join(dir,'opt/mogup/chrome-sandbox'),0o4755)
  // On Ubuntu 24.04 plain libasound2 brings an OSS stand-in the app does not start with.
  writeFileSync(join(dir,'DEBIAN/control'),`Package: mogup
Version: ${version}
Section: graphics
Priority: optional
Architecture: amd64
Installed-Size: ${Math.ceil(size/1024)}
Maintainer: Icons8 LLC <support@icons8.com>
Homepage: https://github.com/icons8/mogup
Depends: libgtk-3-0, libnss3, libxss1, libxtst6, libasound2t64 | libasound2, libgbm1, libnotify4, libdrm2, libx11-xcb1, libxkbcommon0, libgl1, libvulkan1, xdg-utils
Description: Mogup desktop mockup editor
 Create 3D scenes and branded mockups, manage projects and export images.
`)
  run('dpkg-deb',['--root-owner-group','-Zgzip','-z5','--build',dir,'dist/Mogup-amd64.deb'], {stdio:'inherit'})
} finally {rmSync(dir,{recursive:true,force:true})}
