// Requests and documents may be written in Cyrillic. Fold those letters to UPPERCASE Latin and
// everything else to lowercase, so matchers stay ASCII and a transliterated word never collides
// with an English one: PRINT came from Cyrillic, print did not. Also imported by the local server.
globalThis.romanize = (() => {
  const first = 0x430, yo = 0x451
  const letters = 'A,B,V,G,D,E,ZH,Z,I,J,K,L,M,N,O,P,R,S,T,U,F,H,TS,CH,SH,SCH,,Y,,E,YU,YA'.split(',')
  return text => String(text ?? '').toLowerCase().replace(/\p{Script=Cyrillic}/gu, letter => {
    const code = letter.codePointAt(0)
    return code === yo ? 'E' : letters[code - first] ?? letter
  })
})()
