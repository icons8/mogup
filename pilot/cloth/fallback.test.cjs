const{test}=require('node:test'),a=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const ctx=vm.createContext({products:{toteCotton:{material:'fabric'},can:{material:'metal'}},MOGUP_ANGLE_COAT_V1:true,tr:require('../../qa/english.cjs').tr});
for(const f of ['src/fine-paper.js','src/cloth-finishes.js','src/packaging-finishes.js','src/any-material.js'])vm.runInContext(fs.readFileSync(f,'utf8'),ctx)
const testScenes=items=>JSON.parse(vm.runInContext('JSON.stringify(cyclesMaterialFallbacks('+JSON.stringify(items.map(items=>({items})))+'))',ctx))
const j={kind:'toteCotton',textileId:'jersey'},p={kind:'can',surfaceFinishId:'film.mica'}
test('Cycles discloses only actively visible compatible finishes, per selected shot',()=>{
 a.deepEqual(testScenes([[j,p]]),['textile-weave:base-material'])
 a.deepEqual(testScenes([[j],[p]]),testScenes([[p,j,j]]))
 for(const variant of [{hidden:true},{glass:true},{kind:'can'},{kind:'unknown'},{textileId:'felt'},{textileId:'unknown'}])a.deepEqual(testScenes([[{...j,...variant}]]),[])
 a.deepEqual(testScenes([[p]]),[]);a.deepEqual(testScenes([[j]]),['textile-weave:base-material'])
})
test('the warning names the weave; no warning on the base material',()=>{
 a.equal(vm.runInContext('materialFallbackText([])',ctx),'')
 const text=vm.runInContext('materialFallbackText(["textile-weave:base-material"])',ctx)
 for(const word of ['weave','PNG','ray tracing off'])a.ok(text.includes(word),word)
})
