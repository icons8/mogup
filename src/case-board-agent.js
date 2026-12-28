// The Board view for the assistant. Every command makes the change that the same control in the panel makes,
// through the functions of that control, and leaves the board open. The commands are listed in scene-actions.js.
const boardCommands = (() => {
  const fail = message => { throw Error(message) }
  const full = () => fail(tr('board.upTo', { count: boardMost }))
  function boardCase() {
    if (!project || !['board', 'editor'].includes(page)) fail(tr('board.openCase'))
    // An unsaved frame and a draft are single frames.
    if (standalone()) fail(tr('board.saveToCase'))
    return project
  }
  function show(p) {
    boardTrouble = { of: null, text: '' }
    if (boardShown()) return refreshBoard()
    if (page === 'editor') window.dispatchEvent(new Event('mogup-frame-visit'))
    p.folio = false
    p.boardView = true
    visitedCase = p
    page = 'board'
    $('main').classList.remove('full')
    redraw()
  }
  // Everything is checked before the first change.
  function set({ frames: numbers, format, background, strip, swap }) {
    const p = boardCase(), now = boardContent(p), change = {}
    if (numbers) {
      const chosen = [...new Set(numbers.map(n => frameNumber(p.frames, n)))].map(i => p.frames[i - 1]), pictures = now.frames.filter(boardPicture)
      if (chosen.some(f => !f)) fail(tr('agentContext.thereIsNoSuchFrame'))
      if (chosen.length + pictures.length > boardMost) full()
      change.frames = [...chosen, ...pictures]
    }
    if (strip) {
      if (!now.colors.length) fail(tr('board.kitNote'))
      const strips = stripsOf(now.colors.length)
      if (!strips.includes(strip)) fail(tr('board.noStrip', { names: strips.join(', ') }))
      change.strip = strip
    }
    if (swap?.some(n => n > now.tiles.length - now.frames.length + (change.frames || now.frames).length)) fail(tr('board.noTile'))
    if (format) change.format = format === '4:3' ? 'wide' : format
    if (background) change.ground = background
    editBoard(p, change)
    if (swap && swap[0] !== swap[1]) editBoard(p, boardSwap(boardContent(p), swap[0] - 1, swap[1] - 1))
    show(p)
    return tr('board.updated')
  }
  async function picture({ attachment, kit, variant, picture: number, tile, fit, remove }, { media = [] } = {}) {
    const p = boardCase(), sources = [attachment, kit, number].filter(v => v !== undefined)
    if (sources.length !== 1 || (number === undefined ? remove : tile !== undefined || !remove === !fit)) fail(tr('board.chooseImage'))
    if (number !== undefined) {
      const content = boardContent(p), item = namedItem(boardPictures(content), number, v => [uploads.get(v.id)?.filename], 'picture')
      if (!item) fail(tr('board.noImage'))
      if (remove && content.frames.length === 1 && p.frames.length) fail(tr('board.chooseMockup'))
      editBoard(p, { frames: remove ? content.frames.filter(f => f !== item) : fitPicture(content.frames, item, fit === 'fit') })
      show(p)
      return tr('board.updated')
    }
    const { frames, tiles } = boardContent(p)
    if (frames.length >= boardMost) full()
    if (tile > tiles.length + 1) fail(tr('board.noTile'))
    let id
    if (kit !== undefined) id = brandImageId(agentKitEntry({ kit, variant }))
    else {
      // Only what the person attached to this message.
      const item = media[attachment - 1], file = item?.photo || item?.pdf
      if (!file) fail(tr('board.noAttachment'))
      let img
      try { img = await readBoardPicture(file) } catch (error) { fail(pictureTrouble(error)) }
      if (project !== p) { img.close(); fail(tr('agent.theFrameOrTheSelection')) }
      id = storeBrandImage(img, item.name)
    }
    // The board can change while the file is read.
    const content = boardContent(p), { fit: own, ...record } = pictureRecord(id, p, kit !== undefined)
    if (content.frames.length >= boardMost) full()
    editBoard(p, addedPictures(content, [{ ...record, ...((fit ? fit === 'fit' : own) && { fit: true }) }], tile && tile - 1))
    show(p)
    return tr('board.imageAdded')
  }
  async function save({ format, longSide }) {
    const p = boardCase()
    if (!boardContent(p).tiles.length) fail(tr('board.chooseMockup'))
    if (!boardShown()) show(p)
    const name = await exportBoard({ format, longSide })
    if (name) return tr('agentContext.sentToDownloads', { name })
    const reason = $('#export [role=status]')?.textContent
    if (dlg.open) dlg.close()
    fail(reason || tr('agentContext.theExportDidNotFinish'))
  }
  // What the assistant sees. Tiles are counted the way scene_set_board counts them.
  function state() {
    if (!project || !['board', 'editor'].includes(page) || standalone()) return
    const content = boardContent(project), { format, ground, strip, colors, tiles } = content, pictures = boardPictures(content), strips = stripsOf(colors.length)
    return { open: boardShown(), format: format === 'wide' ? '4:3' : format, background: ground, ...(colors.length && { strip: strips.includes(strip) ? strip : 'columns', strips }),
      tiles: tiles.map(({ type, index }, i) => {
        const item = content.frames[index]
        return i + 1 + ' ' + (type === 'image' ? 'picture ' + (pictures.indexOf(item) + 1) + (kitRole(item.id) && ' ' + kitRole(item.id)) + (item.fit ? ' (fit)' : ' (fill)') :
          type === 'mockup' ? 'frame ' + (project.frames.indexOf(item) + 1) + ' ' + frameTitle(item.s) : type)
      }), room: boardMost - content.frames.length }
  }
  // All that one request changed is one step of undo.
  function together(p) {
    const last = boardSteps.get(p)?.undo.at(-1)
    return () => {
      const undo = boardSteps.get(p)?.undo, from = undo && last ? undo.indexOf(last) + 1 : 0
      if (!undo || last && !from || undo.length - from < 2) return
      undo.splice(from, undo.length, { before: undo[from].before, after: undo.at(-1).after })
    }
  }
  return { set, picture, save, state, together }
})()
