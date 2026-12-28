// Layout and copy stay separate so a user can reflow the same label without an AI call.
const backLabelPending = new WeakSet(), backLabelErrors = new WeakMap()
const backMarkets = {neutral:'No specific region',eu:'European Union',ru:'Russia',us:'USA',mixed:'Mixed · RU / EN',intl:'Other country…'}
// New labels offer only the four general regions. Keep historical identifiers for saved artwork.
const newBackMarkets = ['neutral','eu','us','intl']
// Old labels name their language in English or in Russian; amounts may use either set of units.
const isLanguage = (value,code) => [code,...['en','ru'].map(locale=>new Intl.DisplayNames(locale,{type:'language'}).of(code))]
  .some(name=>name.toLowerCase()===value.trim().toLowerCase())
const russianUnits = Object.fromEntries(Object.entries({g:'gram',kg:'kilogram',ml:'milliliter',l:'liter'}).map(([short,unit])=>
  [short,new Intl.NumberFormat('ru',{style:'unit',unit}).formatToParts(1).find(part=>part.type==='unit').value]))
const amountUnits = Object.entries(russianUnits).flat().sort((a,b)=>b.length-a.length).join('|')
function labelMarket(d) {
  if (Object.hasOwn(backMarkets,d.market)) return d.market
  if (!d.language) return /\p{Script=Cyrillic}/u.test(d.text||'') ? 'ru' : 'us'
  return isLanguage(d.language,'en') ? 'us' : isLanguage(d.language,'ru') ? 'ru' : 'intl'
}
function backLabelPanel(o) {
  if (!supportsBackLabel(o.kind)) return ''
  const d = o.backLabelDraft || o.backLabel || {}
  const toggle = o.backLabelOpen
    ? '<button class="rowButton" data-do="backLabelToggle" aria-expanded="true">'+rowContent('Tag',tr('backLabel.backLabel'))+'</button>'
    : btn('backLabelToggle',icon('Tag',16)+(o.backLabel ? tr('backLabel.editBackLabel') : tr('backLabel.addBackLabel')),'outline')
  if (!o.backLabelOpen) return '<div class="backLabel" data-unfold="backLabel">'+toggle+'</div>'
  const market = labelMarket(d)
  // A historical market is shown only while it belongs to the active saved label/draft.
  const markets = newBackMarkets.includes(market) ? newBackMarkets : [...newBackMarkets, market]
  const options = markets.map(v =>
    '<option value="'+v+'"'+(market===v?' selected':'')+(newBackMarkets.includes(v)?'':' data-legacy-market')+'>'+builtInName(backMarkets[v])+'</option>').join('')
  return '<div class="backLabel" data-unfold="backLabel">'+toggle+'<div class="backLabelFields">' +
    '<label>'+tr('backLabel.product')+'<input id="backLabelProduct" maxlength="200" placeholder="'+tr('backLabel.almondChocolates')+'" value="'+esc(d.product||'')+'"></label>' +
    '<label>'+tr('backLabel.country')+'<select id="backLabelMarket">'+options+'</select></label>' +
    '<label id="customCountry"'+(labelMarket(d)==='intl'?'':' hidden')+'>'+tr('backLabel.countryOrRegion')+'<input id="backLabelCountry" maxlength="90" list="backCountries" placeholder="'+tr('backLabel.forExampleJapan')+'" value="'+esc(d.country||'')+'"></label>' +
    '<datalist id="backCountries">'+['United Kingdom','Germany','France','Italy','Japan'].map(name=>'<option value="'+name+'" label="'+builtInName(name)+'">').join('')+'</datalist>' +
    '<button class="primary" data-do="backLabelGenerate"' + (backLabelPending.has(o) ? ' disabled' : '') + '>' + icon('Sparkles',16) + (backLabelPending.has(o) ? tr('backLabel.generating') : tr('backLabel.generateAndLayOut')) + '</button>' +
    '<small class="backLabelError" role="alert">'+esc(backLabelErrors.get(o)||'')+'</small>' +
    groupHeader('backLabelNotes',tr('backLabel.instructions'),'Comment',(d.note||'').trim())+section('<textarea rows="3" id="backLabelNote" aria-label="'+tr('backLabel.instructionsForAgent')+'" maxlength="500" placeholder="'+tr('backLabel.forExampleTwoLanguages180')+'">'+esc(d.note||'')+'</textarea>')+'</details>' +
    groupHeader('backLabelContent',tr('backLabel.packagingText'),'Type',d.amount||'')+section('<textarea id="backLabelText" aria-label="'+tr('backLabel.packagingText')+'" rows="6" maxlength="1800" placeholder="'+tr('backLabel.nameIngredientsAndStorage')+'">'+esc(d.text||'')+'</textarea>' +
    '<div class="backPair"><label>'+tr('backLabel.weightVolume')+'<input id="backLabelAmount" placeholder="'+tr('backLabel.250G')+'" maxlength="24" value="'+esc(d.amount||'')+'"></label>' +
    '<label>'+tr('backLabel.barcode')+'<select id="backLabelSide"><option value="right">'+tr('backLabel.right')+'</option><option value="left"'+(d.side==='left'?' selected':'')+'>'+tr('backLabel.left')+'</option></select></label></div>' +
    '<small>'+tr('backLabel.dataAndBarcodeAreFor')+'</small>')+'</details>' +
    '</div></div>'
}
function backLabelDraft(o) {
  if (!o.backLabelDraft) {
    const shape=products[o.kind]?.shape || o.kind
    const product=['bottle','can','cup'].includes(shape) ? english('backLabel.fruitDrink')
      : products[o.kind]?.category==='merch' ? englishName(products[o.kind].name) || english('backLabel.accessory') : english('backLabel.almondChocolates2')
    const sample={product, market:'eu', side:'right', note:'', design:2, font:'Geist'}
    const label=o.backLabel || {...sample,...localBackLabel(sample)}
    o.backLabelDraft={...label,rect:{...(label.rect || defaultBackRect)}}
  }
  const d=o.backLabelDraft
  d.market = labelMarket(d)
  return d
}
function updateLabelInput(el,o) {
  const key = {backLabelProduct:'product',backLabelCountry:'country',backLabelMarket:'market',backLabelText:'text',backLabelNote:'note',backLabelAmount:'amount',backLabelSide:'side'}[el.id]
  if (!key || !o) return false
  const shown={note:'backLabelNotes',amount:'backLabelContent'}[key]
  const value=shown && document.querySelector('[data-group="'+shown+'"] > summary > .groupValue')
  if (value) value.textContent=el.value.trim()
  const d=backLabelDraft(o)
  if (!el.dataset.backHistory) { record(); el.dataset.backHistory='1' }
  d[key]=el.value
  if (key==='market') {
    // Changing an old market is explicit; it must not remain a choice for this new selection.
    if (newBackMarkets.includes(d.market)) el.querySelector('[data-legacy-market]')?.remove()
    document.getElementById('customCountry').hidden=d.market!=='intl'
    if (d.market==='intl') document.getElementById('backLabelCountry').focus()
  }
  if (key==='market' || key==='side' || key==='amount') d.design=2
  backLabelErrors.delete(o)
  const error=document.querySelector('.backLabelError')
  if (error) error.textContent=''
  // Keep incomplete input editable without destroying the last printable label.
  if (d.text?.trim() && labelCanvas(o,d)) o.backLabel={...d,rect:{...d.rect}}
  else {
    const msg=tr('backLabel.keepLastPrintable')
    backLabelErrors.set(o,msg); if(error) error.textContent=msg
  }
  draw()
  markDirty()
  return true
}
document.addEventListener('focusout',e=>{if(e.target.dataset?.backHistory)delete e.target.dataset.backHistory})
function localBackLabel(d) {
  const p=d.product.trim(), market=labelMarket(d)
  // Russian stems are the way romanize() writes them: UPPERCASE, so they never meet an English name.
  // The lookbehinds keep the letters TS and SCH from completing a stem.
  const latin=romanize(p)
  const drink=/drink|juice|tea|water|coffee/i.test(p) || /NAPIT|(?<!T)SOK|LIMONAD|(?<!S)CHAJ|VODA|KOFE/.test(latin)
  const candy=/candy|chocolate|truffle|praline/i.test(p) || /KONFET|SHOKOLAD|PRALINE|TRYUFEL/.test(latin)
  const cosmetic=/cream|shampoo|soap|lotion/i.test(p) || /KREM|SHAMPUN|MYL|KOSMET/.test(latin)
  const almond=/almond/i.test(p) || /MINDAL/.test(latin)
  // The US label is in English, so a name in another script gives way to a general one.
  const title=market==='us' && /[^\p{Script=Latin}\p{Script=Common}\p{Script=Inherited}]/u.test(p)
    ? candy?'Chocolate assortment':drink?'Beverage':cosmetic?'Body care':'Product details' : p
  const copy=candy
    ? ['Ingredients: sugar, cocoa mass, cocoa butter, milk powder'+(almond?', almonds':'')+', vanilla.', 'Store in a cool, dry place. Best before date on base.']
    : drink ? ['Ingredients: water, fruit juice, sugar.', 'Refrigerate after opening.']
    : cosmetic ? ['Directions: apply to damp skin and rinse.', 'Keep away from sunlight.']
    : ['Storage', 'Keep dry. See base for production date and batch.']
  const text=[title,...copy].join('\n\n')
  const qty=(d.note+' '+p).match(new RegExp('\\d+(?:[.,]\\d+)?\\s*(?:'+amountUnits+')(?!\\p{L})','iu'))?.[0]
  return {text,amount:qty||d.amount||(drink?'330 ml':cosmetic?'200 ml':'250 g'),
    market,side:/left/i.test(d.note)?'left':/right/i.test(d.note)?'right':d.side,
    facts:candy?[540,32,56,7,30]:drink?[42,0,10.5,0,240]:null}
}
function parseBackLabel(raw) {
  let value
  try { value=JSON.parse(raw.trim().replace(/^\x60{3}(?:json)?\s*|\s*\x60{3}$/gi,'')) } catch {}
  const {text, amount, facts, side}=value||{}
  if (typeof text!=='string' || !text.trim() || text.length>1800 || typeof amount!=='string' || !amount.trim() || amount.length>24 ||
    (facts!=null && !(Array.isArray(facts) && facts.length===5 && facts.every((n,i)=> Number.isFinite(n) && n>=0 && n<=(i===0?1000:i===4?2000:100)) && facts[4]>0)))
    throw Error(tr('backLabel.couldNotReadTheLabel'))
  return {text:text.trim(),amount:amount.trim(),facts:facts||null,
    side:side==='left'?'left':'right'}
}
async function generateBackLabel(o) {
  const d=backLabelDraft(o)
  if (!d.product.trim() || (d.market==='intl' && !d.country?.trim())) { backLabelErrors.set(o,tr('backLabel.enterTheProductAndThe')); return redraw() }
  const owner=cur, connection=connections[modelIndex]
  const snapshot=()=>JSON.stringify(d)
  const before=snapshot(), view=JSON.stringify([cur.s.angle,cur.s.elev,cur.s.px,cur.s.py])
  backLabelErrors.delete(o); backLabelPending.add(o); redraw()
  try {
    const {product,market,note='',amount='',side='right'}=d
    const country=market==='intl'?d.country:backMarkets[market]
    // The offline template is English only. Every other language is written by the connected model.
    if (connection.provider==='local' && (!['neutral','us','eu'].includes(market) || /bilingual|two languages/i.test(note)))
      throw Error(tr('backLabel.forAnotherCountryConnectA'))
    const result=connection.provider==='local' ? localBackLabel(d) : parseBackLabel(await postAgent(JSON.stringify({
      provider:connection.provider, model:connection.model, backLabel:true, effort:usingCodex()?effort:undefined,
      messages:[{role:'user',content:JSON.stringify({product,country,market,note,amount,side,area:d.rect})}]
    })))
    if (o.backLabelDraft===d && before===snapshot()) {
      const next={...d,...result,design:2}
      if (!labelCanvas(o,next)) throw Error(tr('backLabel.enlargeTheAreaOrShorten'))
      if (cur!==owner || current()!==o) { backLabelErrors.set(o,tr('backLabel.goBackToTheFrame')); return }
      change(() => {
        o.backLabel={...next,rect:{...next.rect}}; o.backLabelDraft=next
        if (backEditing() && view===JSON.stringify([cur.s.angle,cur.s.elev,cur.s.px,cur.s.py])) Object.assign(cur.s,backView(o))
      })
    } else if (o.backLabelDraft===d) backLabelErrors.set(o,tr('backLabel.theDraftChangedDuringGeneration'))
  } catch (error) { if (o.backLabelDraft===d) backLabelErrors.set(o,error.message || tr('backLabel.couldNotCreateTheText')) }
  finally { backLabelPending.delete(o); if (cur===owner && current()===o) redraw() }
}
function backLabelAction(key, o, s) {
  if (!o || !supportsBackLabel(o.kind)) return
  if (key === 'backLabelToggle') {
    const opening=!o.backLabelOpen
    if (opening) {
      // Record before creating the label so one Undo removes an untouched new reverse.
      if (!o.backLabel) record()
      tool='select'; cameraMode=false; selected='object'
      const d=backLabelDraft(o)
      if (!o.backLabel && d.text?.trim() && labelCanvas(o,d)) o.backLabel={...d,rect:{...d.rect}}
    }
    o.backLabelOpen=opening
    markDirty(); redraw()
    if (opening) document.querySelector('.backLabelFields')?.scrollIntoView({block:'nearest'})
    return
  }
  if (key === 'backLabelGenerate') return generateBackLabel(o)
  if (key === 'backLabelRemove' && o.backLabelOpen && o.backLabel) return change(() => {
    delete o.backLabel; delete o.backLabelDraft; o.backLabelOpen=false; backLabelErrors.delete(o)
  })
}
// Render onto the supplied texture; no disclaimer is included in the artwork.
// EAN-13 with GS1's demonstration prefix. Keep the quiet zones inside the white field.
function drawSampleCode(c,x,y,w,h,title,backing) {
  const odd=['0001101','0011001','0010011','0111101','0100011','0110001','0101111','0111011','0110111','0001011']
  const invert=s=>s.replace(/[01]/g,b=>b==='1'?'0':'1')
  let seed=0
  for (const ch of title) seed=(seed*31+ch.codePointAt(0))%1000000000
  let code='952'+String(seed).padStart(9,'0')
  const sum=Array.from(code).reduce((a,n,i)=>a+Number(n)*(i%2?3:1),0)
  code+=(10-sum%10)%10
  let bits='101'
  for(let i=1;i<=6;i++) {
    const bars=odd[code[i]]
    bits+='LGGLGL'[i-1]==='L'?bars:invert([...bars].reverse().join(''))
  }
  bits+='01010'
  for(let i=7;i<13;i++) bits+=invert(odd[code[i]])
  bits+='101'
  c.save()
  c.translate(x,y)
  if (backing) { c.fillStyle='#fff'; c.fillRect(0,0,w,h) }
  const unit=w/116, digit=Math.min(unit*9,h*.21)
  c.fillStyle='#101010'
  for (let i=0;i<bits.length;i++) if(bits[i]==='1') {
    const edge=i<3 || i>=92 || (i>=45 && i<50)
    const a=Math.round((12+i)*unit), b=Math.round((13+i)*unit)
    c.fillRect(a,h*.08,b-a,h*.84-digit*(edge ? .58 : 1.13))
  }
  c.font='500 '+digit+'px monospace'
  c.textAlign='center'
  for (let i=0;i<13;i++) {
    const offset=i===0?6:i<7?18.5+7*(i-1):65.5+7*(i-7)
    c.fillText(code[i],offset*unit,h*.94-digit)
  }
  c.restore()
}
function labelQuantity(amount,market) {
  const match=amount?.trim().match(new RegExp('^(\\d+(?:[.,]\\d+)?)\\s*('+amountUnits+')$','i'))
  if (!match) return {main:amount||'',caption:''}
  const unit=Object.entries(russianUnits).find(names=>names.includes(match[2].toLowerCase()))[0], liquid=unit.endsWith('l')
  const n=Number(match[1].replace(',','.'))*(unit==='kg'||unit==='l'?1000:1)
  const metric=Number(n.toFixed(2))+(liquid?' ml':' g')
  const ru=String(Number(n.toFixed(2))).replace('.',',')+' '+russianUnits[liquid?'ml':'g']
  if (market==='us') return {main:Number((n/(liquid?29.5735:28.3495)).toFixed(2))+(liquid?' FL OZ':' OZ'), caption:(liquid?'NET VOL':'NET WT')+'  /  '+metric}
  if (market==='ru') return {main:ru,caption:liquid?'NET VOL':'NET WT'}
  if (market==='mixed') return {main:ru+' / '+metric,caption:liquid?'NET VOL':'NET WT'}
  return {main:metric,caption:''}
}
// No implicit migration: old labels retain their original metrics and line breaks.
function backLabelFamily(d) { return ['Geist','Inter'].includes(d.font)?d.font+', Arial, sans-serif':'Arial, sans-serif' }
function drawBackLabel(c,o) {
  const d=o.backLabel
  // Preserve already printed artwork from 0.2.8 until the owner reflows it.
  if (!d.design) return drawLabelCopy(c,o)
  const market=labelMarket(d), us=market==='us'
  const w=c.canvas.width,h=c.canvas.height, u=Math.min(w,h), pad=u*.05
  const right=w-pad, inner=w-2*pad, wide=w/h>1.25
  const rgb=parseInt(o.color?.slice(1),16)
  // Ink sits directly on light stock. Transparent material needs an opaque base.
  const [r,g,b]=[rgb>>16,(rgb>>8)&255,rgb&255].map(v=>v<=10?v/3294.6:((v/255+.055)/1.055)**2.4)
  const light = o.darkInk ?? .2126*r+.7152*g+.0722*b > .28
  const ink=light?'#171717':'#fff'
  c.textBaseline='top'
  c.direction='ltr'
  function type(text,x,y,size,weight,max,align='left',color=ink) {
    c.font=weight+' '+size+'px '+backLabelFamily(d)
    c.textAlign=align
    c.fillStyle=color
    c.fillText(text,x,y,max)
  }
  function rule(x,y,width,thickness=u*.003,color=ink) {
    c.fillStyle=color
    c.fillRect(x,y,width,Math.max(1,thickness))
  }
  const codeW=Math.min(inner*.46,h*.55), codeH=codeW*.50
  const footer=h-pad-codeH, left=d.side==='left'
  const qty=labelQuantity(d.amount,market)
  drawSampleCode(c,left?pad:right-codeW,footer,codeW,codeH,d.product||d.text,!light || o.glass)
  const textW=inner-codeW-pad*.6, qx=left?right:pad, align=left?'right':'left'
  const big=Math.min(textW*.26,codeH*.60)
  type(qty.caption,qx,footer+codeH*.10,codeH*.145,700,textW,align)
  type(qty.main,qx,footer+codeH*.32,big,800,textW,align)
  const end=footer-u*.05, gap=u*.045
  rule(pad,end,inner)
  let copyW=inner, copyH=end-pad-gap
  if (d.facts && market!=='intl' && market!=='neutral') {
    const [kcal,fat,carbs,protein,portion]=d.facts
    const liquid=new RegExp('ml|l$|'+russianUnits.ml+'|'+russianUnits.l+'$','i').test(d.amount)
    const unit=liquid?'ml':'g'
    if (us) {
      const height=Math.min(inner*.76,copyH*(wide?1:.52))
      const width=Math.min(wide?inner*.46:inner,height*1.6)
      const x=wide?right-width:pad, y=wide?pad:end-gap-height
      if (wide) copyW-=width+gap
      else copyH-=height+gap
      c.save()
      c.translate(x,y)
      c.scale(width/100,height/80)
      c.fillStyle='white'
      c.fillRect(0,0,100,80)
      c.strokeStyle='#111'
      c.lineWidth=1
      c.strokeRect(.5,.5,99,79)
      const row=(str,xx,yy,size,weight=700,max=92,align='left')=>type(str,xx,yy,size,weight,max,align,'#111')
      row('Nutrition Facts',4,3,14,900)
      row('Serving size',4,19,6)
      row(portion+' '+unit,96,19,6,700,38,'right')
      rule(4,26,92,4,'#111')
      row('Calories',4,32,10,800)
      row(String(Math.round(kcal*portion/100)),96,31,12,900,38,'right')
      rule(4,45,92,2,'#111')
      ;[fat,carbs,protein].forEach((n,i)=>{
        const yy=50+i*9.6
        row(['Total Fat','Total Carbohydrate','Protein'][i],4,yy,5.8,700,68)
        row(Number((n*portion/100).toFixed(1))+'g',96,yy,5.8,500,23,'right')
        if (i<2) rule(4,yy+7.5,92,.6,'#111')
      })
      c.restore()
    } else {
      const ht=Math.min(inner*.235,copyH*.32)
      const y=end-ht
      copyH-=ht+gap
      rule(pad,y,inner)
      type((market==='eu'?'Per 100 ':'Nutrition per 100 ')+unit,pad,y+ht*.10,ht*.16,700,inner)
      const titles=['kcal','Fat',market==='eu'?'Carbohydrate':'Carbs','Protein']
      ;[kcal,fat,carbs,protein].forEach((n,i)=>{
        const x=pad+i*inner/4
        const col=inner*.225
        type(titles[i],x,y+ht*.39,ht*.135,500,col)
        type(n+(i?' g':''),x,y+ht*.57,ht*.275,700,col)
      })
    }
  }
  return drawLabelCopy(c,o,{left:pad,top:pad,width:copyW,height:copyH,ink})
}
function drawLabelCopy(ctx, o, area) {
  const text = o.backLabel?.text?.trim()
  if (!text) return true
  const w = ctx.canvas.width, h = ctx.canvas.height
  if (!(w > 0 && h > 0)) return false
  const {left,top,width,height} = area || {left:w*.12,top:h*.12,width:w*.76,height:h*.76}
  const maxSize = area ? Math.min(width*.051,h*.047) : Math.min(w,h)*.045, minSize = area ? Math.min(w,h)*.024 : Math.min(w,h)*.027
  const segmenter = typeof Intl.Segmenter === 'function' ? new Intl.Segmenter(undefined, { granularity: 'grapheme' }) : null
  const graphemes = word => segmenter ? Array.from(segmenter.segment(word), part => part.segment) : Array.from(word)
  ctx.save()
  const rgb = /^#([\da-f]{6})$/i.exec(o.color || '')
  const n = rgb ? parseInt(rgb[1], 16) : 0xffffff
  ctx.fillStyle = ((n >> 16) * 299 + ((n >> 8) & 255) * 587 + (n & 255) * 114) / 1000 < 130 ? '#ffffff' : '#171717'
  if (area) ctx.fillStyle=area.ink
  const rtl = /^[^\p{Letter}]*[\p{Script=Arabic}\p{Script=Hebrew}]/u.test(text)
  ctx.direction = rtl ? 'rtl' : 'ltr'
  ctx.textAlign = 'start'; ctx.textBaseline = 'top'
  function layout(size) {
    const lines = []
    let y = 0, first = true
    for (const paragraph of text.replace(/\r\n?/g, '\n').split('\n')) {
      if (!paragraph.trim()) { y += size * .65; continue }
      const title = first
      first = false
      const fontSize = size * (title ? (area ? 1.32 : 1.16) : 1)
      const font = (title ? '600 ' : '400 ') + fontSize + 'px ' + backLabelFamily(o.backLabel)
      ctx.font = font
      let line = ''
      function push() { if (line) { lines.push({ text: line, y, font }); y += fontSize * 1.38; line = '' } }
      for (const word of paragraph.trim().split(/\s+/)) {
        const combined = line ? line + ' ' + word : word
        if (ctx.measureText(combined).width <= width) { line = combined; continue }
        push()
        for (const char of graphemes(word)) {
          if (ctx.measureText(line + char).width > width) {
            if (!line) return null
            push()
          }
          line += char
        }
      }
      push()
    }
    return { lines, height: y }
  }
  let result, size = maxSize
  while (true) {
    result = layout(size)
    if (result && result.height <= height) break
    if (size <= minSize) { ctx.restore(); return false }
    size = Math.max(minSize, size * .9)
  }
  for (const line of result.lines) {
    ctx.font = line.font
    ctx.fillText(line.text, rtl ? left+width : left, top + line.y)
  }
  ctx.restore()
  return true
}

// Coordinates are relative to the usable back. The seam of a lathe is at U=0.
function backArea(kind) {
  if (backIsFlat(kind)) return {center:.5, width:.96, top:.02, height:.96}
  return {center:0, width:.37, top:kind === 'bottle' ? .24 : .07, height:kind === 'bottle' ? .68 : .86}
}
const defaultBackRect = {x:.07, y:.115, w:.86, h:.84}
function labelCanvas(o, label) {
  const r = label.rect || defaultBackRect, area = backArea(o.kind)
  const ratio = area.width * r.w * 2048 / (area.height * r.h * 1152 * printScale(o.kind))
  const ctx = surface(Math.round(1280 * Math.min(1,ratio)), Math.round(1280 * Math.min(1,1/ratio)))
  return drawBackLabel(ctx, {color:o.color, glass:o.glass, darkInk:darkGlassInk.get(o), backLabel:label}) ? ctx.canvas : null
}
function paintBackLabel(ctx, o, label) {
  const img = labelCanvas(o, label)
  if (!img) return
  const r = label.rect || defaultBackRect, a = backArea(o.kind)
  const {width:w,height:h} = ctx.canvas
  const x = w * (a.center + (r.x-.5)*a.width), y = h*(a.top+r.y*a.height)
  for (const shift of a.center === 0 ? [0,w] : [0])
    ctx.drawImage(img, x+shift, y, w*a.width*r.w, h*a.height*r.h)
  if (backIsFlat(o.kind)) finishProof(ctx,o,false)
}
function backView(o) {
  return {angle: ((o.yaw || 0) + 720) % 360 - 180, elev: bound((o.pitch || 0), -75, 75), px:0, py:0}
}
function backEditing() {
  return panel === 'material' && current()?.backLabelOpen && supportsBackLabel(current().kind) && !cameraMode && tool === 'select'
}
// The open label turns the camera to the back. Choosing anything but the label itself ends its editing,
// or the next click on the front would show the back again. Call it before the selection changes.
function leaveBackLabel(o, layer='object') {
  if (o?.backLabelOpen && (layer !== 'object' || o !== current() || !backEditing())) o.backLabelOpen = false
}
function backSelection(o, m) {
  photo.style.cursor = 'crosshair'
  const a = backArea(o.kind), d = backLabelDraft(o), r = d.rect || defaultBackRect
  const point = (x,y) => {
    const u = a.center + (x-.5)*a.width
    const p = (u-.5)*2048/printScale(o.kind), v = (a.top+y*a.height)*1152
    const world = surfaceWorld(m,p,v)
    if (backIsFlat(o.kind)) {
      const local = m.worldToLocal(world)
      local.x *= -1
      local.z *= -1
      m.localToWorld(local)
    }
    return projectOnCanvas(world)
  }
  const corners = [[0,0],[1,0],[1,1],[0,1]]
  function outline(q) {
    const pts = []
    // Include all four corners. Sample the curved edges in opposite directions.
    const n = backIsFlat(o.kind) ? 1 : 24
    for (const bottom of [false,true]) {
      for (let t=0; t<=n; t++) {
        const v = point(q.x+q.w*(bottom ? 1-t/n : t/n), q.y+(bottom ? q.h : 0))
        pts.push(v.x+','+v.y)
      }
    }
    return pts.join(' ')
  }
  const handles = corners.map(([i,j])=>{
    const p=point(r.x+i*r.w,r.y+j*r.h)
    return '<circle cx="'+p.x+'" cy="'+p.y+'" r="6" data-corner="'+i+j+'" style="cursor:'+(i===j?'nwse':'nesw')+'-resize"/>'
  })
  const rect = '<polygon data-zone="move" points="'+outline(r)+'"/>'+handles.join('')
  const corner=point(r.x+r.w,r.y)
  overlay.innerHTML='<svg class="backRegion"><polygon class="limit" points="'+outline({x:0,y:0,w:1,h:1})+'"/>'+rect+'</svg>'+ (o.backLabel ? '<button class="backRegionDelete" data-do="backLabelRemove" style="left:'+bound(corner.x+10,2,photo.clientWidth-34)+'px;top:'+bound(corner.y-33,2,photo.clientHeight-34)+'px" aria-label="'+tr('backLabel.removeBackLabel')+'" title="'+tr('backLabel.removeBackLabel')+'">'+icon('Trash2',15)+'</button>' : '')
}
function startBackRect(e) {
  const o = current(), a = backArea(o.kind), d = backLabelDraft(o), r = d.rect || defaultBackRect
  function hitAt(ev) {
    const hit=pick(ev.clientX,ev.clientY)
    if (!hit || hit.index !== obj || hit.slot !== (a.center ? 4 : 0)) return
    let u = .5 + hit.uv.x * printScale(o.kind)/2048 - a.center
    if (!a.center && u>.5) u--
    return {x:bound(.5+u/a.width,0,1), y:bound((hit.uv.y/1152-a.top)/a.height,0,1)}
  }
  const begin=hitAt(e)
  if (!begin) return false
  e.preventDefault()
  const corner=e.target.dataset.corner, move=e.target.dataset.zone
  const anchor=corner ? {x:r.x+(1-Number(corner[0]))*r.w, y:r.y+(1-Number(corner[1]))*r.h} : begin
  stage.setPointerCapture(e.pointerId)
  const update=ev=>{
    if (ev.pointerId!==e.pointerId || current()!==o || !backEditing()) return
    const p=hitAt(ev)
    if(!p) return
    if (move) d.rect={...r,x:bound(r.x+p.x-begin.x,0,1-r.w),y:bound(r.y+p.y-begin.y,0,1-r.h)}
    else {
      const w=Math.abs(anchor.x-p.x), h=Math.abs(anchor.y-p.y)
      if (w<.12 || h<.1) return
      d.rect={x:Math.min(anchor.x,p.x),y:Math.min(anchor.y,p.y),w,h}
    }
    backLabelErrors.delete(o)
    const model=models.find(m=>m.item===o)
    if (model) backSelection(o,model)
  }
  stage.addEventListener('pointermove',update)
  stage.addEventListener('lostpointercapture',()=>{
    stage.removeEventListener('pointermove',update)
    if (current()===o && o.backLabel && JSON.stringify(r)!==JSON.stringify(d.rect)) {
      const next={...o.backLabel,rect:{...d.rect}}
      if (labelCanvas(o,next)) {
        d.rect=r
        return change(() => { o.backLabel=next; d.rect={...next.rect} })
      }
      backLabelErrors.set(o,tr('backLabel.enlargeTheAreaOrShorten'))
    }
    markDirty()
    draw()
  },{once:true})
  return true
}
