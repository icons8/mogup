import {readdirSync} from 'node:fs'
import {readFile} from 'node:fs/promises'
import {gunzip} from 'node:zlib'
import {promisify} from 'node:util'
// Every dictionary in i18n/ is served and packed, so a new language needs no edit here.
const dictionaries=readdirSync(new URL('i18n/',import.meta.url)).filter(name=>/^[\w-]+\.js(on)?$/.test(name)).sort().map(name=>'i18n/'+name)
// The service logos in assets/logos/ too: a PNG or an SVG dropped there is served and packed.
const logos=readdirSync(new URL('assets/logos/',import.meta.url)).filter(name=>/^[\w-]+\.(png|svg)$/.test(name)).sort().map(name=>'assets/logos/'+name)
const presets=['clean','day','direct','softwhite']
// Large text assets travel gzipped in the app package, which has a fixed size ceiling. Their URLs stay the same.
// The number is the largest unpacked size. Only files read through readStaticAsset may be listed.
export const packedLimits=new Map([['assets/hdri.js',12*1024*1024],['assets/products.js',256*1024],['assets/garments.js',1024*1024],
  ['assets/filament-data.js',8*1024*1024],['assets/photo-studio-looks.js',3*1024*1024],['assets/fine-paper-data.js',2*1024*1024],
  ['assets/catalog-finish-pack.json',1536*1024],['assets/pdf.worker.min.mjs',1536*1024],['assets/atelier-ibl.js',1024*1024],
  ['assets/polymer.js',1024*1024],['assets/composer.js',1024*1024],['assets/textile-data.js',512*1024]])
const unpackStatic = promisify(gunzip)
export async function readStaticAsset(file, base = import.meta.url) {
  try { return await readFile(new URL(file, base)) }
  catch (error) {
    if (error.code !== 'ENOENT' || !packedLimits.has(file)) throw error
    const bytes = await readFile(new URL(file+'.gz', base))
    return unpackStatic(bytes, { maxOutputLength: packedLimits.get(file) })
  }
}

export const files = new Set([
  'index.html', 'romanize.js', 'russian-requests.js', 'i18n.js', ...dictionaries, ...logos, 'cloth-finishes.js', 'any-material.js', 'assets/textile-data.js', 'assets/textile-mesh-data.js', 'assets/textile-pile-data.js', 'catalog-finishes.js', 'material-library.js', 'assets/catalog-finish-pack.json', 'packaging-finishes.js', 'pilot-scenes.js', 'liquid.js', 'print-finish.js', 'studio-finish.js', 'final.js', 'final.css',
  'settings.js', 'settings.css', 'translate.js','pdf-brand.js','brand-import.js', 'brand-import.css', 'brand-kits.js', 'kit-names.js', 'kit-colors.js', 'kit-apply.js', 'import-router.js', 'surface-decals.js', 'surface-wrap.js', 'surface-flow.js', 'surface-move.js', 'artwork.js', 'artwork.css', 'color-picker.js', 'color-picker.css',
  ...['matte','satin','gloss','metal','shell.enamel','shell.vinyl','film.smooth','film.mica','glass','stock.soft','stock.steel','stock.turned','stock.leaf','stock.ocean','stock.brushed','stock.zinc','stock.chrome','stock.holoPastel','stock.holoSilver','stock.holoDark','stock.holoGrain','cloth.jersey','cloth.linen','cloth.satin','cloth.knit','cloth.pique','cloth.sportMesh','cloth.microMesh','cloth.stretch','cloth.wool','cloth.plush','cloth.velour','cloth.twill','paper.fine20','paper.paperSatin','paper.paperSilk','paper.paperCoated','optic.acid','optic.clear','optic.cells','shell.resin','polymer.scatter'].map(id => 'assets/swatch-'+id+'-v2.webp'),
  'assets/pdf.min.mjs', 'assets/pdf.worker.min.mjs',
  'app.js', 'motion.js', 'motion.css',
  'save-recovery.js',
  'exit-dialog.js',
  'back-label.js', 'back-label.css',
  'shoot.js',
  'shoot.css',
  'renderer.js', 'assets/hdri-index.js', 'assets/hdri.js', 'world-rim.js','assets/world-rim-basis.js','assets/atelier-ibl.js', 'assets/photo-studio-looks.js', 'assets/hdri-codecs.js', 'hdri-filter.js', 'hdri.js', 'hdri.css',
  'ortho.js', 'studio.js', 'floor-rule.js', 'fonts.js', 'fonts.css', 'assets/google-fonts.js',
  'products.js',
  'assets/products.js',
  'assets/garments.js',
  'fine-paper.js','assets/fine-paper-data.js','assets/polymer.js', 'assets/glass.js', 'assets/floor.js', 'assets/sticker.js', 'stickers.js',
  'assets/styles.js',
  ...presets.map(key => 'assets/style-' + key + '.jpg'),
  'editing.js',
  'swiss.js', 'stationery-sets.js', 'flow.js', 'library-presentation.js', 'library-presentation.css',
  'haven.js',
  'surfaces.js',
  'export.js',
  'case-board.js',
  'case-board-images.js',
  'case-board-view.js',
  'case-board.css',
  'board-svg.js',
  'case-board-export.js',
  'case-board-agent.js',
  'agent-context.js',
  'scene-actions.js',
  'agent-scene.js',
  'agent.js','chat-voice.js','chat-toolbar.js', 'mcp-contract.js','dot-image-transfer.js','dot-generation.js','mcp-scene-editor.js','mcp-dot-chat.js','mcp-dot-chat.css',
  'assets/composer.js',
  'studio.css',
  'editing.css',
  'flow.css',
  'export.css',
  'agent.css',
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
export const mime = { json: 'application/json', mjs: 'text/javascript', html: 'text/html', js: 'text/javascript', css: 'text/css', woff2: 'font/woff2', jpg: 'image/jpeg', webp: 'image/webp', png: 'image/png', svg: 'image/svg+xml' }
