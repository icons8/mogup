import test, {mock} from 'node:test'
import assert from 'node:assert/strict'
import {EventEmitter} from 'node:events'
import {attachExitQuestion} from '../../server/exit-question.mjs'

const origin='http://127.0.0.1:1', tick=()=>new Promise(setImmediate)
function stand(t,{ready=true,again=()=>false}={}) {
  mock.timers.enable({apis:['setTimeout']})
  t.after(()=>mock.timers.reset())
  const log=[], ipcMain=new EventEmitter, mainFrame={}
  const web=Object.assign(new EventEmitter,{mainFrame,crashed:false,url:origin+'/',isDestroyed:()=>false,isCrashed:()=>web.crashed,getURL:()=>web.url,
    send:(name,ending,again)=>log.push(ending?'save':again?'asked to restart':'asked')})
  const win=Object.assign(new EventEmitter,{webContents:web,isDestroyed:()=>false})
  const boxes=[], dialog={showMessageBox:(_win,options)=>new Promise(resolve=>{
    boxes.push(resolve); log.push(options.noLink?options.buttons[1]==='Restart' && options.message==='Restart Mogup?'?'restart box':'box':'box in two languages'); options.signal.addEventListener('abort',()=>{log.push('box gone');resolve({response:0})}) })}
  const exit=attachExitQuestion({win,ipcMain,dialog,origin,ready:()=>ready,again,show(){},leave:shutdown=>{log.push(shutdown?'left for good':'left')},stay:()=>{log.push('stayed')}})
  return {log,web,win,exit,ipcMain,
    // The cross of the window. True: it stays open.
    cross(){let kept=false;win.emit('close',{preventDefault(){kept=true}});return kept},
    // Windows asks whether the session may end. True: it has to wait.
    windowsEnds(){let kept=false;exit.hold({preventDefault(){kept=true}});return kept},
    say:(value,event={})=>ipcMain.emit('mogup-exit:answer',{sender:web,senderFrame:mainFrame,...event},value),
    async wait(ms){mock.timers.tick(ms);await tick()},
    async choose(response){boxes.at(-1)({response});await tick()}}
}

test('the page agrees: Mogup closes, and only once',t=>{
  const s=stand(t)
  assert.equal(s.cross(),true);s.say('close');s.say('close')
  assert.deepEqual(s.log,['asked','left'])
  assert.equal(s.cross(),false);assert.equal(s.exit.ask(),false)
})
test('the window of the page is an answer: the system box does not come while the person thinks',async t=>{
  const s=stand(t)
  s.cross();s.say('shown');await s.wait(600000)
  assert.deepEqual(s.log,['asked'])
  s.say('stay');assert.deepEqual(s.log,['asked','stayed'])
  assert.equal(s.cross(),true);s.say('shown');s.say('close')
  assert.deepEqual(s.log.slice(2),['asked','left'])
})
test('a page that hangs: one system box, Stay keeps Mogup, Close closes it',async t=>{
  const s=stand(t)
  s.cross();await s.wait(3999);assert.deepEqual(s.log,['asked'])
  await s.wait(1);s.cross();s.exit.ask();assert.deepEqual(s.log,['asked','box'])
  await s.choose(0);assert.deepEqual(s.log.slice(2),['stayed'])
  s.say('close');assert.equal(s.log.at(-1),'stayed','a late answer after Stay closes nothing')
  s.cross();await s.wait(4000);await s.choose(1);assert.deepEqual(s.log.slice(3),['asked','box','left'])
})
test('a page that hangs after it has shown its window',async t=>{
  const s=stand(t)
  s.cross();s.say('shown');s.cross();await s.wait(4000)
  assert.deepEqual(s.log,['asked','asked','box'])
})
test('a page that wakes up takes the word back from the system box',async t=>{
  const s=stand(t)
  s.cross();await s.wait(4000);s.say('shown');await tick()
  assert.deepEqual(s.log,['asked','box','box gone'])
  s.say('close');assert.equal(s.log.at(-1),'left')
})
test('a page that has crashed, before the question and during it',async t=>{
  const s=stand(t)
  s.web.crashed=true;assert.equal(s.cross(),true);assert.deepEqual(s.log,['box'])
  await s.choose(0);s.web.crashed=false
  s.cross();s.say('shown');s.web.emit('render-process-gone');await s.choose(1)
  assert.deepEqual(s.log,['box','stayed','asked','box','left'])
})
test('Stay in the system box counts also when the page answers late and then crashes; a new cross asks again',async t=>{
  const s=stand(t)
  s.cross();await s.wait(4000);await s.choose(0);s.say('shown');s.web.emit('render-process-gone');await tick()
  assert.deepEqual(s.log,['asked','box','stayed']);assert.equal(s.exit.asked(),false)
  s.cross();s.say('shown');s.web.emit('render-process-gone');await tick()
  assert.deepEqual(s.log.slice(3),['asked','box'])
})
test('before a new start the question is about a restart, and an ordinary one after Cancel',async t=>{
  let restart=true
  const s=stand(t,{again:()=>restart})
  s.exit.ask();await s.wait(4000);await s.choose(0);restart=false;s.cross()
  assert.deepEqual(s.log,['asked to restart','restart box','stayed','asked'])
})
test('nothing is asked before the window is shown',t=>{
  const s=stand(t,{ready:false})
  assert.equal(s.cross(),false);assert.equal(s.exit.ask(),false);s.exit.end();assert.deepEqual(s.log,[])
})
test('only this window at its own address answers',t=>{
  const s=stand(t)
  s.cross();s.say('close',{sender:{}});s.say('close',{senderFrame:{}});s.web.url='https://example.com/';s.say('close');s.web.url=origin+'/'
  s.say('open');s.say({});assert.deepEqual(s.log,['asked'])
  s.win.emit('closed');assert.equal(s.ipcMain.listenerCount('mogup-exit:answer'),0)
})
test('a shutdown: the page saves, there is no box, and a slow page does not hold it',async t=>{
  let s=stand(t)
  s.exit.end();s.say('saved');assert.deepEqual(s.log,['save'],'saving alone does not close Mogup')
  assert.equal(s.exit.ask(),true);s.say('saved');assert.deepEqual(s.log,['save','save','left'])
  mock.timers.reset();s=stand(t)
  s.exit.end();s.exit.ask();await s.wait(1500);assert.deepEqual(s.log,['save','save','left'])
  mock.timers.reset();s=stand(t)
  s.exit.end();await s.wait(10000);s.exit.ask();assert.deepEqual(s.log,['save','asked'],'the shutdown was stopped: Mogup asks again')
  mock.timers.reset();s=stand(t)
  s.exit.end();s.say('saved');s.cross();assert.deepEqual(s.log,['save','asked'],'the cross is of a person: it asks at once')
  s.say('shown');s.exit.end();s.say('saved');assert.equal(s.log.at(-1),'save');s.say('close');assert.equal(s.log.at(-1),'left')
})
test('Windows shuts down: it waits for the page to save, once, and then Mogup closes without a restart',async t=>{
  let s=stand(t)
  assert.equal(s.windowsEnds(),true);assert.deepEqual(s.log,['save'])
  assert.equal(s.windowsEnds(),true);assert.equal(s.cross(),true);assert.equal(s.exit.ask(),true);assert.deepEqual(s.log,['save'])
  await s.wait(1900);assert.deepEqual(s.log,['save'],'the page is busy with its first drawing')
  s.say('saved');s.say('saved');await s.wait(4000);assert.deepEqual(s.log,['save','left for good'])
  assert.equal(s.windowsEnds(),false)
  mock.timers.reset();s=stand(t)
  s.windowsEnds();await s.wait(3999);s.windowsEnds();assert.deepEqual(s.log,['save'])
  await s.wait(1);assert.deepEqual(s.log,['save','left for good'],'a page that hangs: the second event does not make the wait longer')
})
test('Windows shuts down while the question is open: no answer but the saving one counts',async t=>{
  let s=stand(t)
  s.cross();s.say('shown');s.windowsEnds();s.say('shown');s.say('stay');assert.deepEqual(s.log,['asked','save'])
  await s.wait(4000);assert.deepEqual(s.log,['asked','save','left for good'])
  mock.timers.reset();s=stand(t)
  s.cross();await s.wait(4000);s.windowsEnds();await tick();assert.deepEqual(s.log,['asked','box','box gone','save'])
  s.web.emit('render-process-gone');assert.equal(s.log.at(-1),'left for good')
})
test('Windows shuts down and there is nothing to wait for: a crashed page, a window that is not shown yet',t=>{
  let s=stand(t)
  s.web.crashed=true;assert.equal(s.windowsEnds(),false)
  mock.timers.reset();s=stand(t,{ready:false})
  assert.equal(s.windowsEnds(),false);assert.deepEqual(s.log,[])
})
