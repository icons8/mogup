// Sandboxed, one typed request channel; never expose require, generic IPC or evaluation.
const {contextBridge,ipcRenderer}=require('electron')
let installed=false
if(process.argv.includes('--mogup-share-scene-preload'))contextBridge.exposeInMainWorld('mogupLocalScene',{invalidate(){ipcRenderer.send('mogup-scene:invalidated')},listen(handler){
  if(installed||typeof handler!=='function')return
  installed=true
  ipcRenderer.on('mogup-scene:request',async(_event,m)=>{
    let result
    try{result=await handler(m.op,m.args)}catch{result={ok:false,error:'UNAVAILABLE'}}
    ipcRenderer.send('mogup-scene:result',{id:m.id,result})
  })
}})

// Damaged project storage: five fixed requests, no paths or arguments from the page.
if(process.argv.includes('--mogup-storage-preload'))contextBridge.exposeInMainWorld('mogupStorage',{
  check:()=>ipcRenderer.invoke('mogup-storage:action','check'),
  setAside:()=>ipcRenderer.invoke('mogup-storage:action','setAside'),
  setAsideUnreadable:()=>ipcRenderer.invoke('mogup-storage:action','setAsideUnreadable'),
  reveal:()=>ipcRenderer.invoke('mogup-storage:action','reveal'),
  told:()=>ipcRenderer.invoke('mogup-storage:action','told')
})

// The question before the window closes: the page is asked and gives one of four fixed answers.
let exitListening=false
if(process.argv.includes('--mogup-exit-preload'))contextBridge.exposeInMainWorld('mogupExit',{
  listen(handler){
    if(exitListening||typeof handler!=='function')return
    exitListening=true
    ipcRenderer.on('mogup-exit:ask',(_event,ending,again)=>{handler(ending===true,again===true)})
  },
  answer(value){if(['shown','close','stay','saved'].includes(value))ipcRenderer.send('mogup-exit:answer',value)}
})

// Dedicated typed control for the synthetic Dot chat; no generic IPC.
if(process.argv.includes('--mogup-dot-v3-preload'))contextBridge.exposeInMainWorld('mogupDot',{
  referenceImagesVersion:1,
  status:()=>ipcRenderer.invoke('mogup-dot:action','status'),
  reconnect:()=>ipcRenderer.invoke('mogup-dot:action','reconnect'),
  restart:()=>ipcRenderer.invoke('mogup-dot:action','restart'),
  pairing:()=>ipcRenderer.invoke('mogup-dot:action','pairing'),
  consent:enabled=>ipcRenderer.invoke('mogup-dot:action','consent',enabled),
  delegation:()=>ipcRenderer.invoke('mogup-dot:action','delegation'),
  saveDelegation:p=>ipcRenderer.invoke('mogup-dot:action','saveDelegation',p),
  submit:(prompt,visit,imageRequestId,backend,referenceImages)=>ipcRenderer.invoke('mogup-dot:action','submit',{prompt,visit,...(referenceImages?{referenceImages}:{}), ...(imageRequestId?{imageRequestId,imageBackend:backend==='app'?'mogup_chatgpt_image':'dot_gpt_image'}:{})}),
  job:id=>ipcRenderer.invoke('mogup-dot:action','job',id),
  cancel:id=>ipcRenderer.invoke('mogup-dot:action','cancel',id),
  disconnect:()=>ipcRenderer.invoke('mogup-dot:action','disconnect')
})
