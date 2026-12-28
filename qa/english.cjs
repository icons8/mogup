// The real tr() with the English dictionary, for tests that run interface files outside the browser.
const fs=require('node:fs'),path=require('node:path')
const read=file=>fs.readFileSync(path.join(__dirname,'..',file),'utf8')
const document={documentElement:{toggleAttribute(){}},addEventListener(){}}
module.exports=Function('document','localStorage',read('src/i18n.js')+'\n'+read('i18n/en.js')+'\nreturn {tr,english,inEnglish,englishName,storedLabel,builtInName,modelSize,dictionaries}')(document,{getItem:()=>null})
