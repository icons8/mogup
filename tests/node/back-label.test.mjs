import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import '../../src/romanize.js'

// Russian names are written as romanize() returns them and turned back into Cyrillic here.
const letters = 'A,B,V,G,D,E,ZH,Z,I,J,K,L,M,N,O,P,R,S,T,U,F,H,TS,CH,SH,SCH,,Y,,E,YU,YA'.split(',')
const ru = text => text.replace(/SCH|ZH|TS|CH|SH|YU|YA|[A-Z]/g, letter => String.fromCodePoint(0x430 + letters.indexOf(letter)))
const source = readFileSync(new URL('../../src/back-label.js', import.meta.url), 'utf8').replaceAll('\r\n', '\n')
const start = source.indexOf('function localBackLabel'), end = source.indexOf('\n}\n', start) + 2
assert(start >= 0 && end > start)
const label = Function('amountUnits', 'labelMarket', source.slice(start, end) + '\nreturn localBackLabel')('ml|g', d => d.market)
const write = (product, market = 'us') => label({product, market, note: ''}).text.split('\n\n')

test('the offline label knows Russian product names', () => {
  const kinds = [
    ['Chocolate assortment', /^Ingredients: sugar/, ['SHOKOLAD', 'KONFETA', 'PRALINE', 'TRYUFEL']],
    ['Beverage', /^Ingredients: water/, ['NAPITOK', 'SOK', 'LIMONAD', 'CHAJ', 'VODA', 'KOFE']],
    ['Body care', /^Directions/, ['KREM', 'SHAMPUN', 'MYLO', 'KOSMETIKA']],
    ['Product details', /^Storage/, ['BUMAGA', 'TSOKOL', 'PROSCHAJ']],
  ]
  for (const [title, copy, names] of kinds) for (const name of names) {
    const us = write(ru(name))
    assert.equal(us[0], title, name)
    assert.match(us[1], copy, name)
    assert.equal(write(ru(name), 'eu')[0], ru(name))
  }
  assert.match(write(ru('SHOKOLAD MINDAL'))[1], /almonds/)
})
test('English names that look like Russian stems keep their own title and copy', () => {
  for (const name of ['Sokol', 'VODA', 'Mylar tape', 'KREMLIN', 'Napit', 'Chaj', 'Kofe', 'Konfetti', 'Mindal', 'Limonada', 'Krem'])
    assert.deepEqual(write(name), [name, 'Storage', 'Keep dry. See base for production date and batch.'])
  assert.equal(write('Dark chocolate')[0], 'Dark chocolate')
})
