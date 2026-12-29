import {readdirSync} from 'node:fs'
import {readFile} from 'node:fs/promises'
import {gunzip} from 'node:zlib'
import {promisify} from 'node:util'
// Every dictionary in i18n/ is served and packed, so a new language needs no edit here.
const dictionaries=readdirSync(new URL('../i18n/',import.meta.url)).filter(name=>/^[\w-]+\.js(on)?$/.test(name)).sort().map(name=>'i18n/'+name)
// The service logos in assets/logos/ too: a PNG or an SVG dropped there is served and packed.
const logos=readdirSync(new URL('../assets/logos/',import.meta.url)).filter(name=>/^[\w-]+\.(png|svg)$/.test(name)).sort().map(name=>'assets/logos/'+name)
const presets=['clean','day','direct','softwhite']
// Large text assets travel gzipped in the app package, which has a fixed size ceiling. Their URLs stay the same.
// The number is the largest unpacked size. Only files read through readStaticAsset may be listed.
export const packedLimits=new Map([['assets/hdri.js',12*1024*1024],['assets/products.js',256*1024],['assets/garments.js',1024*1024],
  ['assets/filament-data.js',8*1024*1024],['assets/photo-studio-looks.js',3*1024*1024],['assets/fine-paper-data.js',2*1024*1024],
  ['assets/catalog-finish-pack.json',1536*1024],['assets/pdf.worker.min.mjs',1536*1024],['assets/atelier-ibl.js',1024*1024],
  ['assets/polymer.js',1024*1024],['assets/composer.js',1024*1024],['assets/textile-data.js',512*1024]])
const unpackStatic = promisify(gunzip)
export async function readStaticAsset(file, base = new URL('../', import.meta.url)) {
  try { return await readFile(new URL(file, base)) }
  catch (error) {
    if (error.code !== 'ENOENT' || !packedLimits.has(file)) throw error
    const bytes = await readFile(new URL(file+'.gz', base))
    return unpackStatic(bytes, { maxOutputLength: packedLimits.get(file) })
  }
}

export const files = new Set([
  'index.html', 'src/romanize.js', 'src/russian-requests.js', 'src/i18n.js', ...dictionaries, ...logos, 'src/cloth-finishes.js', 'src/any-material.js', 'assets/textile-data.js', 'assets/textile-mesh-data.js', 'assets/textile-pile-data.js', 'src/catalog-finishes.js', 'src/material-library.js', 'assets/catalog-finish-pack.json', 'src/packaging-finishes.js', 'src/pilot-scenes.js', 'src/liquid.js', 'src/print-finish.js', 'src/studio-finish.js', 'src/final.js', 'src/final.css',
  'src/settings.js', 'src/settings.css', 'src/translate.js','src/pdf-brand.js','src/brand-import.js', 'src/brand-import.css', 'src/brand-kits.js', 'src/kit-names.js', 'src/kit-colors.js', 'src/kit-apply.js', 'src/import-router.js', 'src/surface-decals.js', 'src/surface-wrap.js', 'src/surface-flow.js', 'src/surface-move.js', 'src/artwork.js', 'src/artwork.css', 'src/color-picker.js', 'src/color-picker.css',
  ...['matte','satin','gloss','metal','shell.enamel','shell.vinyl','film.smooth','film.mica','glass','stock.soft','stock.steel','stock.turned','stock.leaf','stock.ocean','stock.brushed','stock.zinc','stock.chrome','stock.holoPastel','stock.holoSilver','stock.holoDark','stock.holoGrain','cloth.jersey','cloth.linen','cloth.satin','cloth.knit','cloth.pique','cloth.sportMesh','cloth.microMesh','cloth.stretch','cloth.wool','cloth.plush','cloth.velour','cloth.twill','paper.fine20','paper.paperSatin','paper.paperSilk','paper.paperCoated','optic.acid','optic.clear','optic.cells','shell.resin','polymer.scatter'].map(id => 'assets/swatch-'+id+'-v2.webp'),
  'assets/pdf.min.mjs', 'assets/pdf.worker.min.mjs',
  'src/app.js', 'src/motion.js', 'src/motion.css',
  'src/save-recovery.js',
  'src/exit-dialog.js',
  'src/back-label.js', 'src/back-label.css',
  'src/shoot.js',
  'src/shoot.css',
  'src/renderer.js', 'assets/hdri-index.js', 'assets/hdri.js', 'src/world-rim.js','assets/world-rim-basis.js','assets/atelier-ibl.js', 'assets/photo-studio-looks.js', 'assets/hdri-codecs.js', 'src/hdri-filter.js', 'src/hdri.js', 'src/hdri.css',
  'src/ortho.js', 'src/studio.js', 'src/floor-rule.js', 'src/fonts.js', 'src/fonts.css', 'assets/google-fonts.js',
  'src/products.js',
  'assets/products.js',
  'assets/garments.js',
  'src/fine-paper.js','assets/fine-paper-data.js','assets/polymer.js', 'assets/glass.js', 'assets/floor.js', 'assets/sticker.js', 'src/stickers.js',
  'assets/styles.js',
  ...presets.map(key => 'assets/style-' + key + '.jpg'),
  'src/editing.js',
  'src/swiss.js', 'src/stationery-sets.js', 'src/flow.js', 'src/library-presentation.js', 'src/library-presentation.css',
  'src/haven.js',
  'src/surfaces.js',
  'src/export.js',
  'src/case-board.js',
  'src/case-board-images.js',
  'src/case-board-view.js',
  'src/case-board.css',
  'src/board-svg.js',
  'src/case-board-export.js',
  'src/case-board-agent.js',
  'src/agent-context.js',
  'src/scene-actions.js',
  'src/agent-scene.js',
  'src/agent.js','src/chat-voice.js','src/chat-toolbar.js', 'mcp-contract.js','src/dot-image-transfer.js','src/dot-generation.js','src/mcp-scene-editor.js','src/mcp-dot-chat.js','src/mcp-dot-chat.css',
  'assets/composer.js',
  'src/studio.css',
  'src/editing.css',
  'src/flow.css',
  'src/export.css',
  'src/agent.css',
  'assets/geometry.js',
  'assets/filament.js',
  'assets/filament-data.js',
  'assets/icons.js',
  'assets/roboto-latin-wght-normal.woff2',
  'assets/roboto-cyrillic-wght-normal.woff2',
  'assets/ROBOTO-LICENSE.txt',
  'assets/inter-latin-wght-normal.woff2',
  'assets/inter-cyrillic-wght-normal.woff2',
  'assets/geist-wght-normal.woff2',
  'assets/OFL.txt',
  'assets/special-gothic-condensed-one.woff2',
  'assets/SPECIAL-GOTHIC-LICENSE.txt',
])
export const mime = { json: 'application/json', mjs: 'text/javascript', html: 'text/html', js: 'text/javascript', css: 'text/css', woff2: 'font/woff2', jpg: 'image/jpeg', webp: 'image/webp', png: 'image/png', svg: 'image/svg+xml', txt: 'text/plain' }
