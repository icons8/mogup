// Only the catalogue, preview and chosen asset are requested. Search terms stay local.
let havenAssets
const havenTerms = {
  2:'bag, hat, shirt, cap, mug, shoe, ball', 3:'box, carton, packaging, container', 4:'bottle, gallon, can, jar',
  5:'laptop, monitor, television, computer, phone, tablet', 6:'sign, billboard, poster, street light',
  7:'book, paper, card, document, magazine', 8:'pen, pencil, binder, notebook, desk, office',
  9:'mug, cup, kettle, plate, bowl, dish, teapot, wine glass',
  laptop:'laptop', phone:'phone', dishes:'mug, cup, glass, bowl, plate', paper:'book, paper, card', web:'screen, monitor',
}
// Stems of Russian queries as romanize() writes them
const havenWords = {NOUT:'laptop',MAKBUK:'laptop',KNIG:'book',BUTYL:'bottle',KOROB:'box',KRUZH:'mug',CHASH:'cup',STAK:'glass',
  TELEFON:'phone',KAMER:'camera',SUM:'bag',STUL:'chair',STOL:'table',SVET:'lamp',RUCHK:'pen',EKRAN:'screen',MONITOR:'monitor',PAPK:'binder'}
// Whole words, also in the plural: "mug" is not in "smugglers". When there are none, words that begin so: "lapt" is not finished yet
function havenFound(assets, text) {
  const plain=text=>text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim()
  const words=text.split(',').map(plain).filter(Boolean)
    .map(s=>havenWords[Object.keys(havenWords).find(prefix=>romanize(s).startsWith(prefix))] || s)
  if (!words.length) return assets
  const find=ends=>assets.filter(a=>{
    const has=' '+plain(a.name+' '+a.tags)+' '
    return words.some(x=>ends.some(end=>has.includes(' '+x+end)))
  })
  const found=find([' ','s ','es '])
  return found.length ? found : find([''])
}
function findMore() {
  return btn('haven',icon('Search',14)+tr('haven.searchPolyHaven'),'outline findMore')
}
async function havenRequest(id) {
  const response = await fetch('/haven', {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({id})})
  if (!response.ok) throw Error((await response.json()).error)
  return response
}
async function havenBrowser() {
  if (location.protocol === 'file:') return modal(tr('haven.polyHavenModels'), '<p>'+tr('haven.openMogupCommandToDownload')+'</p><a target="_blank" rel="noreferrer" href="https://polyhaven.com/models">'+tr('haven.openCatalog')+'</a>',null)
  const group = page === 'editor' ? (libraryTab==='screens'?5:productCategories[libraryTab]) : folder || category
  const terms = havenTerms[group] || (typeof group==='string' && group!=='custom'?group:'')
  modal(tr('haven.freeModelsPolyHaven'),
    '<div class="havenSearch"><input id="havenQuery" aria-label="'+tr('haven.searchPolyHaven2')+'" type="search" placeholder="'+tr('haven.allModelsForExampleLaptop')+'">'+
    '<button class="outline" id="havenAll">'+tr('haven.allModels')+'</button></div>'+
    '<small>'+tr('haven.glb1kCc0NoLayout')+'</small>'+
    '<small id="havenStatus" role="status">'+tr('haven.loadingTheCatalog')+'</small><div id="havenResults"></div>', null)
  const query=$('#havenQuery'), grid=$('#havenResults'), status=$('#havenStatus')
  query.value=terms
  query.select()
  // sent: the file the status is about. An answer about any other one comes too late to be shown.
  let pending=false, sent=null
  function show() {
    sent=null
    const items=havenFound(havenAssets,query.value)
    status.textContent=items.length?tr('haven.found')+' · '+items.length:tr('haven.noMatchesTryAnEnglish')
    grid.innerHTML=items.map(a=>'<article><img loading="lazy" alt="" referrerpolicy="no-referrer" src="https://cdn.polyhaven.com/asset_img/thumbs/'+a.id+'.png?width=256&height=256">'+
      '<a class="clip" href="https://polyhaven.com/a/'+a.id+'" target="_blank" rel="noreferrer" title="'+esc(a.name)+'">'+esc(a.name)+'</a>'+
      '<button class="outline" data-glb="'+a.id+'">'+tr('haven.downloadGlb')+'</button></article>').join('')
    grid.scrollTop=0
  }
  try {
    havenAssets ??= await (await havenRequest('')).json()
    if (!grid.isConnected) return
    show()
  } catch {
    status.textContent=tr('haven.theCatalogIsUnavailableCheck')
    grid.innerHTML=btn('haven',tr('haven.tryAgain'),'outline')
    return
  }
  query.oninput=show
  $('#havenAll').onclick=()=>{query.value=''; show(); query.focus()}
  grid.onclick=async e=>{
    const button=e.target.closest('[data-glb]')
    if (!button || pending) return
    const id=button.dataset.glb
    pending=true
    sent=null
    button.textContent=tr('haven.downloading')
    status.textContent=''
    grid.inert=true
    query.disabled=$('#havenAll').disabled=true
    try {
      const blob=await (await havenRequest(id)).blob()
      const link=document.createElement('a')
      link.href=URL.createObjectURL(blob)
      link.download=id+'.glb'
      sent=link
      status.textContent=tr('export.sentToDownloads')+' · '+link.download
      sentFiles.set(link.href,kept=>{
        if (sent===link) status.textContent=kept?tr('haven.inDownloadsMb',{download:link.download,value:(blob.size/1048576).toFixed(1)}):tr('export.notSaved')+' · '+link.download
      })
      link.click()
      setTimeout(()=>URL.revokeObjectURL(link.href),30000)
    } catch (err) { status.textContent=err.message || tr('haven.theDownloadFailedTryAgain') }
    finally {
      pending=false
      button.textContent=tr('haven.downloadGlb')
      grid.inert=false
      query.disabled=false
      if(grid.isConnected) $('#havenAll').disabled=false
    }
  }
}
