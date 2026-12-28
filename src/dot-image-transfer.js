// In-memory attachment transport. Never accepts a path, URL, Library id or HTML.
// Chunks fit below the authenticated MCP endpoint's existing 64 KiB body cap.
(() => {
  const partBytes=32768-2, maxBytes=8*1024*1024
  function invalid(){throw Error('INVALID_IMAGE_TRANSFER')}
  function dimensions(b,mime){
    const v=new DataView(b.buffer,b.byteOffset,b.byteLength)
    if(mime==='image/png'){
      if(b.length<45||v.getUint32(0)!==0x89504e47||v.getUint32(4)!==0x0d0a1a0a||v.getUint32(8)!==13||v.getUint32(12)!==0x49484452||v.getUint32(b.length-8)!==0x49454e44)invalid()
      return [v.getUint32(16),v.getUint32(20)]
    }
    if(mime!=='image/jpeg'||b.length<12||v.getUint16(0)!==0xffd8||v.getUint16(b.length-2)!==0xffd9)invalid()
    let p=2
    while(p+4<b.length){
      if(b[p++]!==255)invalid()
      while(b[p]===255)p++
      const t=b[p++]
      if(t===217||t===218||p+2>b.length)invalid()
      const n=v.getUint16(p)
      if(n<2||p+n>b.length)invalid()
      if([192,193,194].includes(t)){if(n<8)invalid();return [v.getUint16(p+5),v.getUint16(p+3)]}
      p+=n
    }
    invalid()
  }
  function create(){
    let tuple=null,chunks=[],received=0,verified=null
    function append(a){
      if(!Number.isSafeInteger(a.size)||a.size<32||a.size>maxBytes||!['image/png','image/jpeg'].includes(a.mime)||!/^[a-f0-9]{64}$/.test(a.sha256)||!Number.isSafeInteger(a.part)||a.part<0||a.part>=Math.ceil(a.size/partBytes))invalid()
      const stamp=[a.size,a.mime,a.sha256].join(':')
      if(tuple&&tuple!==stamp)invalid()
      const n=Math.min(partBytes,a.size-a.part*partBytes)
      if(typeof a.data!=='string'||a.data.length!==4*Math.ceil(n/3)||!/^[A-Za-z0-9+/]+={0,2}$/.test(a.data))invalid()
      if(a.part>chunks.length)invalid()
      if(a.part<chunks.length){if(chunks[a.part]!==a.data)invalid();return received}
      const raw=atob(a.data)
      if(raw.length!==n||btoa(raw)!==a.data)invalid()
      tuple=stamp;chunks.push(a.data);received+=n;return received
    }
    async function finish(){
      if(verified)return verified
      if(!tuple)invalid()
      const [sz,mime,sha]=tuple.split(':')
      if(received!==Number(sz))invalid()
      verified=(async()=>{
        const b=new Uint8Array(received)
        let pos=0
        for(const s of chunks){const raw=atob(s);for(let i=0;i<raw.length;i++)b[pos++]=raw.charCodeAt(i)}
        const [w,h]=dimensions(b,mime)
        if(!w||!h||w>8192||h>8192||w*h>16_777_216)invalid()
        const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',b)),n=>n.toString(16).padStart(2,'0')).join('')
        if(digest!==sha)invalid()
        const image=await createImageBitmap(new Blob([b],{type:mime}),{imageOrientation:'none'})
        if(image.width!==w||image.height!==h){image.close();invalid()}
        return image
      })()
      return verified
    }
    return Object.freeze({append,finish})
  }
  globalThis.MogupImageTransfer=Object.freeze({create,partBytes,maxBytes})
})()
