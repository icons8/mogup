// The question before the desktop app closes. A browser tab has only beforeunload in flow.js.
// A separate window: the one that is open under it stays as it is until the person comes back.
const exitDialog = document.createElement('dialog')
exitDialog.id = 'exitQuestion'
document.body.append(exitDialog)
const EXIT_SAVE_LIMIT = 10000
let exitView = '', // frame, kit, busy or failed
  exitDropped = '', // the view in which the person chose Don't save
  exitSaving = 0, // since when the window has been saving
  exitAgain = false, // Mogup starts anew right after it has closed
  exitQuiet = false, // saving without a question
  exitEnding = null // saving because the computer shuts down

function leaveMogup() {
  window.mogupExit.answer('close')
  // Still here: while the page was saving, the person chose Stay in the system box.
  setTimeout(() => { if (exitDialog.open) stayInMogup() }, 500)
}
function stayInMogup() {
  exitAsking = false
  exitView = exitDropped = ''
  exitDialog.close()
  exitDialog.replaceChildren() // its fields have the names of the save window
  if ($('#updateResult')?.textContent === tr('settings.restarting')) $('#updateResult').textContent = ''
  window.mogupExit.answer('stay')
  saveWarning()
}
function exitReasons() {
  const all = [...projects, ...(temporary ? [temporary.owner] : [])].flatMap(p=>p.frames)
  return [
    all.some(f=>f.rendering) && tr('exit.image'),
    finalRunning && tr('exit.final'),
    activeExports && tr('exit.export'),
    openChats().some(c=>Object.values(c.chats || {}).some(list=>list.some(m=>m.waiting))) && tr('exit.chat'),
    window.chatDraftBusy() && tr('exit.attachment'),
    [...brandReads].some(({kit})=>kitKnown(kit)) && tr('exit.brandKit'),
  ].filter(Boolean)
}
const exitNeeds = () => temporaryToSave() && temporary.owner === project ? 'frame' :
  brief?.editing && caseChanged() ? 'kit' : exitReasons().length ? 'busy' : ''
// The changes of saved cases need no question.
async function exitFlush(maps = true) {
  await window.mogupGeneration?.finish()
  if (!dirty && !writing) return true
  await reconnectStudio(maps)
  return flushStudio()
}

function showExit(view, cause = saveCause()) {
  exitView = view
  const reasons = exitReasons()
  const note = reasons.length ? '<p>' + [...reasons, (exitAgain ? tr('exit.restartWillStop',{count:reasons.length}) : tr('exit.willStop',{count:reasons.length}))].join(' ') + '</p>' : ''
  const cancel = '<button class="outline" data-exit="stay">' + tr('hdri.cancel') + '</button>'
  const dontSave = '<button class="outline" data-exit="discard">' + tr('exit.dontSave') + '</button>'
  const [title, body] = {
    frame: () => [tr('library.saveFrameQuestion'), note + frameSaveBody(temporary.owner) + row(dontSave, cancel)],
    kit: () => [tr('exit.saveKitQuestion'), note + '<button class="primary" data-exit="kit">' + tr('exit.saveChanges') + '</button>' + row(dontSave, cancel)],
    busy: () => [(exitAgain ? tr('exit.restartQuestion') : tr('exit.closeQuestion')), note + row(cancel, '<button class="primary" data-exit="close">' + (exitAgain ? tr('exit.restart') : tr('exit.close')) + '</button>')],
    failed: () => [tr('recovery.notSaved'), '<p role="alert">' + cause + '</p>' + note +
      '<button class="primary" data-exit="retry">' + tr('editing.tryAgain') + '</button>' +
      row('<button class="outline" data-exit="force">' + (exitAgain ? tr('exit.restartWithoutSaving') : tr('exit.closeWithoutSaving')) + '</button>', cancel)],
  }[view]()
  // A closed window has no height, so nothing in it moves before it opens.
  const from = exitDialog.offsetHeight
  swapHTML(exitDialog, spread('<h2>' + title + '</h2>', ico('close', 'X', tr('hdri.close'))) + '<div class="stack"' + (exitDialog.open ? ' data-motion="exit:' + view + '"' : '') + '>' + body + '</div>')
  if (from) unfoldFrom(exitDialog, from)
  if (view === 'frame') frameSaveForm(exitDialog, temporary, saveFrameAndLeave, () => void finishExit())
  if (!exitDialog.open) exitDialog.showModal()
}
// Unsaved work the person has not decided about: applied kit changes can belong to a frame that is not saved yet.
function exitUnasked() {
  const need = exitNeeds()
  return ['frame','kit'].includes(need) && need !== exitDropped ? need : ''
}
// The person has answered. Something may have changed while the window was open or saving.
async function finishExit() {
  if (exitUnasked()) return showExit(exitUnasked())
  exitSaving ||= Date.now()
  exitDialog.querySelectorAll('button').forEach(b=>b.disabled = true)
  const saved = await exitFlush()
  exitSaving = 0
  if (!saved) showExit('failed')
  else if (exitUnasked()) showExit(exitUnasked())
  else leaveMogup()
}
async function retryExit() {
  if (studioLoaded || saveError === 'restore' || exitUnasked()) return finishExit()
  // The saved projects did not open at the start. Adding this work to them starts the page again:
  // Mogup must not wait for its answer, and the next cross asks anew.
  exitSaving = Date.now()
  exitDialog.querySelectorAll('button').forEach(b=>b.disabled = true)
  window.mogupExit.answer('stay')
  const problem = await restoreSaving()
  exitSaving = 0
  window.mogupExit.answer('shown')
  if (problem) showExit('failed', problem)
  else void finishExit()
}
async function saveFrameAndLeave(...target) {
  exitSaving = Date.now()
  try {
    if (exitDropped !== 'kit' && brief?.editing && caseChanged() && !applyKitBeforeExit()) return tr('flow.applyTheBrandKitChanges')
    await reconnectStudio()
    return await keepTemporaryFrame(...target)
  } finally { exitSaving = 0 }
}
// A chosen kit may have a question of its own. Then the person answers it first.
function applyKitBeforeExit() {
  finishCase()
  if (!brief) return true
  stayInMogup()
}
exitDialog.addEventListener('click', e => {
  e.stopPropagation()
  const button = e.target.closest('button')
  if (!button || exitSaving) return
  const action = button.dataset.do === 'close' ? 'stay' : button.dataset.exit
  if (action === 'stay') stayInMogup()
  if (action === 'force') leaveMogup()
  if (action === 'discard') {
    exitDropped = exitView
    void finishExit()
  }
  if (action === 'kit' && applyKitBeforeExit() || action === 'close') void finishExit()
  if (action === 'retry') void retryExit()
})
exitDialog.addEventListener('cancel', e => {
  e.preventDefault()
  if (!exitSaving) stayInMogup()
})
// Chromium lets the second Escape close a window whatever the page says.
exitDialog.addEventListener('close', () => {
  if (exitDialog.open) return // asked again before this event came
  if (exitSaving) exitDialog.showModal()
  else if (exitView) stayInMogup()
})
// The editor and the window underneath get no keys and clicks. A released key still reaches them.
for (const type of ['keydown','pointerdown']) window.addEventListener(type, e => {
  if (!exitDialog.open) return
  e.stopImmediatePropagation()
  if ((e.metaKey || e.ctrlKey) && e.code === 'KeyS') e.preventDefault()
}, true)

async function saveBeforeShutdown() {
  // What is being typed or dragged right now counts too: a field gives its value when it loses focus,
  // and nothing is written during a drag.
  document.activeElement?.blur()
  drag = gesture = angleDrag = null
  // Without the lighting maps: all of them are stored already, and the system gives only a few seconds.
  await reconnectStudio(false)
  if (!exitSaving && temporaryToSave() && temporary.owner === project) await keepUnsavedFrames()
  await exitFlush(false)
}
async function askBeforeExit(ending, again = false) {
  if (ending) {
    // Asked twice in a row: one save, or the frame would get into drafts twice.
    await (exitEnding ||= saveBeforeShutdown().finally(()=>{ exitEnding = null }))
    return window.mogupExit.answer('saved')
  }
  exitAgain = again
  // No answer while saving takes too long: then the system asks whether to close without it.
  if (exitDialog.open) return exitSaving && Date.now() - exitSaving > EXIT_SAVE_LIMIT || window.mogupExit.answer('shown')
  if (exitQuiet) return
  exitAsking = true
  if (keepingFrame) {
    // The frame is being saved right now: whether to ask about it is known only after that.
    exitQuiet = true
    await keepingFrame.catch(()=>{}).finally(()=>{ exitQuiet = false })
  }
  const view = exitNeeds()
  if (view) showExit(view)
  else {
    exitQuiet = true
    const saved = await exitFlush().finally(()=>{ exitQuiet = false })
    if (saved && !exitUnasked()) { exitAsking = false; return leaveMogup() }
    showExit(saved ? exitUnasked() : 'failed')
  }
  window.mogupExit.answer('shown')
}
window.mogupExit?.listen(askBeforeExit)
