// Closing Mogup: the page is asked first, because only it knows what is not saved and can save it.
// again: Mogup is about to start anew, so the question is about a restart.
// The page gets one question and gives one of four fixed answers: shown (its window is on screen), close, stay, saved.
export function attachExitQuestion({win,ipcMain,dialog,origin,ready,show,leave,stay=()=>{},again=()=>false,wait=4000,endingWait=1500,holdWait=4000}) {
  const web=win.webContents, trusted=event=>event.sender===web && event.senderFrame===web.mainFrame && web.getURL()===origin+'/'
  // asking: no answer yet. shown: the person is looking at the window of the page. left: Mogup is closing.
  // held: Windows is shutting down and waits until the page has saved. Then Mogup closes, whatever else happens.
  // stayed: the person has chosen Stay in the system box and has not tried to close Mogup since.
  let state='idle', timer, system=null, ending=null, held=false, stayed=false
  function settle(next) {
    clearTimeout(timer)
    system?.abort()
    system=null
    state=next
  }
  function go() {
    if(state==='left')return
    settle('left')
    leave(held)
  }
  function remain() {
    settle('idle')
    stay()
  }
  // The page hangs, has crashed or cannot save in time: the person must be able to close Mogup without it.
  async function askInstead() {
    clearTimeout(timer)
    if(system || state==='left')return
    const box=system=new AbortController()
    show()
    const {response}=await dialog.showMessageBox(win,{type:'warning',buttons:['Stay',again()?'Restart':'Close'],defaultId:0,cancelId:0,signal:box.signal,
      noLink:true, // or Windows shows its own Close, in the language of the system, next to the English Stay
      message:again()?'Restart Mogup?':'Close Mogup?',detail:'Mogup is not responding. Changes that are not saved yet will be lost.'}).catch(()=>({response:0}))
    if(system!==box)return // the page has answered in the meantime
    system=null
    if(response===1)return go()
    stayed=true
    remain()
  }
  // True while the page has the word: Mogup must not close yet.
  function ask() {
    // A window that is not shown yet holds nothing to save.
    if(state==='left' || !ready() || win.isDestroyed())return false
    if(held)return true
    if(ending) {
      if(web.isCrashed())return false
      state='asking'
      clearTimeout(timer)
      timer=setTimeout(go,endingWait)
      web.send('mogup-exit:ask',true)
      return true
    }
    show()
    if(system)return true
    stayed=false
    state='asking'
    if(web.isCrashed()) { void askInstead(); return true }
    clearTimeout(timer)
    timer=setTimeout(askInstead,wait)
    web.send('mogup-exit:ask',false,again())
    return true
  }
  function answer(event,value) {
    if(state==='left' || web.isDestroyed() || !trusted(event))return
    if(held && value!=='saved' && value!=='close')return
    if(value==='shown')settle('shown')
    // Without a question there is nothing to answer: the system box was closed and the page woke up after that.
    else if(state==='idle')return
    else if(value==='close' || (value==='saved' && state==='asking'))go()
    else if(value==='stay')remain()
  }
  ipcMain.on('mogup-exit:answer',answer)
  web.on('render-process-gone',()=>{
    if(held)go()
    // The page answered after Stay and showed its window: nobody needs to choose Stay twice, the editor just opens again.
    else if(stayed && state==='shown')settle('idle')
    else if(state==='asking' || state==='shown')void askInstead()
  })
  win.on('close',event=>{
    // The cross is pressed by a person: the shutdown was stopped.
    clearTimeout(ending)
    ending=null
    if(ask())event.preventDefault()
  })
  win.on('closed',()=>{ settle('left'); clearTimeout(ending); ipcMain.removeListener('mogup-exit:answer',answer) })
  return {
    ask,
    // Closing is being decided, or decided already.
    asked:()=>state!=='idle',
    // The computer is shutting down or the person is signing out: no questions, the page only saves what it can.
    end() {
      if(state==='left' || !ready() || web.isCrashed())return
      clearTimeout(ending)
      // Another program may stop the shutdown, and then Mogup asks again.
      ending=setTimeout(()=>{ending=null},10000)
      web.send('mogup-exit:ask',true)
    },
    // Windows ends Mogup right after this event unless it is refused. So Mogup refuses, saves and closes by itself.
    hold(event) {
      if(state==='left' || !ready() || web.isCrashed())return // nothing to save: Windows may go on
      event.preventDefault()
      if(held)return
      held=true
      clearTimeout(ending)
      settle('asking')
      // Why 4 s: the first drawing of a frame keeps the page busy for up to 2 s, and with 1.5 s a slow computer lost a new frame.
      // Meanwhile Windows says that Mogup prevents the restart and then goes on by itself. With a page that hangs this takes all 4 s.
      timer=setTimeout(go,holdWait)
      web.send('mogup-exit:ask',true)
    },
  }
}
