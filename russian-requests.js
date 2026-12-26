// The chat without a model reads English. People also write to it in Russian, so a request is
// first put into the English words the parser knows. Only the parser sees the result: the model
// and the conversation keep the original text. Stems are written the way romanize() returns them.
globalThis.englishRequest = (() => {
  // english: stem, stem. A stem takes any ending, a dot closes the word, a space joins words.
  const dictionary = `
    make: SDELA; create: SOZDA; add: DOBAV; assemble: SOBERI; construct: POSTRO; model the: SMODELIR; show: POKAZH
    draw: NARISU; generate: SGENER, GENER; export: EKSPORT, VYGRUZ, SKACHA; parse: RAZBER; extract: IZVLEK
    remove: UBERI, UBRAT; off: VYKLYUCH, OTKLYUCH; do not: NE.; please: POZHALUJST; me: MNE.; i need: NUZHN, NUZHEN.; i want: HOCHU.
    and: I.; with: S., SO.; for: DLYA.; on: NA.; in: V.; from: IZ.; without: BEZ.; or: ILI.; three: TRI.; two: DVA., DVE.
    this: ETOT., ETOM., ETU., ETO.; new: NOV; case: KEJS; to case: V. KEJS; to this case: V. ETOT. KEJS
    project: PROEKT; mockup: MOKAP; frame: KADR; object: PREDMET; format: FORMAT; size: RAZMER; screen: EKRAN
    background: FON., FONA., FONE., FONOM., FONU.; surface: POVERHNOST; floor: POL., POLA., POLU., POLOM.; mm: MM.; ml: ML.; deg: GRAD, GRADUS
    red: KRASN; yellow: ZHELT; blue: SIN; light blue: GOLUB; green: ZELEN; mint: MYAT; orange: ORANZH; white: BEL; black: CHERN
    pink: ROZOV; lilac: LILOV, SIREN; purple: FIOLET; gray: SERA, SERO, SERY, SERU; beige: BEZH; dark: TEMN; silver: SEREBR
    brown: KORICHN; coral: KORALL; terracotta: TERRAKOT; amber: YANTAR
    matte: MATOV; glossy: GLYAN; shiny: BLEST; metal: METALL; steel: STAL; aluminum: ALYUMIN; glass: STEKL; clear: PROZRACHN
    wooden: DEREV; paper: BUMAZH; cotton: HLOPK, HLOPC; fabric: TKAN; canvas: HOLSCHOV; ceramic: KERAMI; kraft: KRAFT; plastic: PLASTIK
    acrylic: AKRIL; protective: ZASCHITN; frosted glass: MATOVOE. STEKLO.
    tall: VYSOKI, VYSOKA, VYSOKO, VYSOKU; long: DLINN; low: NIZK; short: KOROTK; wide: SHIROK; thick: TOLST; narrow: UZK; thin: TONK
    vertical: VERTIK; horizontal: GORIZONT; square: KVADRAT; round: KRUGL; rounded: SKRUG; closed: ZAKRO, ZAKRY; closed folder: PAPK DLYA. DOKUMENT, PREZENTATSI PAPK; open: OTKRO, OTKRY
    height: VYSOT; along: VDOL; reverse: OBRATN, NAOBOROT; bend: SOGN, IZOGN, VYGN, ZAGN, IZGIB; twist: SKRUTI; unbend: RASPRYAM, RAZOGN
    spiral: SPIRAL, PRUZHIN; diagonal: DIAGONAL; wave: VOLNA., VOLNU., VOLNY., VOLNE., VOLN.; sea: MORE., MORYA.; ocean: OKEAN
    floating: LEVITAC, LEVITATS, LEVITIR, PARIT., PARYASCH; from above: SVERHU.; from the front: SPEREDI.
    shadow: TEN., TENI., TENEJ., TENYAM.; tone: TON.; harmonize: GARMONIZ; plus darker: PLYUS DARKER; lid: KRYSHK
    die-line: RASKRO; drawing: CHERTEZH; projection: PROEKTSI; flat pattern: RAZVERTK
    brand: BREND, FIRMENN; palette: PALITR; colors: TSVETA.; color: TSVET; guide: GAJD; logo: LOGOTIP
    website: SAJT, VEB, LENDING, VEB SAJT, VEB STRANITS, MAKET SAJT; landing page 1440: LENDING 1440
    phone: TELEFON; mobile phone: MOBILN TELEFON; smartphone: SMARTFON; iphone: AJFON; laptop: NOUTBUK; macbook: MAKBUK; macbook air: MAKBUK EJR.
    tablet: PLANSHET; ipad: AJPAD; ipad air: AJPAD EJR.; ipad pro: AJPAD PRO.; pixel: PIKSEL; air: EJR.; carbon: KARBON; inch: DYUJM; compact: KOMPAKT; small phone: MALENK TELEFON
    phone with a camera plateau: AJFON S. PLATO KAMER
    billboard: BILBORD, BILLBORD, SCHIT, REKLAMN SCHIT; city light: SITI FORMAT, SITIFORMAT, SITILAJT, ULICHN LAJTBOKS, SVETOV KOROB NA. TUMB
    city board: SITIBORD, SITI BORD, SCHIT NA. DVUH. OPOR; super billboard: SUPERSAJT, SUPER SAJT, SCHIT 15x5, REKLAMN SCHIT 15x5
    advertising pillar: PILLAR, REKLAMN TUMB, AFISHN TUMB
    poster: POSTER, PLAKAT, AFISH; sheet: LIST., LISTA., LISTE., LISTU., LISTOM., LISTY., LISTOV.; leaflet: LISTOVK; flyer: FLAER, FLAJER, EVROFLAER
    brochure: BROSHYUR; booklet: BUKLET; catalog: KATALOG; badge: BEJDZH; participant: UCHASTNIK
    business card: VIZIT; business cards: VIZITOK., VIZITKI.; euro: EVRO; euro business card: EVROVIZIT; rounded business card: VIZIT SO. SKRUG; american: AMERIK; usa: SSHA.; card: KARTOCHK
    folder: PAPK; pen: RUCHK, RUCHEK.; aluminum pen: RUCHK S. KNOPK, RUCHK entity; notebook: BLOKNOT, TETRAD; book: KNIG; planner: EZHEDNEVNIK
    keyring: BRELOK, BRELK; tag: BIRK; wooden keyring: BRELOK IZ. DEREV, BRELK IZ. DEREV; wooden tag: DEREV ZHETON
    heart keyring: BRELOK DLYA. KLYUCH, BRELK DLYA. KLYUCH, BRELOK SERD, BRELK SERD, BRELOK V. VIDE. SERD, SERDECHKO.
    hotel keyring: GOSTIN BRELOK, GOSTIN BRELK, OTEL BRELOK, OTEL BRELK, BRELOK MOTEL, BRELK MOTEL, BRELOK OT. NOMER, BRELK OT. NOMER, ROMBOVIDN BRELOK, ROMBOVIDN BRELK
    mug: KRUZHK, KRUZHEK.; cup: CHASHK, CHASHEK.; tumbler: STAKAN, TUMBLER; camping: POHOD, TURIST; enamel: EMAL; latte: LATTE.; coffee: KOFE.
    to go: S. SOBOJ., NAVYNOS.; disposable: ODNORAZOV; latte cup: STAKAN S. KRYSHK, STAKAN DLYA. LATTE, STAKAN DLYA. KOFE, BUMAZH STAKAN, ODNORAZOV STAKAN, KOFE. NAVYNOS., KOFE. S. SOBOJ.; glass mug: STEKL CHASHK, STEKL KRUZHK
    ceramic mug: KLASSICH KRUZHK, KRUZHK DLYA. SUBLIMATS, BEL KRUZHK S. RUCHKOJ.; enamel mug: KRUZHK S. EMAL
    bottle: BUTYL; vial: FLAKON; ampoule: AMPUL; thermos: TERMOS; insulated bottle: TERMOBUTYL, VAKUUMN BUTYL, BUTYL IZ. NERZHAV; flask: FLYAG, FLYAZH
    wine bottle: VINN BUTYL, BUTYL DLYA. VIN, BORDOSK BUTYL, BUTYL VIN, BUTYL POD. PROBK, ZELEN VINN BUTYL
    beer bottle: PIVN BUTYL, BUTYL DLYA. PIV, BUTYL PIV, BUTYL IZ. YANTAR STEKL
    sports bottle: SPORTIVN BUTYL, BUTYL S. SHIROK GORL, PLASTIK BUTYL, BUTYL IZ. TRITAN, ZELEN FLYAG
    ribbed bottle: REBRIST BUTYL, RELEFN BUTYL, STEKL BUTYL S. PROBK, BUTYL S. BUGEL PROBK, LITROV BUTYL
    box: KOROB; pack: PACHK, PACHEK.; packaging: UPAKOV
    drawer box: KOROB S. VYDVIZHN LOTK, VYDVIZHN KOROB, KOROB PENAL, KOROB SO. SLAJDER, FUTLYAR S. LOTK
    gift box: PODAROCHN KOROB, KOROB S. MAGNITN KRYSHK, KVADRATNAYA. KOROBKA., KOROB NA. MAGNIT
    mailer box: POCHTOV KOROB, KOROB DLYA. OTPRAVK, SAMOSBORN KOROB, KRAFTOV KOROB S. OTKIDN KRYSHK
    sleeved box: KOROB S. OBECHAJK, POCHTOV KOROB S. OBECHAJK, KOROB S. RUKAV, KOROB S. KARTONN MANZHET, KVADRATN POCHTOV KOROB
    tuck box: KOROB S. KLAPAN, KOROB SO. VSTRECHN KLAPAN, KOROB S. YAZYCHK, SKLADN KARTONN KOROB, KOROB S. KVADRATN OSNOVAN
    pillow box: KOROB PODUSHK, UPAKOV PODUSHK; hexagon box: SHESTIGRANN KOROB, SHESTIUGOLN KOROB; gable box: KOROB S. RUCHK, KOROB S. a handle, KOROB DOMIK
    pyramid box: KOROB PIRAMID, KOROB TETRAEDR, KOROB V. VIDE. PIRAMID, TREUGOLN KOROB; pyramid: PIRAMID; sloped box: KOROB SO. SKOSH, SKOSHENN KOROB
    milk carton: PAKET MOLOK, PAKET DLYA. MOLOK, UPAKOV MOLOK, KOROB MOLOK, PACHK MOLOK, MOLOCHN PAKET; doypack: DOJPAK, DOJ PAK, PAKET S. ZIP, ZIP PAKET
    tea bottle: BUTYL DLYA. CHA, BUTYL S. SITECHK, BUTYL S. KOLB; steel bottle: STALN BUTYL, METALLICH BUTYL, BUTYL SO. SHNURK; aluminum bottle: ALYUMINIEV BUTYL, BUTYL S. KARABIN
    dropper bottle: PIPETK, FLAKON S. PIPETK, BUTYL S. PIPETK, FLAKON DLYA. SYVOROTK
    glass box: STEKL KOROB, STEKL FUTLYAR, PROZRACHNAYA. KOROBKA., MATOVAYA. KOROBKA.; clear panel: STEKL PANEL, PROZRACHN PANEL; glass plate: STEKL PLASTIN
    a can: BANKA., BANKU., BANKE., BANKOJ.; cans: BANKI., BANOK., BANKAMI., BANKAH., BANKAM.; three cans: TRI. BANKI., TREMYA. BANKAMI.
    tote bag: SHOPPER, SHOPER; bag: SUMK, SUMOK.; canvas bag: KANVAS, SHOPPER IZ. KANVAS, HOLSCHOV SUMK; beach tote: PLYAZHN SHOPPER, OBEMN SHOPPER; tote bag with a wide base: SUMK S. SHIROK DN
    cotton bag: SUMK S. DLINN RUCHK, HLOPKOV SHOPPER
    t-shirt: FUTBOLK, MAJK; polo shirt: POLO., RUBASHK POLO., FUTBOLK POLO.; sweatshirt: SVITSHOT; hoodie: HUDI., TOLSTOVK, SVITSHOT S. KAPYUSHON, TOLSTOVK S. KAPYUSHON
    cover: CHEHOL., CHEHLA., CHEHLY.`
  const rules = dictionary.split(/[;\n]/).filter(line => line.trim()).flatMap(line => {
    const [english, stems] = line.split(':')
    return stems.split(',').map(stem => [english.trim(), stem.trim()])
  }).sort((a, b) => b[1].length - a[1].length).map(([english, stem]) => [english, new RegExp('(?<![A-Z])' +
    stem.split(' ').map(word => word.endsWith('.') ? word.slice(0, -1) + '(?![A-Z])' : /^[A-Z]/.test(word) ? word + '[A-Z]*' : word).join('[\\s-]+'), 'g')])
  // Only the first word asks: later in a sentence these words join its parts.
  const questions = [['how', 'KAK|SKOLKO'], ['where', 'GDE'], ['what', 'CHTO'], ['why', 'POCHEMU|ZACHEM'], ['can i', 'MOZHNO'], ['which', 'KAKOJ']]
    .map(([english, words]) => [english, new RegExp('^\\s*(?:' + words + ')(?=\\s)')])
  return text => {
    let request = romanize(text)
    if (!/[A-Z]/.test(request)) return String(text ?? '')
    request = request.replace(/(\d)\s*H\s*(?=\d)/g, '$1x').replace(/(\d),(?=\d)/g, '$1.')
      .replace(/(?<![A-Z])A([2-6])(?!\d)/g, 'a$1')
      .replace(/((?:AJFON|iphone)[A-Z]*(?:\s*\d+)?)\s*PRO(?![A-Z])/g, '$1 pro').replace(/(AJFON|iphone)\s+SE(?![A-Z])/g, '$1 se').replace(/(pro\s*)MAKS(?![A-Z])/g, '$1max')
      // One word means both a pen and the handle of a cup or a bag.
      .replace(/(?<![A-Z])RUCHKOJ(?![A-Z])/g, /KRUZHK|CHASHK|STAKAN|SUMK|KOROB/.test(request) ? 'a handle' : 'pen')
    for (const [english, pattern] of questions) request = request.replace(pattern, english)
    for (const [english, pattern] of rules) request = request.replace(pattern, english)
    // A word left over must not read as English by accident.
    return request.replace(/[A-Z]+/g, word => '_' + word.toLowerCase())
  }
})()

// Requests that decide whether to spend a generation or to build a model are read by their own
// rules, because a refusal must never be lost in the word-by-word reading above.
globalThis.russianRequests = {
  // Cyrillic is UPPERCASE after romanize() and the rest is lowercase: the patterns are case sensitive on purpose.
  includes: text => /\p{Script=Cyrillic}/u.test(String(text ?? '')),
  wantsImage(query) {
    const text = romanize(query).replace(/[’‘]/g, "'")
    const negative = /(?<!\p{L})(?:BEZ|NE|NELZYA|without|no|don't|do not|never)(?!\p{L})/gu
    const aiOrQuota = /(?<!\p{L})(?:gpt(?:\s*image)?|II|NEJROSET\p{L}*|LIMIT\p{L}*|ai|neural\s+networks?|quota|credits?)(?!\p{L})/u
    for (const match of text.matchAll(negative)) {
      const clause = text.slice(match.index + match[0].length).split(/[,.!?;]|(?:GENER|generat)/u)[0]
      if (aiOrQuota.test(clause)) return false
    }
    if (/(?<!\p{L})TOLKO\s+3d\b|\b(?:only|just)\s+3d\b/u.test(text)) return false
    if (/(?<!\p{L})(?:NE|NELZYA)\s+[^,.!?;]{0,35}(?:GENER|OBRABOT|RENDER)|(?<!\p{L})BEZ\s+(?:GENER|OBRABOT|RENDER)|\b(?:do not|don't|never)\b[^,.!?;]{0,35}\b(?:generat|render)|\b(?:without|no)\s+(?:image\s+)?(?:generat|render)/u.test(text)) return false
    if (/(?:GENER\p{L}*|generat[a-z]*)\s+(?:[a-z\d_]+\s+){0,2}3d\b/u.test(text)) return false
    if (/(?:KADR|frame)[^,.!?;]{0,20}\b3d\b/u.test(text) && !/(?:FON|FOTO|IZOBRAZHEN|KARTIN|background|photo|image)/u.test(text)) return false
    return /GENERASH|(?:GENER\p{L}*|OBRABOTAJ|generat[a-z]*)[^,.!?;]{0,40}(?:FON|FOTO|IZOBRAZHEN|KARTIN|KADR|background|photo|image|frame)/u.test(text)
  },
  wantsModel(query) {
    const text = romanize(query)
    if (/CHERTEZH|RAZVERTK|RASKRO[JYA]|PROEKTSI(?:I|YA|YU) (?:PREDMETA|KORPUSA)/.test(text)) return true
    if (/FON|GLYAN|TSVET|RAKURS|(?<!S)TEN(?!\p{L})|OSVESCHENI|SVETLEE|TEMNEE|NADPIS|LOGOTIP|NANESENI/u.test(text) &&
        !/MOKAP|MODEL(?![AEI]|YA)|NOVYJ (PREDMET|KADR)/.test(text)) return false
    return /MOKAP|3d[- ]?MODEL|SDELAJ|SOZDAJ|SOBERI|POSTROJ|SMODELIRUJ|DOBAV (NOVYJ )?(PREDMET|KADR)/.test(text) ||
      /^(NUZH[NEAOY]+|HOCHU|SGENERIRUJ) .*(STAKAN|BUTYL|PAPK|KOROB|KRUZHK|VIZITK)/.test(text)
  },
  wantsExport(query) {
    const text = romanize(query)
    return !/(?:NE|BEZ)\s+(?:VYGRU|SKACH|EKSPORT)/.test(text) && /VYGRUZ|SKACHA|EKSPORT|SOHRAN.{0,20}(FAJL|png|jpg|zip)|export|download/.test(text)
  },
  // Actions of the assistant that need a direct request: rt, final, export, save, discard.
  wantsAction(kind, query) {
    if (kind === 'export') return this.wantsExport(query)
    const text = romanize(query), refused = '(?<![A-Z])(?:NE|BEZ|NELZYA)\\s+(?:[A-Z]+\\s+){0,2}?'
    const [wants, not] = {
      rt: [/TRASSIROV|(?<![A-Z])RT(?![A-Z])|(?<![A-Z])(?:RTKH|SAJKLS)|REALTAJM|REALNOM VREMENI|ray.?trac|\brt\b|\bcycles\b|\breal.?time\b/],
      // Only the render itself: "make the render brighter" and "the final text" are ordinary edits.
      final: [/FINAL[A-Z]*\s+RENDER|RENDER[A-Z]*\s+FINAL|studio final|OTREND|(?:SDELA|ZAPUST|NACHN|POSTAV|POLUCH)[A-Z]*\s+(?:(?:MNE|ETOT|NOVYJ|CHISTOVOJ)\s+)?(?:FINAL[A-Z]*|RENDER[A-Z]*)(?=\s*(?:$|[.,!?;:]|(?:I|V|S|SO|DLYA|KADRA|ETOGO|POZHALUJSTA|SEJCHAS)(?![A-Z])))/, 'FINAL|RENDER|OTREND|ZAPUSK'],
      save: [/^\s*SOHRANI(?:TE)?[\s.!]*$|SOHRAN[A-Z]*\s+(?![^.!?]*(?:VERSI|RAKURS|VID(?![A-Z])))[^.!?]{0,30}(?:KADR|CHERNOVIK|KEJS|EGO(?![A-Z]))|V CHERNOVIK|(?:POLOZH|DOBAV|OSTAV|UBER)[A-Z]*\s+(?:ETOT\s+)?KADR[^.!?]{0,24}(?:KEJS|CHERNOVIK)/, 'SOHRAN|OSTAV|DOBAV|POLOZH'],
      // Discarding cannot be undone, so the words must name the frame itself.
      discard: [/(?:VYBR[OA]S|VYKIN|VYKID|OTBROS|UDALI)[A-Z]*\s+(?:(?:ETOT|MOJ|VES|OTKRYTYJ|TEKUSCHIJ|NESOHRANENNYJ)\s+){0,2}(?:KADR|CHERNOVIK|EGO)(?![A-Z])|KADR\s+(?:MOZHNO\s+)?(?:VYBR[OA]S|VYKIN|UDALI)/, 'VYBR[OA]S|VYKID|VYKIN|OTBR|UDAL']
    }[kind]
    return wants.test(text) && !(not && new RegExp(refused + '(?:' + not + ')').test(text))
  },
  // What a Dot image is for: decal, background, frame, or a photo without a named place.
  imageTarget(query) {
    const t = romanize(query).trim()
    if (/NESKOLKO KADROV|VSE KADRY|all frames|multiple frames|caseplan/.test(t)) return null
    if (!/^(?:POZHALUJSTA[, ]*|DAVAJ\s+|please\s+)*(?:SGENERIRUJ|SGENER|SGENERI|NARISUJ|SOZDAJ|OBRABOTAJ|generate|draw|create|render)\s/.test(t)) return null
    // A new case is planned by the assistant. It is not an image for the open frame.
    if (/^(?:POZHALUJSTA[, ]*|DAVAJ\s+)*SOZDAJ\s+(?:NOVYJ\s+)?(?:KEJS|PROEKT|MOKAP)/.test(t)) return null
    if (/(?:NE\s+(?:GENER|SGENER|RENDER)|BEZ\s+(?:II|ai|GENERATSII|gpt)|do not generate|without (?:ai|generat)|only 3d|TOLKO 3d)/.test(t)) return null
    if (/(?:KAK|V VIDE|V KACHESTVE|as (?:a |an )?)\s*(?:NAKLEJK|DEKAL|NANESENI|PRINT|decal|sticker|artwork)|(?:NANESI|NAMAZAT|NANESTI|apply)\s.{0,44}(?:PREDMET|POVERHNOST|KORPUS|object|surface)/.test(t)) return 'decal'
    if (/(?:NA|KAK|V KACHESTVE)\s+FON(?:A)?(?=$|[^A-Z])|as (?:a |the )?background|TOLKO FON/.test(t)) return 'background'
    if (/VES KADR|KADR TSELIKOM|whole frame|entire frame/.test(t)) return 'frame'
    const word = t.match(/DEKAL|NANESENI|NAKLEJK|PRINT|decal|sticker|ARTVORK|artwork|FON(?:A|OM|E)?(?=$|[^A-Z])|background|KADR|FOTO|IZOBRAZHENI|KARTINK|frame|image|photo/)?.[0]
    return !word ? null : /DEKAL|NANESENI|NAKLEJK|PRINT|decal|sticker|ARTVORK|artwork/.test(word) ? 'decal' :
      /FON|background/.test(word) ? 'background' : /KADR|frame/.test(word) ? 'frame' : 'photo'
  },
  mogupImageProvider: query => /CHEREZ (?:GENERATOR (?:IZOBRAZHENIJ )?mogup|chatgpt V mogup)/.test(romanize(query)),
}
// The library is searched while the word is being typed, so a part of a stem matches as well.
globalThis.searchTerms = (() => {
  const stems = {
    BANK:'can', BUTYL:'bottle', FLAKON:'vial', TERMO:'insulated', KOROB:'box', UPAKOV:'box', KRUZHK:'mug', CHASHK:'mug', STAKAN:'glass',
    STEKL:'glass', BLOKNOT:'notebook', KNIG:'notebook', BRELO:'keyring', BIRK:'keyring', BEJDZH:'badge', VIZIT:'business card',
    LISTOVK:'flyer', LIST:'sheet', BROSHYUR:'brochure', BUKLET:'brochure', PAPK:'folder', RUCHK:'pen', SAJT:'website',
    TELEFON:'phone', SMARTFON:'smartphone', AJFON:'phone', NOUTBUK:'laptop', MAKBUK:'laptop', PLANSHET:'tablet',
    EKRAN:'screen', BILBORD:'billboard', SCHIT:'billboard', SITI:'city', PILLAR:'pillar', POSTER:'poster', AFISH:'poster',
    SHOPPER:'tote', SUMK:'tote', FUTBOLK:'t-shirt', MAJK:'t-shirt', HUDI:'hoodie', TOLSTOVK:'hoodie', SVITSHOT:'sweatshirt',
    RUBASHK:'shirt', KOFE:'coffee', KRAFT:'kraft', PODAROCH:'gift', EMAL:'enamel', DEREVYAN:'wooden', MATOV:'frosted',
  }
  return word => {
    const latin = romanize(word)
    if (latin.length < 3 || latin === word) return [word]
    return [word, ...Object.keys(stems).filter(stem => latin.startsWith(stem) || stem.startsWith(latin)).map(stem => stems[stem])]
  }
})()
