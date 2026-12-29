// Says that projects are not being saved and helps to get saving back.
// A separate window: the person may have another one open when a save fails.
const saveDialog = document.createElement('dialog')
saveDialog.id = 'saveRecovery'
const saveNotice = document.createElement('div')
saveNotice.id = 'saveNotice'
saveNotice.setAttribute('role', 'alert')
saveNotice.hidden = true
document.body.append(saveNotice, saveDialog)
let exitAsking = false, // the question before closing (exit-dialog.js) says itself what is not saved
  unsavedAccepted = false, // the person chose to go on without saving
  noticeDismissed = '', // the cause for which the person put the notice away
  beforeNotice = null, // where the keyboard was before it came to the notice
  saveBusy = false,
  asidePath = '' // where the damaged database went, until the person has seen that saving works

const saveButton = (action, text, cls = 'outline') => '<button class="'+cls+'" data-save="'+action+'">'+text+'</button>'
function saveStep(name, title, body, buttons, problem = '') {
  saveDialog.dataset.step = name
  saveDialog.innerHTML = '<div class="stack"><h2>'+title+'</h2>'+body.map(text=>'<p>'+text+'</p>').join('')+
    '<p role="alert">'+esc(problem)+'</p>'+buttons.join('')+'</div>'
  if (!saveDialog.open) saveDialog.showModal()
}
// The database opens, but a file with the projects is gone from it. That is how it looks after its log was cut: no other
// window is to blame and trying again cannot help.
const projectsUnreadable = () => !studioLoaded && saveError === 'NotReadableError'
function saveCause(damaged) {
  if (damaged) return tr('recovery.damaged')
  if (saveError === 'QuotaExceededError') return tr('recovery.noSpace')
  if (saveError === 'copy') return tr('recovery.anotherWindow')
  if (saveError === 'restore' || projectsUnreadable()) return tr('recovery.unreadable')
  return studioLoaded ? tr('recovery.writeFailed') : tr('recovery.notOpened')
}
async function showWarning(problem) {
  // Only the desktop app can look at the files, and only it can set them aside.
  const state = (await window.mogupStorage?.check().catch(()=>null))?.state
  const damaged = state === 'damaged' || (state === 'ok' && projectsUnreadable())
  if (!failure || exitAsking) return
  saveStep('warning', tr('recovery.notSaved'), [saveCause(damaged), tr('recovery.workWillBeLost')], [
    ...(damaged ? [saveButton('consent', tr('recovery.setAsideMore'), 'primary')] : []),
    saveButton('retry', tr('editing.tryAgain'), damaged ? 'outline' : 'primary'),
    saveButton('continue', tr('recovery.continueWithoutSaving')),
  ], problem)
}
// Called on every change of the saving state.
function saveWarning() {
  if (saveBusy) return
  if (!failure) {
    unsavedAccepted = false
    noticeDismissed = ''
    saveNotice.hidden = true
    if (['warning','consent'].includes(saveDialog.dataset.step)) saveDialog.close()
    return
  }
  if (saveDialog.open || exitAsking) return
  if (!unsavedAccepted) showWarning()
  else if (noticeDismissed && noticeDismissed !== saveCause()) showNotice()
}
function showNotice() {
  noticeDismissed = ''
  saveNotice.innerHTML = '<span>'+tr('recovery.notSaved')+'</span>'+saveButton('open', tr('recovery.fix'))+saveButton('dismiss', tr('recovery.dismiss'))
  saveNotice.hidden = false
}
// Saving stays off: the top bar still says so and opens the window, and closing Mogup still asks.
function dismissNotice() {
  noticeDismissed = saveCause()
  const back = beforeNotice?.isConnected ? beforeNotice : $('header [data-do=saveInfo]')
  saveNotice.hidden = true
  back?.focus()
}

// Reads the record back through a new connection: a finished transaction alone is not proof.
async function savedForReal() {
  const {connection,values} = await readStudioSnapshot()
  connection.close()
  const saved = values.find(v=>v.projects)
  const ids = new Set(values.map(v=>v.id))
  return saved?.revision === revision && saved.projects.length === projects.length && saved.brandKits.length === brandKits.length &&
    [...uploads.keys(), ...customImages.keys()].every(id=>ids.has(id))
}
// Image and background numbers repeat between two sessions, so this window's ones get free numbers.
function renumber(value, images, papers) {
  if (!value || !(Array.isArray(value) || Object.getPrototypeOf(value) === Object.prototype)) return
  for (const key of Object.keys(value)) {
    if (images.has(value[key])) value[key] = images.get(value[key])
    else if (['bg','opaqueBg','lastPhoto'].includes(key) && papers.has(value[key])) value[key] = papers.get(value[key])
    else if (['generated','choices'].includes(key) && Array.isArray(value[key])) value[key] = value[key].map(id=>papers.get(id) ?? id)
    else renumber(value[key], images, papers)
  }
}
// Saving was off from the start and the old projects opened now: add this window's work to them.
async function addToSaved({connection,values}) {
  const saved = values.find(v=>v.projects)
  const own = [...projects.filter(p=>!(p.brand && !p.opened)), ...(temporaryToSave() ? framesAsDrafts(temporary.owner) : [])]
  const mine = structuredClone(studioRecord(own))
  const taken = new Set(values.map(v=>v.id)), images = new Map(), papers = new Map()
  let image = values.filter(v=>typeof v.id === 'string').length
  for (const id of uploads.keys()) if (taken.has(id)) {
    while (taken.has('\u0000asset'+image) || uploads.has('\u0000asset'+image)) image++
    images.set(id, '\u0000asset'+image++)
  }
  let paper = Math.max(7, ...[...taken].filter(id=>typeof id === 'number'))
  for (const id of customImages.keys()) papers.set(id, ++paper)
  renumber(mine, images, papers)
  // Unsent chat text is stored by position: the page, then every project followed by its frames.
  let position = saved.projects.reduce((n,p)=>n+1+p.frames.length, 1)
  const chatDrafts = own.flatMap(p=>[p,...p.frames]).flatMap(scope=>{
    const index = position++, chat = chatSessions.get(scope)
    return chat?.draft || chat?.media?.length ? [{index, draft:chat.draft || '', media:chat.media || []}] : []
  })
  const home = chatSessions.get(document), before = saved.chatDrafts?.find(d=>d.index === 0)
  if (home?.draft || home?.media?.length) chatDrafts.push({index:0, // the later record of a position wins
    draft:[before?.draft,home.draft].filter(Boolean).join('\n'), media:[...(before?.media || []),...(home.media || [])]})
  const [draft=null,...olderDrafts] = [mine.draft,...mine.olderDrafts,saved.draft,...(saved.olderDrafts || [])].filter(Boolean)
  const add = key => [...(saved[key] || []), ...mine[key]]
  await new Promise((resolve,reject)=>{
    const tx = connection.transaction('studio','readwrite'), store = tx.objectStore('studio')
    tx.oncomplete = resolve
    tx.onabort = () => reject(tx.error || Error('write'))
    const check = store.get('projects')
    check.onsuccess = () => {
      if (check.result?.revision !== saved.revision || check.result.savedBy !== saved.savedBy) return tx.abort()
      for (const [id,img] of uploads) { const key=images.get(id) || id; store.put({id:key,img,name:img.filename},key) }
      for (const [id,img] of customImages) { const key=papers.get(id); store.put({id:key,img,name:bgNames[id]},key) }
      store.put({...saved, revision:saved.revision+1, projects:add('projects'), designs:add('designs'), userStyles:add('userStyles'),
        brandKits:[...add('brandKits'),...(mine.kitDraft && saved.kitDraft ? [saved.kitDraft] : [])], kitDraft:mine.kitDraft || saved.kitDraft || null, chatDrafts:[...(saved.chatDrafts || []),...chatDrafts], draft, olderDrafts}, 'projects')
      store.put(saved.revision+1, 'revision')
    }
  }).finally(()=>connection.close())
}
// After a full disk Chromium closes the database, and no later write can succeed. Only connects again: the caller saves,
// and saving itself refuses to write over the changes of another Mogup. The lighting maps have a database of their own,
// closed together with this one: without them a new map cannot be added until Mogup is opened again.
async function reconnectStudio(maps = true) {
  if (!failure || !studioLoaded) return
  if (writing) await studioWrite
  try {
    const connection = await new Promise((resolve,reject)=>{
      const req = indexedDB.open('mockk-studio', 1)
      req.onupgradeneeded = () => req.transaction.abort() // the files are gone: the recovery window makes new ones
      req.onsuccess = () => resolve(req.result)
      req.onerror = () => reject(req.error)
    })
    db?.close()
    connectStudio(connection)
    if (maps) await reconnectMaps()
  } catch (error) { saveError = error?.name }
}
// Connects again and saves this window. Returns what went wrong, or nothing.
async function restoreSaving() {
  if (projects.some(p=>p.frames.some(f=>f.rendering)) || temporary?.owner.frames.some(f=>f.rendering)) return tr('flow.waitForGenerationToFinish')
  if (!studioLoaded && brief?.editing && caseChanged()) return tr('flow.applyTheBrandKitChanges')
  clearTimeout(saveTimer)
  if (writing) await studioWrite
  db?.close()
  db = null
  const stillFailing = tr('recovery.stillNotSaving')
  try {
    // Unreadable records: only a fresh start can read them again, nothing is written over them.
    if (saveError === 'restore') { location.reload(); return stillFailing }
    const snapshot = await readStudioSnapshot()
    // Chromium can still hold the files that were set aside: work written there would be lost.
    if (asidePath && (await window.mogupStorage.check()).state !== 'ok') {
      snapshot.connection.close()
      return tr('recovery.oldFilesInUse')
    }
    const saved = snapshot.values.find(v=>v.projects)
    if (saved && !studioLoaded) {
      if (dirty || temporaryToSave()) await addToSaved(snapshot)
      dirty = false
      temporary = null
      location.reload()
      return new Promise(()=>{}) // the page is on its way out
    }
    if (!saved) {
      revision = savedImages = savedPapers = 0
      recordMark = undefined
    }
    connectStudio(snapshot.connection)
    studioLoaded = true
    await reopenMaps()
    if (temporaryToSave()) {
      if (await keepTemporaryFrame('draft')) return stillFailing
      redraw()
    }
    dirty = true
    if (await flushStudio() && await savedForReal()) return
    failure ||= tr('flow.notSaved')
    return stillFailing
  } catch (error) {
    saveError = error?.name
    failure ||= tr('flow.notSaved')
    return stillFailing
  }
}
async function startNewStorage() {
  const unreadable = projectsUnreadable(), open = db || mapDB || unreadable
  clearTimeout(saveTimer)
  if (writing) await studioWrite
  db?.close()
  mapDB?.close()
  db = mapDB = null
  // Chromium keeps the files of a closed database open for about two seconds.
  if (open) await new Promise(resolve=>setTimeout(resolve,3000))
  const moved = await window.mogupStorage[unreadable ? 'setAsideUnreadable' : 'setAside']().catch(()=>null)
  if (!moved?.ok) return moved?.error === 'NOT_DAMAGED' ? tr('recovery.notDamaged') : tr('recovery.folderIsBusy')
  asidePath = moved.path
  saveError = ''
  return restoreSaving()
}
function showConsent() {
  saveStep('consent', tr('recovery.setAsideQuestion'),
    [tr('recovery.nothingIsDeleted'), studioLoaded ? tr('recovery.whatIsCopied') : tr('recovery.whatMoves'), tr('recovery.whatStays')],
    [saveButton('setAside', tr('recovery.setAside'), 'primary'), saveButton('back', tr('recovery.back'))])
}
function showSetAside(problem) {
  saveStep('done', problem ? tr('recovery.notSaved') : tr('recovery.savingWorks'),
    [...(problem ? [] : [tr('recovery.savedAndChecked')]), ...(mapStatus ? [esc(mapStatus)] : []), tr('recovery.oldDatabaseIsHere'), '<code>'+esc(asidePath)+'</code>'],
    [problem ? saveButton('retry', tr('editing.tryAgain'), 'primary') : saveButton('close', tr('flow.continue'), 'primary'),
      saveButton('reveal', tr('recovery.showInFolder')),
      ...(problem ? [saveButton('continue', tr('recovery.continueWithoutSaving'))] : [])], problem)
}
saveDialog.addEventListener('cancel', e => e.preventDefault())
// Editor shortcuts must not reach the frame behind this window.
saveDialog.addEventListener('keydown', e => {
  e.stopPropagation()
  if (e.key === 'Escape') e.preventDefault()
})
saveDialog.addEventListener('click', async e => {
  const button = e.target.closest('[data-save]'), action = button?.dataset.save
  if (!action || saveBusy) return
  if (action === 'consent') return showConsent()
  if (action === 'back') return showWarning()
  if (action === 'close') {
    if (saveDialog.dataset.step === 'started') window.mogupStorage.told().catch(()=>{})
    asidePath = ''
    saveDialog.close()
    return saveWarning()
  }
  if (action === 'reveal') return window.mogupStorage.reveal()
  if (action === 'continue') {
    unsavedAccepted = true
    showNotice()
    return saveDialog.close()
  }
  saveBusy = true
  for (const b of saveDialog.querySelectorAll('button')) b.disabled = true
  saveDialog.querySelector('[role=alert]').textContent = tr('recovery.checking')
  try {
    const problem = action === 'setAside' ? await startNewStorage() : await restoreSaving()
    if (asidePath) showSetAside(problem)
    else if (problem) await showWarning(problem)
    else {
      saveDialog.close()
      toast([tr('recovery.savingWorks'),mapStatus].filter(Boolean).join(' · '))
    }
  } finally {
    saveBusy = false
    showSave()
  }
})
saveNotice.addEventListener('focusin', e => { if (!saveNotice.contains(e.relatedTarget)) beforeNotice = e.relatedTarget })
saveNotice.addEventListener('keydown', e => {
  if (e.key !== 'Escape') return
  e.stopPropagation()
  dismissNotice()
})
saveNotice.addEventListener('click', e => {
  const action = e.target.closest('[data-save]')?.dataset.save
  if (action === 'dismiss') dismissNotice()
  else if (action) showWarning()
})
// The desktop app looks at the database before it opens this page and sets a broken one aside.
window.mogupStorage?.check().then(({path}) => {
  if (!path) return
  asidePath = path
  saveStep('started', tr('recovery.startedNew'), [tr('recovery.wasDamaged'), tr('recovery.whatMoves'), tr('recovery.oldDatabaseIsHere'), '<code>'+esc(path)+'</code>'],
    [saveButton('close', tr('flow.continue'), 'primary'), saveButton('reveal', tr('recovery.showInFolder'))])
}).catch(()=>{})
