'use strict'
// The floor of a scene never moves. Above it objects are free, down they go until their lowest point touches it.
// Every edit follows this one rule: holdFloor() before it, apply() after it.
// {floorY} is only in scenes that were saved with an object under zero: their floor stays where they had it.
const nearFloor = 7e-4
const roundY = y => +y.toFixed(6) || 0
const sceneFloor = (s, boxes = s.items.filter(o => !o.hidden).map(itemBox)) => {
  const low = s.floorY ?? Math.min(0, ...boxes.map(b => b.min.y))
  return low < -nearFloor ? low : 0
}
const planOverlap = (a, b) => {
  const [w, d] = ['x', 'z'].map(k => Math.min(a.max[k], b.max[k]) - Math.max(a.min[k], b.min[k]))
  const area = b => (b.max.x - b.min.x) * (b.max.z - b.min.z)
  return w > 0 && d > 0 ? w * d / Math.max(1e-9, Math.min(area(a), area(b))) : 0
}
// {top} lies on {base} or in it: a sheet in a folder, a card on a box. Two bottles side by side only brush each other.
const liesOn = (top, base) => {
  const share = planOverlap(top, base)
  return share > 0 && top.min.y >= base.min.y - nearFloor && top.min.y <= base.max.y + .02 &&
    (share > .2 || top.min.y >= base.max.y - .02)
}
// Each pile moves as one, so nothing in it shifts. {up}: only a pile that is under the floor.
function seatPiles(s, floor, up, except) {
  const seen = s.items.filter(o => !o.hidden)
  const boxes = new Map(seen.map(o => [o, itemBox(o)])), piles = new Map(seen.map(o => [o, [o]]))
  for (const a of seen) for (const b of seen) {
    const from = piles.get(a), to = piles.get(b)
    if (from === to || !(liesOn(boxes.get(a), boxes.get(b)) || !up && boxes.get(a).min.y > boxes.get(b).max.y && planOverlap(boxes.get(a), boxes.get(b)) > .2)) continue
    to.push(...from)
    for (const o of from) piles.set(o, to)
  }
  for (const pile of new Set(piles.values())) {
    const by = floor - Math.min(...pile.map(o => boxes.get(o).min.y))
    if (Math.abs(by) < nearFloor || up && by < 0) continue
    for (const o of pile) if (o !== except) o.y = roundY(o.y + by)
  }
}
// On floor: everything comes down to zero, or up to it.
function settleScene(s, except) {
  if (!hasFloor(s) || !s.items.length) return
  if (s.floorY !== undefined || sceneFloor(s)) s.floorY = 0
  seatPiles(s, 0, false, except)
  // A pile is seated to a hair, a tilted object exactly.
  for (const o of s.items) if (o !== except && !o.hidden && (o.roll || o.pitch)) {
    const low = lowestPoint(o)
    if (Math.abs(low) < nearFloor && Math.abs(low) > 2e-6) o.y = roundY(o.y - low)
  }
}
// A new object is put on the floor of the scene it comes to.
function layNew(s, o, boxes) {
  if (!hasFloor(s)) return
  const by = sceneFloor(s, boxes) - lowestPoint(o)
  if (Math.abs(by) > nearFloor || o.roll || o.pitch) o.y = roundY(o.y + by)
}
// Remembers where the objects are before an edit. apply() may follow every step of a drag: it counts from here each time,
// and reset() takes back what the floor did at the step before.
function holdFloor(s) {
  const on = hasFloor(s), was = new Map(), lifted = new Set()
  if (on) for (const o of s.items) was.set(o, {...o, box: itemBox(o)})
  const visible = [...was.values()].filter(o => !o.hidden), floor = on ? sceneFloor(s, visible.map(o => o.box)) : 0
  // Turning around the vertical and moving aside change no height.
  const reshaped = (o, w) => Object.keys({...w, ...o}).some(k => !['x', 'y', 'z', 'yaw', 'start', 'layers', 'box'].includes(k) && o[k] !== w[k])
  function pileOn(base, pile = new Set([base])) {
    for (const [o, w] of was) if (!pile.has(o) && !w.hidden && w.box.min.y > floor + nearFloor && liesOn(w.box, was.get(base).box)) {
      pile.add(o)
      pileOn(o, pile)
    }
    return pile
  }
  return {
    floor,
    // Height of an object above the floor before the edit.
    above: o => on ? was.get(o).box.min.y - floor : Infinity,
    reset() {
      for (const o of lifted) o.y = was.get(o).y
      lifted.clear()
    },
    apply() {
      if (!hasFloor(s)) return
      if (!on) return seatPiles(s, s.floorY ?? 0, true)
      const kept = s.items.filter(o => was.has(o))
      if (!kept.length) return
      const level = s.floorY ?? floor, lows = new Map()
      let touched = kept.length < was.size
      for (const o of kept) {
        const w = was.get(o), low = reshaped(o, w) ? lowestPoint(o) : w.box.min.y + o.y - w.y
        lows.set(o, low)
        touched ||= o.hidden !== w.hidden || Math.abs(low - w.box.min.y) > 1e-6
      }
      if (!touched) return
      if (floor && s.floorY === undefined) s.floorY = floor
      const raised = new Set()
      for (const o of kept) {
        const w = was.get(o), low = lows.get(o), changed = Math.abs(low - w.box.min.y) > 1e-6
        // What stood on the floor stands on it after a turn or in another size.
        const stood = changed && o.y === w.y && !w.hidden && Math.abs(w.box.min.y - floor) < nearFloor
        const by = level - low
        if (o.hidden || !(low < level - 2e-6 || stood) || !o.roll && !o.pitch && Math.abs(by) < nearFloor) continue
        o.y = roundY(o.y + by)
        lifted.add(o)
        if (o.kind !== w.kind) continue
        for (const top of pileOn(o)) if (top !== o && lows.has(top) && !raised.has(top) && Math.abs(lows.get(top) - was.get(top).box.min.y) <= 1e-6) {
          raised.add(top)
          top.y = roundY(Math.max(top.y + by, top.y + level - lows.get(top)))
          lifted.add(top)
        }
      }
    },
  }
}
