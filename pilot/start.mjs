import {app} from 'electron'
import {resolve} from 'node:path'
import {start} from '../dist/pilot/main.mjs'

app.setPath('userData',resolve('dist/pilot', process.env.MOGUP_TEST ? 'test-profile' : 'profile'))
if (process.platform==='darwin') app.commandLine.appendSwitch('enable-features','CADisplayLinkInGpu')
app.whenReady().then(()=>start({dir:app.getPath('userData'),version:'0.2.29',port:43861,trial:true})).catch(e=>{console.error(e);app.exit(1)})
