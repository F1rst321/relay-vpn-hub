const fs = require('node:fs/promises');
const path = require('node:path');
const {createHash} = require('node:crypto');
const {execFileSync} = require('node:child_process');

// Reproducible engine, verified against the digest published with the GitHub release.
const VERSION = '1.12.25';
const SHA256 = '492df6eb97c4c749d45350d792ecece71278d83c4979149ba6a142765b8fc1d4';
async function main() {
  const root = path.join(__dirname,'..');
  const cache = path.join(root,'.cache');
  await fs.mkdir(cache,{recursive:true});
  const response = await fetch(`https://github.com/SagerNet/sing-box/releases/download/v${VERSION}/sing-box-${VERSION}-windows-amd64.zip`);
  if (!response.ok) throw new Error('Engine download failed: '+response.status);
  const data = Buffer.from(await response.arrayBuffer());
  if (createHash('sha256').update(data).digest('hex') !== SHA256) throw new Error('Engine checksum mismatch');
  const zip = path.join(cache,'sing-box.zip');
  const unpack = path.join(cache,'sing-box');
  await fs.writeFile(zip,data);
  await fs.mkdir(unpack,{recursive:true});
  execFileSync('tar.exe',['-xf',zip,'-C',unpack],{windowsHide:true});
  const source = path.join(unpack,`sing-box-${VERSION}-windows-amd64`);
  await fs.mkdir(path.join(root,'engine'),{recursive:true});
  await fs.copyFile(path.join(source,'sing-box.exe'),path.join(root,'engine','sing-box.exe'));
  for (const name of await fs.readdir(source)) if (/^LICENSE/i.test(name)) await fs.copyFile(path.join(source,name),path.join(root,'engine',name));
  console.log(`sing-box ${VERSION} ready (SHA-256 verified)`);
}
main().catch(e=>{console.error(e.message);process.exitCode=1;});
