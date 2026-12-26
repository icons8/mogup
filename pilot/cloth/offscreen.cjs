const {app,BrowserWindow}=require('electron')
app.setPath('userData',process.env.TEST_PROFILE)
for(const [k,v] of [['headless',''],['ozone-platform','headless'],['use-angle','swiftshader'],['use-gl','angle'],['enable-unsafe-swiftshader','']])app.commandLine.appendSwitch(k,v)
app.whenReady().then(()=>{const w=new BrowserWindow({width:1440,height:900,show:false,webPreferences:{offscreen:true}});global.win=w;w.loadURL('data:text/html,<title>'+process.env.TEST_MARKER+'</title>')})
