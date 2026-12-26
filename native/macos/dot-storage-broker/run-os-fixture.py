"""Standalone synthetic macOS QA, no personal permissions or source fetch at runtime.
Pass a pristine public Apple Security kc-keychain-file-helpers.c test_keychain binary.
No SecKeychainCreate, default queries, user profile, tunnel, GUI or personal secret.
"""
import subprocess,pathlib,json,sys,os,hashlib,re,base64,tempfile,shutil,plistlib
root=pathlib.Path(__file__).resolve().parent;electron='--electron' in sys.argv
def run(*cmd,**kw):return subprocess.run(cmd,check=True,**kw)
def digest(b):return hashlib.sha256(b).hexdigest()
def pin(p):
 r=run('/usr/bin/codesign','-dv','--verbose=4',str(p),capture_output=True)
 return 'cdhash H"'+re.search(rb'CDHash=([0-9a-f]{40})',r.stderr).group(1).decode()+'"'
def main():
 b=pathlib.Path(sys.argv[1]).read_bytes();assert digest(b)=='87a34479ff2f4f9fd8c6c982a9e461f637a7bd9b88e82b03f3e765a58bf77582'
 with tempfile.TemporaryDirectory(prefix="mogup-e62-")as tmp:
  d=pathlib.Path(tmp).resolve();os.chmod(d,0o700);kc=d/'PeerFixture.keychain-db';kc.write_bytes(b);kc.chmod(0o600)
  node=shutil.which('node')
  if not node:raise RuntimeError('Pinned test Node must be available on the disposable worker PATH')
  tmpkey=d/'synthetic-root.pem'
  gen="const{publicKey,privateKey}=require('node:crypto').generateKeyPairSync('ed25519');require('node:fs').writeFileSync(process.argv[1],privateKey.export({type:'pkcs8',format:'pem'}),{mode:384});process.stdout.write(publicKey.export({type:'spki',format:'der'}))"
  pub=run(node,'-e',gen,str(tmpkey),capture_output=True).stdout[-32:]
  generated=d/'BrokerRoot.swift';generated.write_text('import Foundation\nenum BrokerRoot{static let publisherKey=Data('+str(list(pub))+');static let testKeychain='+json.dumps(str(kc))+ ';static let testPolicy='+json.dumps(str(d/'allowance.json'))+';static let testIssuers='+json.dumps(str(d/'issuers.json'))+'}')
  broker=d/'fixed-broker';run('swiftc','-suppress-warnings','-D','BROKER_OS_FIXTURE','-D','BROKER_AUTH_FIXTURE',str(root/'Issuer.swift'),str(root/'Vault.swift'),str(root/'Peer.swift'),str(root/'Broker.swift'),str(generated),'-o',str(broker));run('/usr/bin/codesign','-s','-','-f','--identifier','example.mogup.storage.fixture',str(broker),capture_output=True);bpin=pin(broker)
  if electron:
   home=d/'test-home';bdir=home/'.local/share/mogup-dot-broker-v1';bdir.mkdir(parents=True,mode=0o700)
   shutil.copyfile(broker,bdir/'mogup-dot-storage');(bdir/'mogup-dot-storage').chmod(0o700)
   cache=next((pathlib.Path.home()/'Library/Caches/electron').glob('*/electron-v45.8.2-darwin-arm64.zip')).parent
   run('swiftc',str(root.parents[2]/'dot-runtime/verify-peer.swift'),'-o',str(d/'dot-verify-peer'));run('/usr/bin/codesign','-fs','-',str(d/'dot-verify-peer'),capture_output=True)
   (d/'fixture-config.json').write_text(json.dumps({'home':str(home),'sha':digest(broker.read_bytes()),'req':bpin,'cache':str(cache)}))
  parents=[]
  for i in ('A','B'):
   if electron:
    run(node,str(root/'package-electron-fixture.mjs'),str(d),i)
    app=pathlib.Path((d/('app-path-'+i)).read_text());exe=app/'Contents/MacOS'/('Mogup Test Runtime '+i);parents.append((app,exe,pin(app),digest((app/'Contents/Resources/app.asar').read_bytes())));continue
   app=d/('fixture'+i+'.app');c=app/'Contents';m=c/'MacOS';r=c/'Resources';m.mkdir(parents=True);r.mkdir();exe=m/'Fixture';asar=r/'app.asar';asar.write_bytes(('app'+i).encode())
   (c/'Info.plist').write_bytes(plistlib.dumps({'CFBundleIdentifier':'example.mogup.test.runtime.'+i,'CFBundleExecutable':'Fixture','CFBundlePackageType':'APPL','CFBundleVersion':'1'}))
   run('swiftc','-parse-as-library','-D',('SECOND_PARENT' if i=='B' else 'FIRST_PARENT'),str(root/'FixtureParent.swift'),'-o',str(exe));run('/usr/bin/codesign','-fs','-',str(app),capture_output=True);parents.append((app,exe,pin(app),digest(asar.read_bytes())))
  wrapper=d/'approved-fixture-launcher';wrapped=d/'FixtureLauncher.swift'
  wrapped.write_text('import Foundation\nlet p=Process();p.executableURL=URL(fileURLWithPath:CommandLine.arguments[1]);p.arguments=Array(CommandLine.arguments.dropFirst(2));try p.run();p.waitUntilExit();exit(p.terminationStatus)\n')
  run('swiftc',str(wrapped),'-o',str(wrapper));run('/usr/bin/codesign','-fs','-',str(wrapper),capture_output=True)
  def signJson(obj,path):
   data=json.dumps(obj,separators=(',',':')).encode();inp=d/'fixture-policy.bin';inp.write_bytes(data)
   sig=run(node,'-e',"const f=require('fs');process.stdout.write(require('crypto').sign(null,f.readFileSync(process.argv[1]),f.readFileSync(process.argv[2])))",str(inp),str(tmpkey),capture_output=True).stdout
   path.write_text(json.dumps({'payload':base64.b64encode(data).decode(),'signature':base64.b64encode(sig).decode()}));path.chmod(0o600)
  program={'path':str(wrapper),'sha':digest(wrapper.read_bytes()),'requirement':pin(wrapper)}
  signJson({'version':1,'expires':3000000000000,'device':digest(b'fixture_peer_device'),'launchers':[program,{**program,'path':str(d/'never-valid')}]},d/'issuers.json')
  def policy(i):
   app,exe,req,h=parents[i];p={'version':2,'expires':3000000000000,'expectedDeviceDigest':digest(b'fixture_peer_device'),'runtime':{'bundle':str(app),'requirement':req,'asarSHA':h}}
   data=json.dumps(p,separators=(',',':')).encode();inp=d/'fixture-policy.bin';inp.write_bytes(data)
   sig=run(node,'-e',"const f=require('fs');process.stdout.write(require('crypto').sign(null,f.readFileSync(process.argv[1]),f.readFileSync(process.argv[2])))",str(inp),str(tmpkey),capture_output=True).stdout
   path=d/'allowance.json';path.write_text(json.dumps({'payload':base64.b64encode(data).decode(),'signature':base64.b64encode(sig).decode()}));path.chmod(0o600)
  def invoke(i,mode,wrapped=True):
   cmd=[str(wrapper)] if wrapped else []
   cmd+=[str(parents[i][1])]
   if electron:cmd+=['--user-data-dir='+str(home/'appData'),'--disable-background-networking','--disable-sync','--disable-breakpad','--password-store=basic',mode]
   else:cmd+=[str(broker),bpin,mode]
   env={'HOME':str(home),'PATH':'/usr/bin:/bin'}if electron else None
   run(*cmd,timeout=30,env=env)
  policy(0);invoke(0,'denied',False);invoke(0,'import');invoke(1,'denied');policy(1);invoke(1,'read');invoke(0,'denied');assert pin(broker)==bpin
  print('FIXED_BROKER_NATIVE_TWO_SIGNED_PARENT_ROTATION_AND_COLD_KEYCHAIN_OK')
if __name__=='__main__':main()
