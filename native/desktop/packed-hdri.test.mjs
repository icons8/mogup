import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtemp,mkdir,readFile,writeFile,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {pathToFileURL} from 'node:url'
import {gzipSync} from 'node:zlib'
import {files,readStaticAsset} from '../../server.mjs'
import {packedLimits} from '../../server/static-assets.mjs'
test('lossless HDRI has the same bytes and URL; the archive remains private and other assets are not substituted',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'mogup-pack-'));t.after(()=>rm(dir,{recursive:true,force:true}))
  const assets=join(dir,'assets'), base=pathToFileURL(join(dir,'server.mjs'))
  await mkdir(assets);const bytes=Buffer.from('window.lightProbe = [2,13,17];\n')
  await writeFile(join(assets,'hdri.js.gz'),gzipSync(bytes))
  assert(files.has('assets/hdri.js'));assert(!files.has('assets/hdri.js.gz'))
  assert.deepEqual(await readStaticAsset('assets/hdri.js',base),bytes)
  await writeFile(join(assets,'products.js.gz'),gzipSync(bytes))
  assert(files.has('assets/products.js'));assert(!files.has('assets/products.js.gz'))
  assert.deepEqual(await readStaticAsset('assets/products.js',base),bytes)
  await writeFile(join(assets,'products.js.gz'),gzipSync(Buffer.alloc(packedLimits.get('assets/products.js')+1)))
  await assert.rejects(readStaticAsset('assets/products.js',base))
  for(const [file,limit] of packedLimits) {
    assert(files.has(file),file);assert(!files.has(file+'.gz'),file)
    const source=await readFile(new URL('../../'+file,import.meta.url))
    assert(source.length<=limit,file+' fits its limit')
    await writeFile(join(dir,file+'.gz'),gzipSync(source))
    assert.deepEqual(await readStaticAsset(file,base),source)
    await writeFile(join(dir,file+'.gz'),gzipSync(Buffer.alloc(limit+1)))
    await assert.rejects(readStaticAsset(file,base),undefined,file)
  }
  await writeFile(join(assets,'other.js.gz'),gzipSync(bytes))
  await assert.rejects(readStaticAsset('assets/other.js',base),{code:'ENOENT'})
  await writeFile(join(assets,'hdri.js.gz'),Buffer.from('broken'))
  await assert.rejects(readStaticAsset('assets/hdri.js',base))
  await writeFile(join(assets,'hdri.js'),bytes);assert.deepEqual(await readStaticAsset('assets/hdri.js',base),bytes)
})
