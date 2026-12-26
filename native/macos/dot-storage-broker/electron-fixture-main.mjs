// Synthetic Electron test only. Coupled to a temporary public Apple test Keychain/isolated HOME.
import {app}from'electron';import {join}from'node:path';import{homedir}from'node:os';import{mkdirSync,writeFileSync,realpathSync,existsSync}from'node:fs'
import {openBrokerClient}from'./broker-client.mjs';import{migrateLegacyRecord,openBrokerRecordStore}from'./broker-store.mjs';import{createHash}from'node:crypto';import cfg from'./fixture-config.json' with {type:'json'}
const digest=b=>createHash('sha256').update(b).digest('hex')
if(homedir()!==cfg.home||realpathSync.native(cfg.home)!==cfg.home||!cfg.home.includes('mogup-e62-'))process.exit(19)
const isolated=join(cfg.home,'appData');mkdirSync(isolated,{recursive:true,mode:0o700});app.setPath('appData',isolated);app.setPath('userData',isolated);app.setPath('sessionData',isolated);app.setAppLogsPath(join(isolated,'logs'))
async function main(){await app.whenReady();app.dock?.hide()
 const request=openBrokerClient({sha:cfg.sha,requirement:cfg.req,verifier:join(process.resourcesPath,'dot-verify-peer')})
 const deviceId='fixture_peer_device',binding='private-tunnel:'+digest('fixture_binding'),device=digest(deviceId)
 const dir=join(cfg.home,'legacy-fixture');mkdirSync(dir,{recursive:true,mode:0o700})
 const opt={dir,binding,device,request},mode=process.argv.at(-1)
 if(mode==='denied'){try{await request({op:'status'});throw Error('EXPECTED_DENIAL')}catch(e){if(!['DOT_BROKER_DENIED','DOT_BROKER_PEER_DENIED'].includes(e.message))throw e};return}
 if(mode==='import'){const state={version:1,deviceId,ownerBinding:binding,subscription:{id:'synthetic_task',url:'https://example.invalid/events',signingKey:Buffer.alloc(32,1).toString('base64'),pairingHash:digest('pair'),expires:Date.now()+86400000,verifiedAt:Date.now(),previousSigningKey:null,previousUntil:null},activeFrameConsent:true};writeFileSync(join(dir,'connection.enc'),'fake-legacy-record',{mode:0o600,flag:'wx'});await migrateLegacyRecord({...opt,safeStorage:{decryptStringAsync:async b=>{if(b.toString()!=='fake-legacy-record')throw Error('BAD_FIXTURE');return{result:JSON.stringify(state)}}}})}
 const api=await openBrokerRecordStore(opt);if(api.load().subscription.id!=='synthetic_task'||!api.load().activeFrameConsent)throw Error('WRONG_DEVICE_OR_STATE')
 if(mode==='read'){await api.saveActiveFrameConsent(false);if(api.load().activeFrameConsent||!existsSync(join(dir,'connection.revoked')))throw Error('REVOCATION_FAILED')}
}
main().then(()=>{console.log('ELECTRON_FIXTURE_PASS');app.exit(0)},e=>{console.error('ELECTRON_FIXTURE_FAIL',String(e.message).replaceAll(cfg.home,'<fixture-home>').slice(0,250),e.stack?.split('\n').slice(1,3).join(' '));app.exit(2)})
