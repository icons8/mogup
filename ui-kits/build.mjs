import { build } from 'esbuild'
// models.js is a fixed copy of the editor's scene definitions. The editor has moved on; the demo does not follow it.
await build({
  entryPoints: ['main.jsx'],
  bundle: true,
  minify: true,
  legalComments: 'eof',
  outfile: 'demo.js',
})
