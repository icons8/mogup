const {test}=require('node:test'),a=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm')
const c=vm.createContext({products:{toteCotton:{material:'fabric'},can:{material:'metal'},device:{material:'plastic',device:true}},MOGUP_ANGLE_COAT_V1:true,tr:require('../../qa/english.cjs').tr})
for(const f of ['any-material','cloth-finishes','packaging-finishes','catalog-finishes'])vm.runInContext(fs.readFileSync('src/'+f+'.js','utf8'),c)
test('mixed frames keep all and only active final material disclosures',()=>{
 const items=[{kind:'toteCotton',textileId:'linen'},{kind:'can',surfaceFinishId:'film.mica'},{kind:'can',catalogFinishId:'brushed'}]
 const args=items.map(o=>({items:[o]}))
 const got=Array.from(c.cyclesMaterialFallbacks(args))
 a.deepEqual(got,['textile-weave:base-material','stock-mesostructure:base-coating'])
 const msg=c.materialFallbackText(got);for(const word of ['weave','Microstructure','PNG'])a.ok(msg.includes(word),word)
 a.deepEqual(Array.from(c.cyclesMaterialFallbacks([{items:[{...items[0],hidden:true},{...items[1],hidden:true},{...items[2],kind:'device'},{kind:'can',catalogFinishId:'chrome'}]}])),[])
})
test('tint and artwork untouched while choosing and clearing different catalog families',()=>{
 const art={color:'#ca2c57',cap:'#a2013a',ring:'#824bad',logo:'user-asset',layers:{logo:{x:35,sx:.53}}}, o={...structuredClone(art),kind:'can'}
 for(const id of ['soft','steel','turned','brushed','leaf','ocean','zinc','chrome']){a.ok(c.setCatalog(o,id));for(const k of Object.keys(art))a.deepEqual(o[k],art[k]);}
 a.ok(c.selectShellFinish(o,'shell.enamel'));a.equal(c.catalogRecipe(o),null);c.setCatalog(o,'steel');a.equal(c.selectedShellFinish(o),false)
})
