import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'

// What the browser has and pdf.js asks for.
globalThis.DOMMatrix ??= class {}
globalThis.Path2D ??= class {}
globalThis.ImageData ??= class {}
Uint8Array.prototype.toHex ??= function() { return Buffer.from(this).toString('hex') }
Uint8Array.prototype.toBase64 ??= function() { return Buffer.from(this).toString('base64') }
Uint8Array.fromBase64 ??= text => new Uint8Array(Buffer.from(text,'base64'))
Map.prototype.getOrInsertComputed ??= function(key,make) { if(!this.has(key)) this.set(key,make(key)); return this.get(key) }

const read=file=>readFileSync(new URL('../../' + file,import.meta.url),'utf8')
const pdfjs=await import('../../assets/pdf.min.mjs')
pdfjs.GlobalWorkerOptions.workerSrc=new URL('../../assets/pdf.worker.min.mjs',import.meta.url).href
const {pdfShapes,pdfRefused,pdfLogos,pdfLogoSvg,pdfFonts,pdfFontFamily,pdfFills,samePdfLogo,pdfLogoForDark,pdfLogoForLight}=Function(read('src/romanize.js')+read('src/pdf-brand.js')+
  '\nreturn {pdfShapes,pdfRefused,pdfLogos,pdfLogoSvg,pdfFonts,pdfFontFamily,pdfFills,samePdfLogo,pdfLogoForDark,pdfLogoForLight}')()

// A small PDF: one content stream per page, fonts by name.
function pdf(streams, fonts=['ABCDEF+BrandSans-Bold','ABCDEF+BrandText-Regular'], extra='', catalog='') {
  const objects=[`<< /Type /Catalog /Pages 2 0 R ${catalog} >>`,
    `<< /Type /Pages /Count ${streams.length} /Kids [${streams.map((_,i)=>`${3+fonts.length+2*i} 0 R`).join(' ')}] >>`,
    ...fonts.map(name=>`<< /Type /Font /Subtype /Type1 /BaseFont /${name} >>`)]
  streams.forEach((stream,i)=>objects.push(
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 600 400] /Contents ${4+fonts.length+2*i} 0 R /Resources << /Font << ${fonts.map((_,n)=>`/F${n+1} ${3+n} 0 R`).join(' ')} >> ${extra} >> >>`,
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`))
  let out='%PDF-1.7\n'
  const at=objects.map((object,i)=>{ const start=out.length; out+=`${i+1} 0 obj\n${object}\nendobj\n`; return start })
  const start=out.length
  out+=`xref\n0 ${at.length+1}\n0000000000 65535 f \n${at.map(n=>String(n).padStart(10,'0')+' 00000 n \n').join('')}trailer\n<< /Size ${at.length+1} /Root 1 0 R >>\nstartxref\n${start}\n%%EOF`
  return new Uint8Array(Buffer.from(out,'latin1'))
}
async function pagesOf(data) {
  const doc=await pdfjs.getDocument({data:data.slice(),isEvalSupported:false,verbosity:0,maxImageSize:1}).promise
  const layers=await doc.getOptionalContentConfig(), pages=[]
  for(let n=1;n<=doc.numPages;n++) {
    const page=await doc.getPage(n), ops=await page.getOperatorList()
    const lookup=id=>[page.commonObjs,page.objs].find(store=>id && store.has(id))?.get(id)
    const {items}=await page.getTextContent(), text=items.map(x=>x.str).join(' '), view=page.getViewport({scale:1})
    pages.push({...pdfShapes(ops,pdfjs.OPS,view,lookup,group=>layers.isVisible(group)),n,text,refused:pdfRefused(items,view)})
  }
  await doc.destroy()
  return pages
}
// Two leaves and a drop, 120 points wide.
const mark=(x,y,color='0.1 0.4 0.8')=>`q 1 0 0 1 ${x} ${y} cm ${color} rg
  0 0 m 0 30 20 50 40 50 c 40 40 36 34 30 30 c 34 30 38 28 40 26 c 38 16 30 12 22 14 c 24 10 22 6 18 4 c 12 0 6 0 0 0 c f
  50 0 m 50 30 60 50 85 50 c 85 25 75 5 50 0 c f
  95 0 m 95 20 105 40 120 50 c 120 30 110 5 95 0 c f Q\n`
const text=(font,size,x,y,words,before='')=>`BT ${before} /F${font} ${size} Tf ${x} ${y} Td (${words}) Tj ET\n`
const body='The mark stands on its own with clear space around it and is never redrawn'
const book=pdf([
  '0.95 0.9 0.2 rg 0 0 600 400 re f\n'+mark(240,180),
  text(1,30,40,350,'Logo')+text(2,10,40,320,body)+'0.2 0.2 0.2 rg 300 100 220 160 re f\n'+mark(350,150,'1 1 1'),
  text(1,30,40,350,'Clear space')+text(2,10,40,320,body)+mark(240,120)+'0 0.6 0.3 rg 40 40 100 60 re f\n',
])

test('the repeated mark of a PDF is found without a model and stays a vector without a background', async()=>{
  const logos=pdfLogos(await pagesOf(book))
  assert.ok(logos.length>=1 && logos.length<=6)
  const [best]=logos
  assert.equal(best.shapes.length,3)
  assert.deepEqual(best.colors,['#1a66cc'])
  assert.deepEqual(logos[1].colors,['#ffffff'])
  const svg=pdfLogoSvg(best)
  assert.match(svg,/^<svg [^>]*viewBox="0 0 1000 416\.67"/)
  assert.equal(svg.match(/<path/g).length,3)
  assert.doesNotMatch(svg,/<rect|<image|#f2e633/)
})

test('fonts are called as people call them', async()=>{
  assert.deepEqual(pdfFonts(await pagesOf(book)),{heading:'Brand Sans',body:'Brand Text',all:['Brand Text','Brand Sans']})
  for(const [raw,name] of [['ABCDEF+SourceSansPro-SemiBold','Source Sans Pro'],['TheSansLight-Plain','The Sans'],['Gibson-Regular-Identity-H','Gibson'],
    ['TimesNewRomanPSMT','Times New Roman'],['TimesNewRoman\u0000\ufffd??','Times New Roman'],['ProximaNova-RegularIt','Proxima Nova'],['TestTiemposText-Medium','Tiempos Text'],
    ['IBMPlexSerif-Medium','IBM Plex Serif'],['HiddenHorzOCR',''],['Wingdings-Regular','']]) assert.equal(pdfFontFamily(raw),name)
})

test('colors come from the fills', async()=>{
  const pages=await pagesOf(book)
  assert.deepEqual(pdfFills(pages[0]),['#f2e633','#1a66cc'])
  assert.deepEqual(pdfFills(pages[2]),['#00994c','#1a66cc'])
})

test('a scan gives nothing, not even the fonts of its recognized text', async()=>{
  const scan=await pagesOf(pdf([1,2].map(()=>'q 600 0 0 400 0 0 cm BI /W 2 /H 2 /CS /G /BPC 8 ID abcd EI Q\n'+text(1,12,40,300,'Logo standards','3 Tr'))))
  assert.deepEqual(pdfLogos(scan),[])
  assert.deepEqual(pdfFonts(scan),{heading:'',body:'',all:[]})
  assert.deepEqual(scan.flatMap(pdfFills),[])
})

test('swatches, rules and tables are not a logo', async()=>{
  const chips=Array.from({length:6},(_,i)=>`0.${i+1} 0.3 0.6 rg ${40+90*i} 200 70 70 re f\n`).join('')
  const table=Array.from({length:8},(_,i)=>`0.5 w 40 ${40+15*i} m 560 ${40+15*i} l S\n`).join('')
  assert.deepEqual(pdfLogos(await pagesOf(pdf([text(1,30,40,350,'Logo colors')+chips+table,chips]))),[])
})

test('a mark cropped by an outline keeps the crop', async()=>{
  const cropped=(x,y)=>`q ${x} ${y} m ${x+60} ${y+90} l ${x+120} ${y} l h W n\n${mark(x,y)}Q\n`
  const [logo]=pdfLogos(await pagesOf(pdf([cropped(200,200),cropped(200,200),cropped(200,200)])))
  const svg=pdfLogoSvg(logo)
  assert.equal(svg.match(/<clipPath/g).length,1)
  assert.equal(svg.match(/<g clip-path="url\(#c0\)">/g).length,3)
  assert.equal(svg.match(/<\/g>/g).length,3)
})

test('a layer that is switched off is not read', async()=>{
  const hidden=`/OC /L0 BDC\n${mark(240,180)}EMC\n`
  // The layer has to be an object of its own to be switched off.
  const data=Buffer.from(pdf([hidden,hidden],['A'],'/Properties << /L0 8 0 R >>','/OCProperties << /OCGs [8 0 R] /D << /OFF [8 0 R] >> >>')).toString('latin1')
  assert.ok(data.includes('/OFF [8 0 R]'))
  const start=data.indexOf('xref\n'), object='8 0 obj\n<< /Type /OCG /Name (Old) >>\nendobj\n'
  const xref=data.slice(start,data.indexOf('trailer')).replace('0 8\n','0 9\n')+String(start).padStart(10,'0')+' 00000 n \n'
  const whole=data.slice(0,start)+object+xref+'trailer\n<< /Size 9 /Root 1 0 R >>\nstartxref\n'+(start+object.length)+'\n%%EOF'
  assert.deepEqual((await pagesOf(new Uint8Array(Buffer.from(whole,'latin1')))).map(p=>p.shapes.length),[0,0])
})

test('a page of thousands of shapes does not hold the window', ()=>{
  const shapes=Array.from({length:6000},(_,i)=>{ const x=i%100*6, y=Math.floor(i/100)*6; return {box:[x,y,x+4,y+4],kinds:'MLLLZ',path:[],plain:true,fill:'#112233',stroke:null,clips:[],cut:null,alpha:[1,1],line:1,order:i} })
  const start=performance.now()
  pdfLogos([{width:600,height:400,shapes,fonts:[],text:'',n:1}])
  assert.ok(performance.now()-start<1500)
})

test('a logo the model cuts out of the same place is not added twice', ()=>{
  const logos=[{entry:{page:3},box:[100,100,300,200]}]
  assert.equal(samePdfLogo(logos,3,[90,90,310,215]),logos[0])
  assert.equal(samePdfLogo(logos,4,[90,90,310,215]),undefined)
  assert.equal(samePdfLogo(logos,3,[500,100,700,200]),undefined)
})

test('the model adds to what is found, and its empty answer takes nothing away', async()=>{
  const source=read('src/brand-import.js'), cut=(from,to)=>source.slice(source.indexOf(from),source.indexOf(to))
  const analyze=answer=>{
    const picture=name=>({img:{close() {}},name,thumb:name,page:1})
    const drawing=()=>({logos:[{entry:{...picture('Logo'),svg:'<svg/>'},colors:['#1a66cc'],box:[100,100,300,200]},
      {entry:{...picture('Logo 2'),svg:'<svg/>',selected:false},colors:['#ffffff'],box:[500,100,700,200]}],fonts:{heading:'Brand Sans',body:'Brand Text'}})
    const run=Function('readPdfBrand','readBrandPages','samePdfLogo','tr','modelLabel','presentationPalette','explicitRGB','romanize',
      cut('async function analyzeBrand','// Contacts printed')+cut('function textContacts','async function loadPdf')+'\nreturn analyzeBrand')(
      async()=>drawing(),async()=>answer(picture),samePdfLogo,(key,values)=>key+(values?.message || ''),()=>'Model',()=>new Set(),()=>[],text=>text)
    return run([{n:1,text:''}],answer ? {model:'m'} : null,()=>true,()=>{})
  }
  const alone=await analyze(null)
  assert.deepEqual(alone.entries.map(e=>[e.name,e.selected]),[['Logo',undefined],['Logo 2',false]])
  assert.deepEqual([...alone.sampled],['#1a66cc'])
  const empty=await analyze(()=>({entries:[],colors:[],fonts:{heading:'',body:''}}))
  assert.deepEqual(empty.entries,alone.entries.map((e,i)=>({...e,img:empty.entries[i].img})))
  assert.deepEqual(empty.fonts,{heading:'Brand Sans',body:'Brand Text'})
  const failed=await analyze(()=>{ throw Error('offline') })
  assert.equal(failed.entries.length,2)
  assert.match(failed.notice,/offline/)
  const more=await analyze(picture=>({entries:[{...picture('White wordmark'),box:[495,95,705,205]},{...picture('Pattern'),box:[0,600,400,1000]}],colors:['#ff0000'],fonts:{heading:'Model Sans',body:''}}))
  assert.deepEqual(more.entries.map(e=>[e.name,!!e.svg,e.selected]),[['Logo',true,undefined],['White wordmark',true,undefined],['Pattern',false,undefined]])
  assert.deepEqual(more.fonts,{heading:'Model Sans',body:'Brand Text'})
  assert.deepEqual([...more.colors],['#ff0000'])
})

test('the colored logo of an earlier page is the best, not its black copy or a later lockup', async()=>{
  const lockup=(x,y,color)=>mark(x,y,color)+mark(x+130,y,color)
  const logos=pdfLogos(await pagesOf(pdf([
    text(1,30,40,350,'Logo')+mark(60,200,'0 0 0')+mark(360,200,'0.9 0.3 0.2'),
    text(1,30,40,350,'Logo: partners')+lockup(40,200,'0 0 0')+lockup(320,200,'0.9 0.3 0.2'),
  ])))
  assert.equal(logos[0].page.n,1)
  assert.deepEqual(logos[0].colors,['#e64c33'])
})

const brown='0.5 0.3 0.1', colorsOf=async streams=>pdfLogos(await pagesOf(pdf(streams))).map(g=>g.colors.join())

test('a logo from a page of bad examples is not taken', async()=>{
  const good=text(1,30,40,350,'Logo')+text(2,10,40,320,body)+mark(240,180)
  for(const title of ['Misuse','2.4 Logo misuse','Incorrect usage','Don\\222t','Do\\222s and don\\222ts','DO NOT','Unacceptable use','Things to avoid:'])
    assert.deepEqual(await colorsOf([good,text(1,30,40,350,title)+text(2,10,40,320,body)+mark(240,180,brown)]),['#1a66cc'],title)
  // Nothing but bad examples is not a logo at all.
  assert.deepEqual(await colorsOf([text(1,30,40,350,'Misuse')+mark(240,180,brown),text(1,30,40,350,'Misuse')+mark(240,180,brown)]),[])
})

test('a page that only mentions bad use keeps its logo', async()=>{
  const both=['#1a66cc','#804c1a']
  for(const page of [
    text(1,30,40,350,'Logo on color')+text(2,10,40,320,'Do not stretch it. Incorrect use harms the mark, misuse is forbidden'),
    text(1,30,40,350,'Logo on color')+text(2,10,40,320,'Misuse')+text(2,10,40,300,body),
    // A list of contents.
    text(1,30,40,350,'Contents')+text(2,14,40,320,'Logo')+text(2,14,40,300,'Incorrect usage')+text(2,14,40,280,'Typography')+text(2,14,40,260,'Photography and the tone of voice'),
    // The slogan of a brand.
    text(1,30,40,350,'Don\\222t wait for tomorrow')+text(2,10,40,320,body),
  ]) assert.deepEqual((await colorsOf([text(1,30,40,350,'Logo')+mark(240,180),page+mark(300,120,brown)])).sort(),both,page)
})

test('a smaller heading refuses what stands under it and nothing else', async()=>{
  const page=text(1,30,40,370,'Logo')+text(1,16,40,340,'Main version')+mark(60,270)+text(1,16,40,240,'Incorrect use')+text(2,10,40,220,body)+mark(60,150,brown)+
    text(1,16,40,120,'On color')+mark(60,40,'0.8 0.1 0.2')+text(1,16,340,240,'Correct use')+mark(360,150,'0.1 0.5 0.2')
  assert.deepEqual((await colorsOf([page,page])).sort(),['#1a66cc','#1a8033','#cc1a33'])
})

test('headings of bad examples are known in Russian too', ()=>{
  const view={width:600,height:400,transform:[1,0,0,-1,0,400]}, heading=str=>pdfRefused([{str,transform:[30,0,0,30,40,350],width:200}],view).length
  const said=codes=>codes.split(' ').map(word=>word.match(/../g).map(c=>String.fromCharCode(0x400+parseInt(c,16))).join('')).join(' ')
  // "Incorrectly", "This must not be done", "Unacceptable".
  for(const codes of ['1d353f403032383b4c3d3e35','22303a 3d353b4c374f','1d35343e3f434142383c3e']) assert.equal(heading(said(codes)),1,said(codes))
  // "Logo".
  assert.equal(heading(said('1b3e333e42383f')),0)
})

test('the mark without the name goes to the place of the symbol', async()=>{
  // One outline as a mark, and a name of five letters after it.
  const bolt=(x,y,k=1)=>`q ${k} 0 0 ${k} ${x} ${y} cm 0.1 0.4 0.8 rg 0 0 m 10 25 l 0 25 l 20 60 l 50 60 l 35 35 l 52 35 l 20 5 l 12 2 6 0 0 0 c f Q\n`
  const letter=(x,y)=>`0.1 0.4 0.8 rg ${x} ${y} m ${x} ${y+30} l ${x+8} ${y+30} l ${x+8} ${y+8} l ${x+18} ${y+8} l ${x+18} ${y+4} ${x+16} ${y} ${x+10} ${y} c f\n`
  const name=(x,y)=>[0,1,2,3,4].map(i=>letter(x+24*i,y)).join(''), full=bolt(40,200)+name(104,205), title=text(1,30,40,350,'Logo')
  const roles=async streams=>pdfLogos(await pagesOf(pdf(streams))).map(g=>[g.shapes.length,g.role || ''])
  assert.deepEqual(await roles([title+full,title+full,title+full,title+bolt(200,100,3),title+bolt(200,100,3)]),[[6,''],[1,'symbol']])
  // The full logo stays the main one, even when the mark is shown first and more often.
  assert.deepEqual(await roles([title+bolt(200,100,3),title+bolt(200,100,3),title+bolt(200,100,3),title+full,title+full]),[[6,''],[1,'symbol']])
  // The name under the mark is a logo, not a symbol. A mark that is all there is stays the logo.
  const stacked=(bolt(270,200)+name(238,160)).replaceAll('0.1 0.4 0.8','0.8 0.1 0.2')
  assert.deepEqual(await roles([title+full,title+full,title+stacked,title+stacked]).then(all=>all.map(([,role])=>role)),['',''])
  assert.deepEqual(await roles([title+bolt(200,100,3),title+bolt(200,100,3)]),[[1,'']])
})

test('one ink a shade apart on two pages gives one logo', async()=>{
  const logos=pdfLogos(await pagesOf(pdf([
    text(1,30,40,350,'Logo')+mark(60,200,'0.910 0.173 0.180'),
    text(1,30,40,350,'Logo')+mark(60,200,'0.914 0.173 0.176'),
  ])))
  assert.equal(logos.length,1)
})

test('white letters by a colored mark ask for a dark tile, black ones do not', ()=>{
  const drawing=(...colors)=>'<svg>'+colors.map((c,i)=>`<path d="M${i*20} 0L${i*20+10} 10" fill="${c}"/>`).join('')+'</svg>'
  assert.equal(pdfLogoForDark(drawing('#ffc134','#ffffff')),true)
  assert.equal(pdfLogoForDark(drawing('#e92c2d','#ffffff')),true)
  assert.equal(pdfLogoForDark(drawing('#e92c2d','#0c0d0c')),false)
  assert.equal(pdfLogoForDark(drawing('#ffffff','#191d23')),false)
  assert.equal(pdfLogoForDark(drawing('#ffc134')),false)
  // A white star inside a green ring.
  assert.equal(pdfLogoForDark('<svg><path d="M0 0L90 90" fill="#49a942"/><path d="M30 30L60 60" fill="#ffffff"/></svg>'),false)
  assert.equal(pdfLogoForDark('<svg><path d="M0 0L90 90" fill="none" stroke="#ffffff" stroke-width="2"/></svg>'),true)
})

test('dark letters by a bright mark ask for a light tile, white ones do not', ()=>{
  const drawing=(...colors)=>'<svg>'+colors.map((c,i)=>`<path d="M${i*20} 0L${i*20+10} 10" fill="${c}"/>`).join('')+'</svg>'
  assert.equal(pdfLogoForLight(drawing('#ffc134','#0f223e')),true)
  assert.equal(pdfLogoForLight(drawing('#b1b3b5','#211d1e')),true)
  assert.equal(pdfLogoForLight(drawing('#ffc134','#ffffff')),false)
  assert.equal(pdfLogoForLight(drawing('#ffffff')),false)
  assert.equal(pdfLogoForLight(drawing('#ffffff','#191d23')),false)
  assert.equal(pdfLogoForLight(drawing('#ffc134')),false)
  // Black letters on a yellow badge.
  assert.equal(pdfLogoForLight('<svg><path d="M0 0L90 90" fill="#ffc134"/><path d="M30 30L60 60" fill="#0c0d0c"/></svg>'),false)
})

test('the tile of a found logo follows its drawing, whoever asks first', () => {
  const uploads = new Map(), brandKits = []
  const pixels = (corner, middle) => Uint8ClampedArray.from({length: 2304}, (_, i) => (i >= 1152 && i < 1300 ? middle : corner)[i % 4])
  const kitTone = Function('uploads', 'brandKits', 'surface', read('src/romanize.js') + read('src/pdf-brand.js') + read('src/brand-kits.js') + '\nreturn kitTone')(uploads, brandKits, () => {
    let data
    return {drawImage(img) { data = img.data }, getImageData: () => ({data})}
  })
  const shape = (box, color) => `<path d="M${box[0]} ${box[1]}L${box[2]} ${box[3]}" fill="${color}"/>`
  const letters = '<svg>' + shape([0, 0, 90, 60], '#ffc134') + shape([0, 70, 90, 90], '#ffffff') + '</svg>'
  const found = {img: {data: pixels([0, 0, 0, 0], [255, 193, 52, 255])}, svg: letters, uploadId: 'a'}
  uploads.set('a', found.img)
  // The case asks by the picture alone, before the kit is there and after it.
  assert.equal(kitTone({uploadId: 'a'}), '')
  brandKits.push({entries: [found]})
  assert.equal(kitTone({uploadId: 'a'}), ' dark')
  assert.equal(kitTone({img: found.img}), ' dark')
  assert.equal(kitTone(found), ' dark')
  // After a reload the picture of the case may be another object.
  uploads.set('a', {data: found.img.data})
  assert.equal(kitTone({uploadId: 'a'}), ' dark')
  // The picture is bright on average, the letters are dark.
  assert.equal(kitTone({img: {data: found.img.data}, svg: letters.replace('#ffffff', '#0f223e')}), ' ink')
  // A logo with its own white paper stays on a white tile.
  const sheet = '<svg>' + shape([0, 0, 100, 100], '#ffffff') + shape([30, 30, 60, 60], '#e92c2d') + '</svg>'
  assert.equal(kitTone({img: {data: pixels([255, 255, 255, 255], [233, 44, 45, 255])}, svg: sheet}), ' paper')
  assert.equal(kitTone({img: {data: found.img.data}}), '')
})
