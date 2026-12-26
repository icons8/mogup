// Build once and retain exact immutable bytes across versions. Requires public SPKI only.
import {readFile,writeFile,mkdir,chmod}from'node:fs/promises'
import {resolve,join,basename}from'node:path';import {execFileSync,spawnSync}from'node:child_process';import{createHash,createPublicKey}from'node:crypto'
const [directory,rootFile]=process.argv.slice(2),out=resolve(directory??'');if(basename(out)!=='stage-immutable-dot-broker-v1'||!rootFile)throw Error('EXPLICIT_PRIVATE_STAGE_REQUIRED')
await mkdir(out,{mode:0o700});const root=(await readFile(rootFile,'utf8')).trim(),der=Buffer.from(root,'base64'),pk=createPublicKey({key:der,type:'spki',format:'der'})
if(pk.asymmetricKeyType!=='ed25519'||der.length!==44||pk.export({type:'spki',format:'der'}).toString('base64')!==root)throw Error('NOT_PUBLIC_ED25519')
const generated=join(out,'BrokerRoot.swift');await writeFile(generated,'import Foundation\nenum BrokerRoot { static let publisherKey=Data(['+[...der.subarray(12)].join(',')+']) }\n')
const src=resolve('../../native/macos/dot-storage-broker'),spec=[['mogup-dot-storage','Broker.swift'],['mogup-dot-migrate','MigrationLauncher.swift']],docs={}
for(const [name,main]of spec){const b=join(out,name);execFileSync('/usr/bin/xcrun',['swiftc','-O','-suppress-warnings',...[main,'Vault.swift','Issuer.swift','Peer.swift'].map(x=>join(src,x)),generated,'-o',b],{stdio:'ignore'});await chmod(b,0o700);execFileSync('/usr/bin/codesign',['-f','-s','-','--identifier','studio.mogup.'+name+'.v1','--options','runtime',b],{stdio:'ignore'});execFileSync('/usr/bin/codesign',['--verify','--strict',b],{stdio:'ignore'});const s=spawnSync('/usr/bin/codesign',['-dv','--verbose=4',b],{encoding:'utf8'}),h=/CDHash=([a-f0-9]{40})/.exec(s.stderr);if(s.status!==0||!h)throw Error('UNSEALED');docs[name]={sha:createHash('sha256').update(await readFile(b)).digest('hex'),requirement:'cdhash H"'+h[1]+'"'}}
await writeFile(join(out,'immutable-receipt.json'),JSON.stringify({schema:1,publisherSPKISHA:createHash('sha256').update(der).digest('hex'),files:docs},null,2),{mode:0o600})
console.log('IMMUTABLE_BROKER_AND_MIGRATOR_SEALED')
