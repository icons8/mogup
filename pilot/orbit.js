// Run in the Electron test profile after opening a frame with normal panels.
async function orbitTest(seconds=15,variant='') {
  const state=cur.s, angle=state.angle
  const samples=[],cost=[],first=performance.now()
  let last,t,frames=0
  do {
    t=await new Promise(requestAnimationFrame)
    const start=performance.now()
    state.angle=angle+27*Math.sin((t-first)*.0018)
    draw(true)
    if(frames++>15){
      samples.push(t-last)
      cost.push(performance.now()-start)
    }
    last=t
  } while (t-first<seconds*1000)
  const summary=a=>{
    a=[...a].sort((x,y)=>x-y)
    return [.5,.95,.99].map(p=>+a[Math.floor(a.length*p)]?.toFixed(2))
  }
  const data={variant,n:samples.length,size:[photo.width,photo.height],dpr:devicePixelRatio,
    fps: +(1000*samples.length/samples.reduce((x,y)=>x+y,0)).toFixed(2),
    intervals:summary(samples),draw:summary(cost),first:summary(samples.slice(0,240)),last:summary(samples.slice(-240))}
  state.angle=angle
  draw()
  return data
}
