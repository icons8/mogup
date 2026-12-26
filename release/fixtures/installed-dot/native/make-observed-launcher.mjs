// Builds a separate fixture bootstrap staging *source*, never a release or an editor ASAR.
import {readFile,mkdir,writeFile,copyFile} from 'node:fs/promises'
import {join} from 'node:path'
import {pathToFileURL} from 'node:url'
import {need} from '../../../compatibility/dot-promotion-proof.mjs'
const before='    const {start}=await import(entry.href)',after='    await candidate?.accept()',callBefore='    const fixtureWitness=await observeImportBegin(entry,candidate?.version)',callAfter='    await observeImportAccepted(fixtureWitness)'
export function instrumentOrdinaryLaunch(src){
 need(src.split(before).length===2&&src.split(after).length===2&&src.indexOf(before)<src.indexOf(after),'updated launcher requires a fresh instrumentation review')
 return "import {observeImportBegin,observeImportAccepted} from './bootstrap-witness.mjs'\n"+src.replace(before,callBefore+'\n'+before).replace(after,after+'\n'+callAfter)
}
export async function createFixtureBootstrapSource(out){
 const src=await readFile(new URL('../../../../native/desktop/launch.mjs',import.meta.url),'utf8'),code=instrumentOrdinaryLaunch(src)
 await mkdir(out,{recursive:false,mode:0o700})
 await writeFile(join(out,'launch.mjs'),code,{flag:'wx',mode:0o600})
 await copyFile(new URL('./bootstrap-witness.mjs',import.meta.url),join(out,'bootstrap-witness.mjs'))
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 need(process.argv.length===3,'usage: NEW_EMPTY_FIXTURE_BOOTSTRAP_SOURCE_DIR')
 await createFixtureBootstrapSource(process.argv[2]);console.log('FIXTURE_LAUNCHER_SOURCE_ONLY_NO_APP_OR_RELEASE')
}
