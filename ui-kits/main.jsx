import React, { useState, useEffect, useRef, useLayoutEffect } from 'react'
import { createRoot } from 'react-dom/client'
import { Composer } from './Composer'
import {
  MousePointer2,
  Move,
  RotateCw,
  Scaling,
  Hand,
  Orbit,
  Undo2,
  Redo2,
  Sun,
  Moon,
  Eye,
  EyeOff,
  Upload,
  Search,
  Plus,
  Minus,
  ChevronDown,
  Grid3X3,
  Maximize,
  RotateCcw,
  Trash2,
  Copy,
  Image as Picture,
  X,
  Layers,
  SlidersHorizontal,
  ArrowUpRight,
  Move3d,
} from 'lucide-react'

const kits = { assistant: 'assistant-ui', vercel: 'AI Elements', agents: 'Agents Kit' }
const views = [
  ['Free', 0, 17],
  ['Front', 0, 0],
  ['Left', -90, 0],
  ['Right', 90, 0],
  ['Top', 0, 89.9],
  ['Isometric', 42, 32],
  ['Three quarters', -35, 16],
]
const tools = [
  [MousePointer2, 'Select', 'V'],
  [Move, 'Move', 'M'],
  [RotateCw, 'Rotate', 'R'],
  [Scaling, 'Resize object', 'S'],
  [Hand, 'Pan canvas', 'H'],
  [Orbit, 'Orbit scene', 'O'],
]
const clamp = (v, min, max) => Math.min(max, Math.max(min, v))
const thumb = (kind) => <img draggable={false} src={'thumbs/' + kind + '.png'} alt="" />
const visible = (s) => s.items.filter((o) => !o.hidden)
const ground = (s, dark) => s.ground || (dark ? '#242832' : '#eff2f8')
const initial = initialScene()
function Btn({ label, children, active, ...props }) {
  return (
    <button type="button" {...props} aria-label={label} title={label} data-active={active || undefined}>
      {children}
    </button>
  )
}
function Segments({ labels, active, select }) {
  return (
    <div className="segments">
      {labels.map((t, i) => (
        <button key={t} data-active={i === active} onClick={() => select(i)}>
          {t}
        </button>
      ))}
    </div>
  )
}
function Menu({ value, options, select, label, children }) {
  return (
    <label className="menu">
      {children || options[value]}
      <ChevronDown size={12} />
      <select aria-label={label} value={value} onChange={(e) => select(e.target.value)}>
        {Object.entries(options).map(([k, t]) => (
          <option key={k} value={k}>
            {options === kits ? Object.keys(kits).indexOf(k) + 1 + ' · ' + t : t}
          </option>
        ))}
      </select>
    </label>
  )
}
function Axis({ scene, setView }) {
  const a = scene.angle * rad,
    b = scene.elev * rad
  const axes = [
    [Math.cos(a), Math.sin(a) * Math.sin(b), Math.sin(a) * Math.cos(b), 'X', '#fc6576', 3],
    [0, -Math.cos(b), Math.sin(b), 'Y', '#35bb85', 4],
    [-Math.sin(a), Math.cos(a) * Math.sin(b), Math.cos(a) * Math.cos(b), 'Z', '#498aff', 1],
  ]
  return (
    <svg className="axis" viewBox="-34 -34 68 68" aria-label="Camera axes">
      {axes
        .sort((a, b) => a[2] - b[2])
        .map(([x, y, z, name, color, i]) => (
          <g
            key={name}
            role="button"
            tabIndex="0"
            aria-label={views[i][0]}
            onClick={() => setView(i)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') setView(i)
            }}
          >
            <title>{views[i][0]}</title>
            <path
              stroke={color}
              strokeWidth="1.6"
              d={'M' + -x * 13 + ' ' + -y * 13 + 'L' + x * 23 + ' ' + y * 23}
            />
            <circle cx={-x * 13} cy={-y * 13} r="3" fill={color} opacity=".5" />
            <circle cx={x * 23} cy={y * 23} r="7.5" fill={color} />
            <text x={x * 23} y={y * 23 + 3.2} textAnchor="middle" fill="white">
              {name}
            </text>
          </g>
        ))}
    </svg>
  )
}
function Colors({ value, set }) {
  return (
    <>
      <label className="color">
        <i style={{ background: value }} />
        {value.toUpperCase()}
        <input aria-label="Choose a color" type="color" value={value} onChange={(e) => set(e.target.value)} />
      </label>
      <div className="swatches">
        {['#eff2f8', '#ffffff', '#1b2030', '#3979ff', '#d4f8ee', '#ded6ff', '#ffe3d2'].map((v) => (
          <Btn key={v} label={v} active={value === v} style={{ background: v }} onClick={() => set(v)} />
        ))}
      </div>
    </>
  )
}
function App() {
  const [key, theme] = location.hash.slice(1).split('/')
  const [kit, setKit] = useState(Object.hasOwn(kits, key) ? key : 'assistant')
  const [dark, setDark] = useState(theme === 'dark')
  const [scene, setScene] = useState(initial)
  const [selected, select] = useState(null)
  const [tool, setTool] = useState(0)
  const [ready, setReady] = useState(false)
  const [error, setError] = useState('')
  const [grid, setGrid] = useState(true)
  const [preview, setPreview] = useState(false)
  const [tab, setTab] = useState(0)
  const [search, setSearch] = useState(null)
  const [drawer, setDrawer] = useState('')
  const [message, notify] = useState('')
  const [light, setLight] = useState(false)
  const [bbox, setBox] = useState(null)
  const canvas = useRef(),
    gesture = useRef(),
    past = useRef([]),
    future = useRef([]),
    timer = useRef()
  const currentScene = useRef(scene)
  currentScene.current = scene
  const item = scene.items[selected]
  const bg = ground(scene, dark)
  const index = visible(scene).indexOf(item)
  const catalog = (tab ? screens : Object.keys(kinds)).filter((k) =>
    library[k].toLowerCase().includes(search?.trim().toLowerCase() || ''),
  )
  function say(s) {
    clearTimeout(timer.current)
    notify(s)
    timer.current = setTimeout(() => notify(''), 2800)
  }
  function save() {
    past.current.push(scene)
    if (past.current.length > 48) past.current.shift()
    future.current = []
  }
  function change(patch) {
    save()
    setScene({ ...scene, ...patch })
  }
  function patchItem(patch, i = selected) {
    change({ items: scene.items.map((o, j) => (i === j ? { ...o, ...patch } : o)) })
  }
  function choose(i) {
    select(i)
    setLight(false)
  }
  function undo(redo = false) {
    const a = redo ? future : past,
      b = redo ? past : future
    if (!a.current.length) return
    b.current.push(scene)
    setScene(a.current.pop())
    choose(null)
  }
  function place(o) {
    if (scene.items.length >= 18) return say('The demo holds up to 18 objects')
    change({ items: [o, ...scene.items] })
    choose(0)
    setTool(0)
    setDrawer('')
  }
  function add(k, x = 0.5, y = 0.5) {
    if (!ready || !Object.hasOwn(library, k)) return
    const size = [
      'box',
      'can',
      'bottle',
      'book',
      'tag',
      'web',
      'city',
      'phone',
      'poster',
      'billboard',
    ].includes(k)
      ? 0.39
      : 0.58
    const o = piece(k)
    o.scale = o.height = size
    o.y = 1.8 - size * 1.78
    const p = new T.Vector3(0, 1.8, 0).project(camera)
    const pos = new T.Vector3(x * 2 - 1, 1 - y * 2, p.z).unproject(camera)
    const offset = new T.Vector3(0, 0, 1.72).applyQuaternion(camera.quaternion)
    pos
      .lerp(new T.Vector3(0, 1.8, 0), 1.72 / camera.position.distanceTo(new T.Vector3(0, 1.8, 0)))
      .add(offset)
    o.x = pos.x
    o.y += pos.y - 1.8
    o.z = pos.z
    place(o)
  }
  function remove() {
    if (!item) return
    change({ items: scene.items.filter((_, j) => j !== selected) })
    choose(null)
  }
  function setView(i) {
    const [, angle, elev] = views[i]
    change({ angle, elev })
  }
  function fit() {
    change({ zoom: 1, px: 0, py: 0 })
  }
  function zoom(factor) {
    change({ zoom: clamp(scene.zoom * factor, 0.28, 3.5) })
  }
  function png() {
    if (!ready) return
    const c = document.createElement('canvas'),
      { clientWidth: w, clientHeight: h } = canvas.current
    drawFrame(c, { ...scene, ground: bg }, 2048, Math.round((2048 * h) / w))
    const a = document.createElement('a')
    a.download = 'Mogup-Mori-Tea.png'
    a.href = c.toDataURL()
    a.click()
  }
  function command(q) {
    const text = q.toLowerCase()
    const colors = {
      'light blue': '#bcdeff',
      white: '#ffffff',
      black: '#14151a',
      pink: '#ffd9e7',
      green: '#b7efcc',
      blue: '#3378ff',
      red: '#ff5f55',
      yellow: '#ffdf63',
      gray: '#e1e3e7',
    }
    const color =
      text.match(/#[a-f\d]{6}/)?.[0] || Object.entries(colors).find(([word]) => text.includes(word))?.[1]
    const kind = Object.keys(library).find((k) => text.includes(library[k].toLowerCase()))
    if (color && text.includes('background')) {
      change({ ground: color })
      choose(null)
    } else if (kind && /add|create|put/.test(text)) add(kind)
    else if (item && color) patchItem({ color })
    else if (/top|above/.test(text)) setView(4)
    else if (text.includes('undo')) undo()
    else if (text.includes('grid')) setGrid(!grid)
    else return say('Demo commands · Add a can, background #CBDEFF, top view')
    say('Done · ' + q.slice(0, 48))
  }
  async function attach(file) {
    const target = item || visible(scene)[0]
    if (!target) return say('Choose an object for the artwork')
    try {
      const img = await createImageBitmap(file)
      if (currentScene.current !== scene) {
        img.close()
        return say('The scene has changed. Choose the file again')
      }
      const id = 'image' + uploads.size
      uploads.set(id, img)
      patchItem(
        target.pages
          ? { pages: [id], page: 0 }
          : { logo: id, layers: { ...target.layers, logo: transform(0, 290) } },
        scene.items.indexOf(target),
      )
    } catch {
      say('Could not open the image')
    }
  }
  useEffect(() => {
    initialize()
      .then((engine) => {
        render = engine
        setReady(true)
      })
      .catch(() => setError('To see 3D, open the file in Chrome with WebGL 2'))
  }, [])
  useEffect(() => {
    history.replaceState(null, '', '#' + kit + '/' + (dark ? 'dark' : 'light'))
    document.title = 'Mogup · ' + kits[kit] + ' · ' + (dark ? 'Dark' : 'Light')
  }, [kit, dark])
  useLayoutEffect(() => {
    if (!ready) return
    const c = canvas.current
    const paintScene = () => {
      const w = c.clientWidth,
        h = c.clientHeight
      if (!w || !h) return
      drawFrame(c, { ...scene, ground: bg }, Math.round(Math.min(2100, w * (gesture.current ? 1 : 1.8))), h)
      setBox(index >= 0 ? frameBox(index, w, h) : null)
    }
    paintScene()
    const resize = new ResizeObserver(() => {
      if (c.clientWidth !== width || c.clientHeight !== height) {
        width = c.clientWidth
        height = c.clientHeight
        paintScene()
      }
    })
    let width = c.clientWidth,
      height = c.clientHeight
    resize.observe(c)
    return () => resize.disconnect()
  }, [ready, scene, index, bg])
  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape') {
        setPreview(false)
        setDrawer('')
        choose(null)
        setSearch(null)
        e.target.blur()
        return
      }
      if (e.target.closest('input,textarea,[contenteditable]')) return
      const k = e.key.toUpperCase()
      if (e.metaKey || e.ctrlKey) {
        if (k === 'Z') {
          e.preventDefault()
          undo(e.shiftKey)
        }
        return
      }
      if ('123'.includes(k)) setKit(Object.keys(kits)[+k - 1])
      if (k === 'T') setDark(!dark)
      if (k === 'DELETE' || k === 'BACKSPACE') remove()
      if (k === 'F') fit()
      const t = tools.findIndex((a) => a[2] === k)
      if (t >= 0) {
        setTool(t)
        setLight(false)
      }
    }
    addEventListener('keydown', onKey)
    return () => removeEventListener('keydown', onKey)
  })
  function start(e, mode) {
    if (!ready || gesture.current || preview) return
    e.preventDefault()
    const c = canvas.current,
      r = c.getBoundingClientRect()
    const x = (e.clientX - r.left) / r.width,
      y = (e.clientY - r.top) / r.height
    const hit = scene.items.indexOf(visible(scene)[hitModel(x, y)])
    let i = selected
    if (!mode) {
      if (e.button === 2 || tool === 5) mode = 'orbit'
      else if (e.button === 1 || tool === 4) mode = 'pan'
      else if (light) mode = 'light'
      else {
        i = hit >= 0 ? hit : tool > 0 && item && !item.hidden ? selected : null
        choose(i)
        mode = i == null ? 'orbit' : ['move', 'move', 'rotate', 'scale'][tool]
      }
    }
    const center = new T.Vector3(0, 1.8, 0)
    if (i != null) {
      const o = scene.items[i]
      center.set(o.x, o.y + 1.78 * o.height, o.z)
    }
    const projected = center.project(camera)
    const startPoint = new T.Vector3(x * 2 - 1, 1 - 2 * y, projected.z).unproject(camera)
    gesture.current = { mode, i, x, y, r, scene, startPoint, projected, moved: false }
    e.currentTarget.setPointerCapture(e.pointerId)
  }
  function move(e) {
    const g = gesture.current
    if (!g) return
    const { r, i, scene: s, mode, projected } = g
    const x = (e.clientX - r.left) / r.width,
      y = (e.clientY - r.top) / r.height
    const dx = (x - g.x) * r.width,
      dy = (y - g.y) * r.height
    if (!g.moved) {
      if (Math.hypot(dx, dy) < 2) return
      g.moved = true
      save()
    }
    if (mode === 'orbit')
      setScene({ ...s, angle: s.angle + dx * 0.43, elev: clamp(s.elev + dy * 0.35, -89.9, 89.9) })
    else if (mode === 'pan') setScene({ ...s, px: s.px + x - g.x, py: s.py + y - g.y })
    else if (mode === 'light')
      setScene({ ...s, direction: s.direction + dx, power: clamp(s.power - dy, 10, 220) })
    else {
      const o = { ...s.items[i] }
      if (mode === 'move') {
        const d = new T.Vector3(x * 2 - 1, 1 - 2 * y, projected.z).unproject(camera).sub(g.startPoint)
        o.x += d.x
        o.y += d.y
        o.z += d.z
      }
      if (mode === 'rotate') {
        o.roll -= dx * 0.66
        o.pitch += dy * 0.52
      }
      if (mode === 'scale') {
        const dist = (a, b) =>
          Math.hypot((a * 2 - 1 - projected.x) * r.width, (1 - 2 * b - projected.y) * r.height)
        const scale = clamp((o.height * dist(x, y)) / Math.max(10, dist(g.x, g.y)), 0.1, 3.5)
        o.y += (o.height - scale) * 1.78
        o.height = o.scale = scale
      }
      setScene({ ...s, items: s.items.map((v, j) => (i === j ? o : v)) })
    }
  }
  function end() {
    if (gesture.current?.moved) setScene((s) => ({ ...s }))
    gesture.current = null
  }
  const pointer = { onPointerMove: move, onPointerUp: end, onPointerCancel: end }
  const mode = preview ? 'preview' : ''
  const reset = (label, fn) => (
    <Btn label={'Reset ' + label} onClick={fn}>
      <RotateCcw size={13} />
    </Btn>
  )
  const zoomBar = (
    <div className="zoom float">
      <Btn label="Grid" active={grid} onClick={() => setGrid(!grid)}>
        <Grid3X3 />
      </Btn>
      <i />
      <Btn label="Zoom out" onClick={() => zoom(1 / 1.15)}>
        <Minus />
      </Btn>
      <Btn label="100 %" onClick={() => change({ zoom: 1 })}>
        {Math.round(scene.zoom * 100)}%
      </Btn>
      <Btn label="Zoom in" onClick={() => zoom(1.15)}>
        <Plus />
      </Btn>
      <Btn label="Fit (F)" onClick={fit}>
        <Maximize />
      </Btn>
    </div>
  )
  return (
    <div
      className={'editor ' + mode}
      data-kit={kit}
      data-theme={dark ? 'dark' : 'light'}
      data-drawer={drawer}
    >
      <header>
        <div className="project">
          <strong>Mogup</strong>
          <span>Mori Tea</span>
          <Menu label="UI kit (1, 2, 3)" value={kit} options={kits} select={setKit} />
        </div>
        <nav>
          {tools.map(([Icon, label, k], i) => (
            <React.Fragment key={k}>
              {i === 4 && <i />}
              <Btn
                label={label + ' (' + k + ')'}
                active={tool === i && !light}
                onClick={() => {
                  setTool(i)
                  setLight(false)
                }}
              >
                <Icon fill={i === 0 ? 'currentColor' : 'none'} />
              </Btn>
            </React.Fragment>
          ))}
        </nav>
        <div className="actions">
          <Btn label="Undo" disabled={!past.current.length} onClick={() => undo()}>
            <Undo2 />
          </Btn>
          <Btn label="Redo" disabled={!future.current.length} onClick={() => undo(true)}>
            <Redo2 />
          </Btn>
          <i />
          <Btn label={(dark ? 'Light' : 'Dark') + ' theme (T)'} onClick={() => setDark(!dark)}>
            {dark ? <Sun /> : <Moon />}
          </Btn>
          <Btn
            label={preview ? 'Back to the editor' : 'Preview'}
            active={preview}
            onClick={() => setPreview(!preview)}
          >
            {preview ? <X /> : <Eye />}
          </Btn>
          <Btn className="export" disabled={!ready} label="Export PNG" onClick={png}>
            <Upload />
            <span>Export</span>
          </Btn>
        </div>
      </header>
      <aside className="left">
        <div className="catalog">
          <h3>
            {search === null ? (
              'Library'
            ) : (
              <input
                autoFocus
                className="search"
                aria-label="Search the library"
                placeholder="Find a model"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            )}
            <Btn label="Search" onClick={() => setSearch(search === null ? '' : null)}>
              {search === null ? <Search /> : <X />}
            </Btn>
          </h3>
          <Segments labels={['Objects', 'Screens']} active={tab} select={setTab} />
          <div className="tiles">
            {catalog.map((k) => (
              <button
                key={k}
                title={'Add · ' + library[k]}
                draggable
                onDragStart={(e) => e.dataTransfer.setData('text/mogup', k)}
                onClick={() => add(k)}
              >
                {thumb(k)}
                <span>{library[k]}</span>
              </button>
            ))}
          </div>
          {!catalog.length && <small>Nothing found</small>}
        </div>
        <div className="layers">
          <h3>
            <span>
              Scene <small>{scene.items.length}</small>
            </span>
            <Btn
              label="Find and add an object"
              onClick={() => {
                setSearch('')
                setTab(0)
              }}
            >
              <Plus />
            </Btn>
          </h3>
          <div className="rows">
            {scene.items.map((o, i) => (
              <div key={i} data-active={selected === i} className={'layer ' + (o.hidden ? 'off' : '')}>
                <button
                  onClick={() => {
                    choose(i)
                    setDrawer('')
                  }}
                >
                  {thumb(o.name || o.kind)}
                  {o.name || library[o.kind]}
                </button>
                <Btn
                  label={(o.hidden ? 'Show ' : 'Hide ') + (o.name || library[o.kind])}
                  onClick={() => patchItem({ hidden: !o.hidden }, i)}
                >
                  {o.hidden ? <EyeOff /> : <Eye />}
                </Btn>
              </div>
            ))}
          </div>
        </div>
      </aside>
      <main
        style={{ background: bg }}
        className={grid && !preview ? 'grid' : ''}
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault()
          const r = canvas.current.getBoundingClientRect()
          add(
            e.dataTransfer.getData('text/mogup'),
            (e.clientX - r.left) / r.width,
            (e.clientY - r.top) / r.height,
          )
        }}
      >
        <canvas
          aria-label="3D scene"
          ref={canvas}
          style={{
            cursor: tool === 4 ? 'grab' : tool === 5 || light ? 'crosshair' : tool ? 'move' : 'default',
          }}
          onContextMenu={(e) => e.preventDefault()}
          onPointerDown={(e) => {
            setDrawer('')
            start(e)
          }}
          {...pointer}
          onWheel={(e) => {
            if (e.deltaY) zoom(Math.exp(-clamp(e.deltaY, -80, 80) * 0.002))
          }}
        />
        {!ready && <div className="wait">{error || 'Loading 3D…'}</div>}
        {!preview && (
          <>
            {bbox && (
              <div className="selection" style={bbox}>
                {['nw', 'ne', 'sw', 'se', 'rotate'].map((h) => (
                  <button
                    key={h}
                    className={h}
                    onPointerDown={(e) => start(e, h === 'rotate' ? 'rotate' : 'scale')}
                    aria-label={h === 'rotate' ? 'Rotate' : 'Scale'}
                    {...pointer}
                  >
                    {h === 'rotate' ? <RotateCw size={13} /> : null}
                  </button>
                ))}
              </div>
            )}
            <div className="view float">
              <Menu
                label="View"
                value={Math.max(
                  0,
                  views.findIndex(([, a, b]) => a === scene.angle && b === scene.elev),
                )}
                options={views.map((v) => v[0])}
                select={(i) => setView(+i)}
              />
            </div>
            <Axis scene={scene} setView={setView} />
            <div className="mini">
              <Btn label="Library" onClick={() => setDrawer(drawer === 'left' ? '' : 'left')}>
                <Layers />
              </Btn>
              <Btn label="Properties" onClick={() => setDrawer(drawer === 'right' ? '' : 'right')}>
                <SlidersHorizontal />
              </Btn>
            </div>
            {light && (
              <button
                className="lamp float"
                style={{
                  left: 50 + Math.sin(scene.direction * rad) * 31 + '%',
                  top: 38 - Math.cos(scene.direction * rad) * 24 + '%',
                }}
                onPointerDown={(e) => start(e, 'light')}
                {...pointer}
              >
                <Sun />
                {Math.round(scene.power)}%
              </button>
            )}
            <footer>
              <div className="composer">
                <Composer kit={kit} onPrompt={command} onFile={attach} />
              </div>
              {zoomBar}
            </footer>
            {message && (
              <div className="toast float" role="status">
                {message}
              </div>
            )}
          </>
        )}
      </main>
      <aside className="right">
        <Segments
          labels={['Object', 'Scene']}
          active={item ? 0 : 1}
          select={(i) => {
            if (i === (item ? 0 : 1)) return
            if (!i && !scene.items.length) return say('Add a model from the library')
            choose(
              i
                ? null
                : Math.max(
                    0,
                    scene.items.findIndex((o) => !o.hidden),
                  ),
            )
          }}
        />
        {item ? (
          <React.Fragment>
            <section>
              <h3>
                {item.name || library[item.kind]}
                <span>
                  <Btn
                    label="Duplicate"
                    onClick={() => place({ ...item, x: item.x + 0.35, y: item.y - 0.2, z: item.z + 0.25 })}
                  >
                    <Copy />
                  </Btn>
                  <Btn label="Delete" onClick={remove}>
                    <Trash2 />
                  </Btn>
                </span>
              </h3>
              {
                <button className="field" onClick={() => document.querySelector('.mk-add').click()}>
                  <Picture />
                  Replace design
                </button>
              }
              <Colors value={item.color} set={(color) => patchItem({ color })} />
            </section>
            <section>
              <h3>Material</h3>
              {[
                ['Matte', 12, 0],
                ['Gloss', 77, 11],
                ['Chrome', 90, 96],
              ].map(([name, gloss, metal]) => (
                <Btn
                  className="finish"
                  key={name}
                  label={name}
                  active={item.gloss === gloss}
                  onClick={() => patchItem({ gloss, metal })}
                >
                  <span style={{ '--tint': item.color }} />
                  {name}
                </Btn>
              ))}
            </section>
            <section>
              <h3>Position</h3>
              <button
                className="field"
                onClick={() => patchItem({ x: 0, y: 1.8 - item.height * 1.78, z: 0 })}
              >
                <Move3d />
                Center
              </button>
              <button className="field" onClick={() => patchItem({ yaw: 0, pitch: 0, roll: 0 })}>
                <RotateCcw />
                No rotation
              </button>
            </section>
          </React.Fragment>
        ) : (
          <>
            <section>
              <h3>Background {reset('background', () => change({ ground: null }))}</h3>
              <Colors value={bg} set={(ground) => change({ ground })} />
              <label className="gridcheck">
                Show grid
                <input type="checkbox" checked={grid} onChange={() => setGrid(!grid)} />
              </label>
            </section>
            <section>
              <h3>
                Studio light{' '}
                {reset('light', () => change({ look: 'studio', power: 100, direction: 0, softness: 72 }))}
              </h3>
              <div className="lights">
                {[
                  ['studio', 'Studio'],
                  ['soft', 'Soft'],
                  ['sun', 'Hard'],
                ].map(([look, name]) => (
                  <Btn
                    key={look}
                    label={name}
                    active={scene.look === look}
                    onClick={() => change({ look, softness: look === 'studio' ? 72 : undefined })}
                  >
                    <span />
                    {name}
                  </Btn>
                ))}
              </div>
              <Btn
                label="Move the light on the canvas"
                className="field"
                active={light}
                onClick={() => {
                  setLight(!light)
                  setTool(0)
                }}
              >
                <Sun />
                Light on the canvas
                <ArrowUpRight />
              </Btn>
            </section>
            <section>
              <h3>Camera {reset('camera', () => change({ angle: 0, elev: 17, zoom: 1, px: 0, py: 0 }))}</h3>
              <div className="angles">
                {[1, 6, 5].map((i) => (
                  <Btn
                    key={i}
                    label={views[i][0]}
                    active={scene.angle === views[i][1] && scene.elev === views[i][2]}
                    onClick={() => setView(i)}
                  >
                    <img alt="" src={'thumbs/view' + i + '.png'} />
                  </Btn>
                ))}
              </div>
              <button className="field" onClick={fit}>
                <Maximize />
                Fit to screen
              </button>
            </section>
          </>
        )}
      </aside>
    </div>
  )
}
createRoot(document.getElementById('root')).render(<App />)
