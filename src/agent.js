// Local commands and provider suggestions share the same small set of reversible edits.
const chat = $('#chat')
const local = { provider: 'local', model: 'No AI' },
  // Dot can be connected only in a build with the private channel: main.mjs gives this API to no other build.
  dotConnections = window.mogupDot ? [{provider:'dot',model:'Dot',name:'Dot',textOnly:true}] : [],
  chatSessions = new WeakMap()
let services = {},
  connections = [local,...dotConnections],
  modelIndex = rememberedLocalModel(),
  effort = 'high',
  chatOwner,
  composer,
  expanded = false,
  placingChatPoint = false
function rememberedLocalModel(){
  // Restore only the user's explicit persisted choice, before any model catalog
  // arrives. Dot is not selected by default, and a draft does not reset it.
  try{const saved=JSON.parse(localStorage.getItem('mogup-model'));if(saved?.provider==='dot')return dotConnections.length}catch{}
  return 0
}
const usingCodex = () => connections[modelIndex].provider === 'codex'
// Editing, visual review and image generation are separate capabilities.
const modelCanGenerate = () => connections[modelIndex].imageGeneration === true
// Why the selected model cannot generate, or ''. Local commands and Dot have their own flows.
const noImagesReason = (c = connections[modelIndex]) => ['local','dot'].includes(c.provider) || c.imageGeneration ? '' : tr('agent.editsTheSceneBut',{name:c.name || c.provider})
const brandHint = () => tr('agent.finishEditingTheBrandKit')

if (location.hostname === '127.0.0.1') {
  readServices()
    .then(loadModels)
    .catch(() => toast(tr('agent.couldNotConnectLocalMode')))
}
// The server forgets Claude Code when Mogup quits. The page keeps that the person connected it, until Disconnect.
const claudeKept = 'mogup-claude'
function keepClaude(on) {
  try { on ? localStorage.setItem(claudeKept, 'on') : localStorage.removeItem(claudeKept) } catch {}
}
function claudeIsKept() {
  try { return !!localStorage.getItem(claudeKept) } catch { return false }
}
async function readServices() {
  const r = await fetch('/agent')
  if (!r.ok) throw Error()
  const config = await r.json(), {provider} = accounts.claude
  if (!claudeIsKept() || config.accounts?.[provider]!=='off') return config
  return askConnections('/connections', {profile:provider, resume:true}).catch(()=>config)
}
// Codex and Claude Code can take a minute to say whether they are signed in. Ask again until they do: the models appear by themselves.
let checkTimer
async function awaitChecks() {
  try {
    const config = await readServices(), shown = Object.keys(accounts).map(accountState).join()
    if (pending) return
    // Nothing new: leave the fields the person may be typing in alone.
    if (JSON.stringify(config)===JSON.stringify(services)) return
    loadModels(config)
    if (shown!==Object.keys(accounts).map(accountState).join()) repaintConnections?.update()
  } catch {}
  finally { if (services.checking) { clearTimeout(checkTimer); checkTimer = setTimeout(awaitChecks, 3000) } }
}
function loadModels(config, login = false) {
  const prev = connections[modelIndex], late = services.checking
  services = config
  if (config.selected===accounts.claude.provider) keepClaude(true)
  clearTimeout(checkTimer)
  if (config.checking) checkTimer = setTimeout(awaitChecks, 3000)
  if (typeof startUpdateIndicator==='function') startUpdateIndicator()
  connections = [local,...dotConnections]
  for (const source of config.providers)
    for (const model of source.models) connections.push({ provider: source.id, model, name: source.name, levels: source.levels?.[model], textOnly: source.textOnly, imageGeneration: source.imageGeneration ?? source.id==='codex', imageModel: source.imageModel, transparentImages: source.transparentImages, paid: source.paid })
  // Claude Code stays chosen while it is not connected: a message then opens its next step instead of going to another model.
  const {provider} = accounts.claude, idle = prev.provider===provider ? prev : prev.provider==='local' && savedModel()
  if (idle?.provider===provider && config.accounts?.[provider] && !config.selected && !config.removed && !login && !connections.some(c=>c.provider===provider))
    connections.push({ provider, model: idle.model, name: accounts.claude.name, textOnly: true, signIn: true })
  const selected = config.selected || (login ? 'codex' : prev.provider)
  modelIndex = Math.max(0, connections.findIndex(c => c.provider === selected && (login || config.selected || c.model === prev.model)))
  // The chosen model may come after the first words are typed.
  if (!login && !config.selected && !config.removed && ((late && prev.provider==='local') || (!chatOwner?.draft && !chatOwner?.media?.length && !chatOwner?.preparing))) {
    const saved = savedModel()
    const i = connections.findIndex(c => c.provider === saved?.provider && (c.model === saved?.model || c.provider==='dot'))
    if (i >= 0) {
      modelIndex = i
      effort = saved.effort
    } else if (config.codex === 'ready') modelIndex = defaultSceneModel()
  }
  if (login) modelIndex = defaultSceneModel()
  if (chatOwner) {
    showModel()
    if (expanded) conversation(true)
    if (page === 'editor' && ['bg', 'shoot'].includes(panel)) inspector()
  }
}
const efforts = { low: 'Low', medium: 'Medium', high: 'High', xhigh: 'Very high', max: 'Maximum', ultra: 'Ultra', persistent: 'Persistent' }
function defaultSceneModel() {
  const astra = connections.findIndex(c=>c.provider==='codex' && c.model==='gpt-6.3-astra')
  return astra > 0 ? astra : Math.max(0, connections.findIndex(c=>c.provider==='codex'))
}
function modelLabel(model) {
  if (model === 'No AI') return tr('agent.noAi')
  if (['opus', 'sonnet', 'haiku'].includes(model)) return model[0].toUpperCase()+model.slice(1)
  const match = /^gpt-([0-9.]+)-([a-z]+)$/.exec(model)
  return match ? match[2][0].toUpperCase()+match[2].slice(1)+' '+match[1] : model
}
function connectionLabel(connection) {
  const label = modelLabel(connection.model)
  const matches = connections.filter(c => modelLabel(c.model) === label)
  if (matches.length < 2) return label
  const name = c => c.provider === 'codex' ? 'ChatGPT' : c.name || c.provider
  const source = name(connection)
  return label + ' (' + (matches.filter(c => name(c) === source).length > 1 ? connection.provider : source) + ')'
}
function savedModel() {
  try { return JSON.parse(localStorage.getItem('mogup-model')) } catch {}
}
function rememberModel() {
  const { provider, model } = connections[modelIndex]
  try { localStorage.setItem('mogup-model', JSON.stringify({provider,model,effort})) } catch {}
}
function chooseModel(index) {
  window.mogupVoice?.cancel()
  if (chatOwner && thread().queue?.length) thread().paused = true
  modelIndex = index
  conversation(false)
  showModel()
  if(connections[modelIndex]?.provider==='dot') void window.mogupDotSelected?.()
  rememberModel()
  if (page === 'editor' && ['bg', 'shoot'].includes(panel)) inspector()
}
function showModel() {
  if (!$('#modelName')) return
  const dock = $('.shootOpen')
  if (dock) { dock.classList.toggle('noImages', !!noImagesReason()); dock.title = noImagesReason() || tr('shoot.generations') }
  const { name, model, levels } = connections[modelIndex]
  const available = Object.keys(efforts).filter(key => !levels || levels.includes(key)),
    defaultEffort = available.includes('high') ? 'high' : available[0]
  if (usingCodex() && !available.includes(effort)) effort = defaultEffort
  $('#modelName').textContent = modelLabel(model)
  $('#effort').textContent = ''
  $('#models').title = name ? connectionLabel(connections[modelIndex]) : tr('agent.localCommandsChooseModel')
  $('#modelOptions').innerHTML = connections.map((connection, i) =>
    '<button data-model="' + i + '" aria-pressed="' + (i === modelIndex) + '">' +
    esc(connectionLabel(connection)) + (connection.paid ? ' · ' + tr('agent.paidImages') : '') + '</button>').join('')
  const options = $('#effortOptions')
  options.hidden = !usingCodex()
  $('#modelChoices').hidden = usingCodex() && $('#currentChatModel').getAttribute('aria-expanded') !== 'true'
  if (usingCodex()) {
    const range = $('#effortRange'),
      dots = $('#effortDots')
    $('#currentChatModel span').textContent = connectionLabel(connections[modelIndex])
    range.max = available.length - 1
    range.disabled = available.length < 2
    dots.innerHTML = available.map(() => '<i></i>').join('')
    function showEffort() {
      const index = available.indexOf(effort)
      range.value = index
      range.setAttribute('aria-valuetext', builtInName(efforts[effort]))
      $('#effortValue').textContent = builtInName(efforts[effort])
      $('#effortTrack').style.setProperty('--progress', index / (available.length - 1 || 1))
      Array.from(dots.children).forEach((dot, i) => dot.classList.toggle('filled', i <= index))
    }
    range.oninput = () => {
      effort = available[Number(range.value)]
      showEffort()
      rememberModel()
    }
    $('#resetEffort').onclick = () => {
      effort = defaultEffort
      showEffort()
      rememberModel()
    }
    showEffort()
  }
  $('#connect').hidden = services.codex !== 'signedOut' && (connections.some(c=>!['local','dot'].includes(c.provider)) || location.protocol !== 'file:')
  $('#connect').textContent = services.codex === 'signedOut' ? tr('agent.signInWithChatgpt') : tr('agent.connectAnAgent')
  sendState()
}
function modelMenu(open) {
  $('#modelMenu').hidden = !open
  $('#models').setAttribute('aria-expanded', open)
  $('#currentChatModel').setAttribute('aria-expanded', 'false')
  $('#modelChoices').hidden = usingCodex()
  if (open) $(usingCodex() ? '#currentChatModel' : '#modelOptions [aria-pressed=true]').focus()
}
function isModelRequest(text) {
  if (russianRequests.includes(text)) return russianRequests.wantsModel(text)
  // "Put these mockups on a board": the board view of the case. "Make a box for the board" is still a new thing.
  if (!/\b(?:make|create|build|construct|model|design|i need|i want|generate) (?:me )?an? (?:(?!(?:on|in|for|from|with|to|board|grid)\b)[a-z-]+ ){0,5}(?:glass|cup|tumbler|bottle|jar|folder|box|mug|card|envelope|sticker|brochure|booklet|book|notebook|badge|chest|cabinet|nightstand|crate)(?!s| (?:board|grid)\b)/i.test(text) &&
      /\b(?:grid|board) (?:of|from|with|out of)\b|\b(?:on|to|from|off|in|into|the) (?:the |an? )?(?:grid|board)\b/i.test(text)) return false
  if (/\b(?:technical drawing|blueprint|die-?line|flat pattern)s?\b|\bprojections? of\b/i.test(text)) return true
  // "Make a red box 200 × 150 mm with my logo": a new thing with its size, whatever its color.
  if (/^(?:please )?(?:make|create|build|i (?:need|want)) (?:me )?an? (?:(?!(?:on|in|for|with) )[a-z-]+ ){0,4}(?:bottle|jar|folder|box|envelope|sticker|brochure|booklet|book|notebook|badge|chest|cabinet|nightstand|crate)\b.*\d\s*(?:mm|cm)?\s*[x×*]\s*\d/i.test(text)) return true
  if (/background|backdrop|gloss|colou?r|\bview\b|(?<![ti])angle|shadow|light(?!ly)|dark|\btext\b|lettering|logo|artwork/i.test(text) &&
      !/mock-?up|\bmodel\b|new (?:object|item|frame)/i.test(text)) return false
  return /mock-?up|\b(?:make|create|build|construct|assemble|model)\b|\badd (?:an? )?(?:new )?(?:object|item|frame)\b/i.test(text) ||
    /^(?:i (?:need|want|would like)|need|want|generate) .*\b(?:glass|cup|tumbler|bottle|jar|folder|box|mug|business card|envelope|sticker|brochure|booklet|book|notebook|badge)/i.test(text) ||
    // "An envelope 162 × 114 mm": a thing with its size and no verb.
    /^(?!(?:change|set|put|move|turn|rotate|resize|scale|open|close|crop|fit|export|place|tilt|replace|remove)\b)(?:[a-z-]+ ){0,3}(?:bottle|jar|folder|box|envelope|sticker|brochure|booklet|book|notebook|badge|chest|cabinet|nightstand|crate)\b.*\d\s*(?:mm|cm)?\s*[x×*]\s*\d/i.test(text)
}
// The server turns web search on only for these providers, and only for model requests.
const searchesWeb = provider => provider === 'codex'
// What the new model is based on. The dimensions come from the numbers the model is built with, not from the reply.
function designNote(design, from) {
  const size = designDimensions(design).map(n => +n.toFixed(1)).join(' × ')
  return [
    design.ref,
    from === 'page' ? tr('agent.sourcePage', {source:design.source}) : from === 'file' ? tr('agent.dimensionsFromYourFile') : tr('agent.dimensionsFromYou'),
    design.profile ? tr('agent.diameterAndHeight', {size}) : tr('agent.sizeInMm', {size}),
    tr('agent.takenFromTheSource', {measured:design.measured}),
    tr('agent.estimatedPart', {estimated:design.estimated}),
  ].join('\n')
}
async function connectAgent() {
  const b = $('#connect')
  b.disabled = true
  b.textContent = tr('agent.signingIn')
  try {
    const r = await fetch('/login', { method: 'POST', headers: { 'Content-Type': 'application/json' } })
    const config = await r.json()
    if (!r.ok) return toast(config.error)
    loadModels(config, true)
    focusCreate()
  } catch {
    toast(tr('agent.couldNotSignInTry'))
  } finally {
    b.disabled = false
    b.textContent = tr('agent.signIn')
  }
}
function setupAgent() {
  if (services.codex === 'signedOut') return connectAgent()
  if (location.protocol !== 'file:' && (!services.codex || ['unavailable','outdated'].includes(services.codex))) return addProvider()
  modal(
    tr('agent.connectAgent'),
    location.protocol === 'file:'
      ? '<p>'+tr('agent.toConnectChatgptOpenMogup')+'</p><a class="primary" href="http://127.0.0.1:49172/" target="_blank" rel="noopener noreferrer">'+tr('agent.openRunningStudio')+'</a>'
      : '<p>' +
          (services.codex === 'other'
            ? tr('agent.codexUsesAnotherSignIn')
            : tr('agent.theAgentIsUnavailableTo')) +
          '</p>' +
          btn('close', tr('agent.continueLocally'), 'primary'),
    $('#models').getBoundingClientRect(),
  )
}
function serviceRow(name, note, control) {
  return '<div class="preference"><span><strong>'+name+'</strong><small>'+note+'</small></span>'+control+'</div>'
}
// Settings → Connections: four services in a row. What the pressed one needs opens under it, as one block with it.
// ChatGPT comes first and is open by default. ChatGPT and Claude Code are subscriptions, Gemini takes a key, more keys are in Other.
// ChatGPT signs in in the browser. Claude Code signs in only by itself: Mogup opens the program and waits.
// The only place with the logo files. They work as masks, so the color comes from the text in both themes.
const serviceLogos = { path:'assets/logos/', gpt:'gpt.png', claude:'claude.png', gemini:'gemini.png', other:'other.png' }
const accounts = {
  gpt: { provider:'codex', name:'ChatGPT', program:'Codex', guide:'https://developers.openai.com/codex/cli/' },
  claude: { provider:'claude', name:'Claude Code', program:'Claude Code', guide:'https://code.claude.com/docs/en/setup',
    update:'https://code.claude.com/docs/en/setup#update-claude-code', moreSignIn:'https://code.claude.com/docs/en/authentication' },
}
const keyServices = {
  gemini: { name:'Google Gemini', url:'https://generativelanguage.googleapis.com/v1beta/openai', models:'gemini-helium', page:'https://aistudio.google.com/apikey' },
  openai: { name:'OpenAI', url:'https://api.openai.com/v1', models:'gpt-6.3-astra, gpt-5-mini', page:'https://platform.openai.com/api-keys' },
  anthropic: { name:'Anthropic', url:'https://api.anthropic.com/v1', models:'claude-opus-5-6, claude-sonnet-5-6', page:'https://platform.claude.com/settings/keys' },
}
let openService = 'gpt', keyService = 'openai', pending = null, installFailed = null, repaintConnections = null
const serviceOf = p => Object.keys(accounts).find(id=>accounts[id].provider===p.id) || (p.name==='Google API' ? 'gemini' : 'other')
// A key connection without pictures is named by its address.
const providerName = p => serviceOf(p)==='gemini' ? keyServices.gemini.name : Object.values(keyServices).find(s=>URL.parse(s.url).host===p.name)?.name || p.name
// What can be let go: the subscriptions and everything attached in this window. Keys from the environment stay.
const attachedServices = id => (services.providers || []).filter(p=>(p.session || accounts[id]) && serviceOf(p)===id)
// missing: no program · outdated: Mogup runs nothing of it but --version · installing · installError · signedOut · signingIn: the browser or Claude Code is open
// checking: no answer yet · off: signed in, not used by Mogup · other: Codex signed in with a key · error · connected
function accountState(id) {
  if (attachedServices(id).length) return 'connected'
  if (pending?.id===id) return pending.kind==='install' ? 'installing' : 'signingIn'
  const state = services.accounts?.[id] || (id==='gpt'
    ? {unavailable:'missing', outdated:'outdated', signedOut:'signedOut', ready:'off', other:'other'}[services.codex || 'unavailable'] || 'error'
    : (services.profiles || []).some(p=>p.id===accounts[id].provider) ? 'off' : 'missing')
  return state==='missing' && installFailed?.id===id ? 'installError' : state
}
const disconnectButton = id => '<button class="outline" data-disconnect="'+esc(id)+'">'+tr('agent.disconnect')+'</button>'
// Install → Sign in → Ready: the panel shows one next step with one main button. GPT and Claude Code differ only in words.
// Steps that are already done are found by themselves and stand checked.
function accountField(id) {
  const {name, program, guide, update = guide, moreSignIn, provider} = accounts[id], state = accountState(id), claude = id==='claude'
  const gives = claude ? tr('agent.chatWithoutImages') : tr('agent.chatImagesAndBrandKits')
  const link = (url,text) => '<a href="'+url+'" target="_blank" rel="noopener noreferrer">'+text+'</a>'
  const hint = lines => '<p class="serviceHint">'+lines.filter(Boolean).join('<br>')+'</p>'
  if (state==='connected') {
    const lines = [claude && tr('agent.mogupRunsClaudeCode'), !connections.some(c=>c.imageGeneration) && tr('agent.forImagesConnect')].filter(Boolean)
    // After a start only the program says so, and it accepts a sign-in that the account no longer does.
    const sure = !services.unproven?.includes(provider)
    return serviceRow(name, '<b>'+(sure ? tr('agent.connected') : tr('agent.signedIn'))+'</b> · '+(sure ? gives : tr('agent.checkedWithTheFirstMessage')),disconnectButton(provider)) + (lines.length ? hint(lines) : '')
  }
  const step = {missing:0, outdated:0, installing:0, installError:0, off:2, checking:-1}[state] ?? 1
  const steps = '<ol class="setupSteps">'+[tr('agent.install'),tr('agent.signIn'),tr('agent.ready')].map((text,i)=>
    '<li class="'+(i<step ? 'done' : '')+'"'+(i===step ? ' aria-current="step"' : '')+'><i>'+(i<step ? icon('Check',16) : i+1)+'</i>'+text+'</li>').join('')+'</ol>'
  const button = (action,text,cls='primary') => '<button class="'+cls+'" '+action+'>'+text+'</button>'
  const cancel = button('data-cancel-wait',tr('hdri.cancel'),'outline')
  const busy = text => '<span role="status" data-busy>'+text+'</span>'
  // The server installs only what it lists. Otherwise the button leads to the guide, and the status refreshes on return.
  const canInstall = services.installers?.includes(id)
  const guideName = claude ? tr('agent.anthropicGuide') : tr('agent.openAiGuide')
  const about = claude ? tr('agent.needsAPaidPlan') : tr('agent.codexConnectsChatgpt')
  const mine = claude && tr('agent.mogupRunsClaudeCode')
  const again = button('data-again title="'+tr('agent.checkStatus')+'" aria-label="'+tr('agent.checkStatus')+'"',icon('RotateCw',16),'ico')
  let row, lines = [mine]
  if (state==='missing') {
    row = serviceRow(program, about, canInstall ? button('data-install',tr('agent.install')) : again+'<a class="primary" href="'+guide+'" target="_blank" rel="noopener noreferrer">'+tr('agent.install')+'</a>')
    if (canInstall) lines = [mine, tr('agent.orInstallItYourself',{link:link(guide,guideName)})]
  } else if (state==='outdated') {
    row = serviceRow(tr('agent.updateName',{program}), claude ? tr('agent.runClaudeUpdate') : tr('agent.mogupNeedsANewerVersion'),
      again+'<a class="outline" href="'+update+'" target="_blank" rel="noopener noreferrer">'+tr('agent.openTheGuide')+'</a>')
  } else if (state==='installing') {
    row = serviceRow(program, busy(tr('agent.installing')), cancel)
    lines = [tr('agent.youCanCloseThisWindow')]
  } else if (state==='installError') {
    row = serviceRow(program, tr('agent.notInstalled'), '<a class="outline" href="'+guide+'" target="_blank" rel="noopener noreferrer">'+tr('agent.openTheGuide')+'</a>'+button('data-install',tr('editing.tryAgain')))
    lines = []
  } else if (state==='signingIn') {
    row = serviceRow(name, busy(pending?.late ? tr('agent.stillWaiting') : claude ? tr('agent.signInInClaudeCode') : tr('agent.finishInTheBrowser')),
      cancel+(pending?.late ? button('data-sign-in',tr('agent.openAgain')) : ''))
  } else if (state==='signedOut') {
    row = serviceRow(name, claude ? tr('agent.signInInItsWindow') : tr('agent.opensThePageOfOpenAi'), button('data-sign-in',claude ? tr('agent.openClaudeCode') : tr('agent.signIn')))
    if (moreSignIn) lines = [mine, link(moreSignIn,tr('agent.otherWaysToSignIn'))]
  } else if (state==='checking') row = serviceRow(name, busy(tr('settings.checking')), '')
  else if (state==='off') row = serviceRow(name, gives, button('data-cli="'+provider+'"',tr('agent.connect')))
  else row = serviceRow(name, state==='other' ? tr('agent.toUseASubscriptionRun') : tr('agent.couldNotCheckTheSign'), button('data-again',tr('editing.tryAgain')))
  return steps + row + (lines.some(Boolean) ? hint(lines) : '')
}
function serviceField(id) {
  if (accounts[id]) return accountField(id)
  const attached = attachedServices(id)
  const free = (services.profiles || []).filter(c=>serviceOf(c)===id && !attached.some(p=>p.id===c.id))
  const rows = attached.map(p=>serviceRow(esc(providerName(p)), '<b>'+tr('agent.connected')+'</b> · '+(p.imageGeneration ? tr('agent.chatAndImages') : tr('agent.chatWithoutImages'))+(p.paid ? ' · '+tr('agent.paidByKey') : ''), disconnectButton(p.id))).join('')
  if (id==='gemini') return rows || serviceRow(keyServices.gemini.name, tr('agent.chatAndNanoBanana'), '') + keyForm(keyInput(keyServices.gemini))
  return rows + free.map(c=>serviceRow(esc(c.name), tr('agent.usesTheSignInOf'), '<button class="primary" data-cli="'+esc(c.id)+'">'+tr('agent.connect')+'</button>')).join('') +
    keyForm('<strong>'+tr('agent.apiKey')+'</strong><div class="seg keyServices">'+[['openai',keyServices.openai.name],['anthropic',keyServices.anthropic.name],['another',tr('agent.another')]].map(([key,name])=>
      '<button type="button" data-key="'+key+'" aria-pressed="'+(key===keyService)+'" class="'+(key===keyService?'on':'')+'">'+name+'</button>').join('')+'</div>'+
    (keyServices[keyService] ? keyInput(keyServices[keyService])
      : '<label>'+tr('agent.apiAddress')+'<input type="url" required name="url" placeholder="https://"></label>'+
        '<label>'+tr('agent.modelsSeparatedByCommas')+'<input required name="models" placeholder="model-id, model-id-2"></label>'+
        '<div class="keyRow"><label>'+tr('agent.keyIfNeeded')+'<input type="password" name="token" autocomplete="new-password"></label>'+connectKey()+'</div>'))
}
const connectKey = () => '<button class="primary" type="submit">'+tr('agent.connect')+'</button>'
const keyInput = known => '<div class="keyRow"><label><span>'+tr('agent.key')+'<a href="'+known.page+'" target="_blank" rel="noopener noreferrer">'+tr('agent.getAKey')+'</a></span><input type="password" required name="token" autocomplete="new-password"></label>'+connectKey()+'</div>'
// The server says where it keeps a key: in the password storage of the system, or in memory until Mogup quits.
const keyForm = fields => '<form id="apiForm" autocomplete="off">'+fields+'<small>'+(services.keyStorage==='system' ? tr('agent.theKeyIsInThePasswordStorage') : tr('agent.theKeyStaysInMemory'))+'</small></form>'
async function askConnections(path, data, signal) {
  const r = await fetch(path, {method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(data), signal})
  const config = await r.json()
  if (!r.ok) throw Error(config.error)
  return config
}
// Without the mark first, a check at the same moment could connect Claude Code again. A refusal puts it back.
async function removeConnection(id) {
  const kept = id===accounts.claude.provider && claudeIsKept()
  if (kept) keepClaude(false)
  try { return await askConnections('/connections', {remove:id}) }
  catch (e) { if (kept) keepClaude(true); throw e }
}
const waitPath = {install:'/install', signIn:'/login'}
// Both waits happen outside Mogup and may outlive this window. A step that worked shows the next one by itself.
async function waitFor(kind, id) {
  if (pending) cancelWait()
  const mine = pending = {id, kind, stop:new AbortController()}
  installFailed = null
  repaintConnections?.()
  if (kind==='signIn') setTimeout(()=>{ if (pending===mine) { mine.late = true; if (openService===id) repaintConnections?.() } }, 60000)
  let failed = '', worked = false
  try {
    const config = await askConnections(waitPath[kind], {service:id}, mine.stop.signal)
    if (pending!==mine) return
    loadModels(config, kind==='signIn' && id==='gpt')
    worked = true
  } catch (e) {
    if (mine.stop.signal.aborted) return
    failed = !(e instanceof TypeError) ? e.message : kind==='install' ? tr('agent.couldNotInstall') : tr('agent.couldNotSignInTry')
  }
  pending = null
  if (failed && kind==='install') installFailed = {id, text:failed}
  if (worked && accountState(id)==='connected') {
    // Ready: the model is chosen in the chat and the cursor stands in its field.
    rememberModel()
    const shown = repaintConnections?.shown()
    toast(tr('agent.nameIsConnected',{name:accounts[id].name}))
    if (shown && returnToLanguage()) return
    if (shown) dlg.close()
    return $('#question')?.focus()
  }
  if (repaintConnections?.shown() && openService===id) repaintConnections(failed)
  else toast(failed || tr('agent.nameIsInstalled',{program:accounts[id].program}))
}
function cancelWait() {
  const {id, kind, stop} = pending || {id:openService, kind:accountState(openService)==='installing' ? 'install' : 'signIn'}
  pending = null
  stop?.abort()
  fetch(waitPath[kind]+'/cancel', {method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({service:id})})
    .then(r=>r.json()).then(config=>{ if (!pending && config.providers) { loadModels(config); repaintConnections?.() } }).catch(()=>{})
  repaintConnections?.()
}
function addProvider(nav='') {
  if (location.protocol === 'file:') return setupAgent()
  const tile = (id,name) => '<button type="button" data-service="'+id+'" aria-expanded="false" aria-controls="serviceField"><span class="logo"><b style="--logo:url('+serviceLogos.path+serviceLogos[id]+')"></b></span>'+name+'</button>'
  modal(nav?tr('settings.settings'):tr('settings.connections'), nav+(nav?connectForLanguage():'')+'<div id="providerSetup" data-unfold="settings" data-motion="tab:connections"><div class="services">'+
    tile('gpt','GPT')+tile('claude','Claude')+tile('gemini','Gemini')+tile('other',tr('agent.other'))+
    '</div><section id="serviceField" hidden><div></div><small role="alert"></small>'+
    (dotConnections.length ? '<div data-part="dot">'+serviceRow('Dot', tr('agent.dotIsYourAgent'), '<button class="outline" data-dot>'+tr('agent.setUp')+'</button>')+'</div>' : '')+'</section></div>', null)
  const box = $('#providerSetup'), field = box.querySelector('#serviceField')
  const problem = text => field.querySelector('[role=alert]').textContent = text
  let watching
  function show(id) {
    const from = field.hidden ? 0 : field.offsetHeight, before = motionBefore(field)
    openService = id
    for (const b of box.querySelectorAll('[data-service]')) {
      const on = attachedServices(b.dataset.service).length>0
      b.setAttribute('aria-expanded', b.dataset.service===id)
      b.title = on ? tr('agent.connected') : ''
      b.querySelector('i')?.remove()
      if (on) b.querySelector('.logo').insertAdjacentHTML('beforeend','<i>'+icon('Check',16)+'</i>')
    }
    field.hidden = !id
    problem(accounts[id] && accountState(id)==='installError' ? installFailed?.text || services.installError?.[id] || tr('agent.couldNotInstall') : '')
    field.firstElementChild.dataset.motion = 'service:'+id
    field.firstElementChild.innerHTML = id && serviceField(id)
    field.querySelector('[data-part=dot]')?.toggleAttribute('hidden', id!=='gpt')
    motionAfter(field, before)
    // A wait that began before this window opened: ask the server until it ends.
    clearTimeout(watching)
    if (accounts[id] && !pending && ['installing','signingIn'].includes(accountState(id))) watching = setTimeout(refreshStatus, 3000)
    unfoldFrom(field, from)
  }
  repaintConnections = (text='') => {
    if (!box.isConnected || !dlg.open) return
    show(openService)
    if (text) problem(text)
    box.querySelector('[aria-expanded=true]')?.focus()
  }
  repaintConnections.shown = () => box.isConnected && dlg.open
  repaintConnections.update = () => { if (repaintConnections.shown() && accounts[openService]) show(openService) }
  async function refreshStatus() {
    const button = box.querySelector('[data-again]')
    if (!box.isConnected || !accounts[openService] || pending || button?.disabled) return
    if (button) button.disabled = true
    try {
      const config = await readServices()
      if (!box.isConnected) return
      loadModels(config)
      if (accounts[openService]) show(openService)
    } catch {
      if (box.isConnected) problem(tr('agent.couldNotCheckTheSign'))
    } finally { if (button) button.disabled = false }
  }
  const onFocus = () => { if (box.isConnected && dlg.open) refreshStatus() }
  window.addEventListener('focus', onFocus)
  dlg.addEventListener('close', () => window.removeEventListener('focus', onFocus), {once:true})
  // The button that was pressed says what is going on; a refusal stays in the field with everything typed.
  async function update(data, button) {
    const buttons = box.querySelectorAll('button'), label = button.textContent
    buttons.forEach(b => b.disabled = true)
    problem('')
    button.dataset.busy = ''
    button.textContent = data.remove ? tr('agent.disconnecting') : tr('agent.connecting')
    try {
      const config = await (data.remove ? removeConnection(data.remove) : askConnections('/connections', data))
      loadModels({...config, removed: !!data.remove})
      rememberModel()
      if (box.isConnected && nav && !data.remove && returnToLanguage()) {}
      else if (box.isConnected && !nav && !data.remove) dlg.close()
      else repaintConnections()
      toast(data.remove ? tr('agent.connectionRemoved') : tr('agent.added')+' · '+connectionLabel(connections[modelIndex]))
    } catch (e) { if (box.isConnected) problem(e instanceof TypeError ? tr('agent.couldNotReachTheService') : e.message) }
    finally {
      buttons.forEach(b => b.disabled = false)
      delete button.dataset.busy
      button.textContent = label
    }
  }
  box.onclick=e=>{
    const b=e.target.closest('button')
    if (!b) return
    if (b.dataset.service) show(b.dataset.service===openService ? '' : b.dataset.service)
    if (b.dataset.key) { keyService = b.dataset.key; show(openService); box.querySelector('[data-key='+keyService+']').focus() }
    if (b.hasAttribute('data-install')) waitFor('install', openService)
    if (b.hasAttribute('data-sign-in')) waitFor('signIn', openService)
    if (b.hasAttribute('data-cancel-wait')) cancelWait()
    if (b.hasAttribute('data-again')) refreshStatus()
    if (b.hasAttribute('data-dot')) window.mogupDotSettings?.(nav)
    if (b.dataset.cli) update({profile:b.dataset.cli}, b)
    if (b.dataset.disconnect) update({remove:b.dataset.disconnect}, b)
  }
  box.onsubmit=e=>{
    e.preventDefault()
    const {url, models} = keyServices[openService==='gemini' ? 'gemini' : keyService] || {}
    update({...(url && {url, models}), ...Object.fromEntries(new FormData(e.target))}, e.target.querySelector('[type=submit]'))
  }
  dlg.addEventListener('close',()=>box.querySelectorAll('form').forEach(f=>f.reset()),{once:true})
  show(openService)
}
// Bind unsent inputs to the same project/frame snapshot, outside the exported scenes.
function chatScopes() {
  return [document,...projects.flatMap(p=>[p,...p.frames])]
}
function savedChatDrafts() {
  const drafts=[]
  chatScopes().forEach((scope,index)=>{
    const owner=chatSessions.get(scope)
    if(owner?.draft || owner?.media?.length)
      drafts.push({index,draft:owner.draft || '',media:owner.media || []})
  })
  return drafts
}
function restoreChatDrafts(drafts=[]) {
  const scopes=chatScopes()
  for(const {index,draft,media} of drafts)
    if(scopes[index])chatSessions.set(scopes[index],{draft,media,chats:{}})
}
// For the question before closing: also the chats of the frame that is not saved yet, which has no place in the saved order above.
function openChats() {
  const owner=temporary?.owner
  return [...chatScopes(),...(owner ? [owner,...owner.frames] : [])].map(scope=>chatSessions.get(scope)).filter(Boolean)
}
window.chatDraftBusy=()=>openChats().some(chat=>chat.preparing)
function changeDraft(text) {
  if(!chatOwner || (chatOwner.draft || '')===text)return
  chatOwner.draft=text
  markDirty()
}
function chatView() {
  const host = page === 'editor' ? $('#work') : document.body
  if (chat.parentNode !== host) host.append(chat)
  if (page !== 'projects' || brief || !landing) chat.classList.remove('intro')
  if (!composer) {
    if (typeof window.mountStudioComposer !== 'function') return chatUnavailable()
    mountChat()
  }
  // Sent messages and provider replies remain session-only.
  const scope = page === 'editor' ? cur : page === 'board' ? project : document
  if (!chatSessions.has(scope)) chatSessions.set(scope, { chats: {} })
  const owner = chatSessions.get(scope)
  $('#question').placeholder = page === 'editor' ? tr('agent.message')
    : page === 'board' ? tr('agent.whichFrameShouldBeAdded')
    : brief?.editing ? tr('agent.messageAboutTheBrandKit')
    : brief ? tr('agent.whichMockupsShouldBeAdded') : tr('agent.describeAMockupOrAsk')
  if (chatOwner === owner) {
    if (expanded) conversation(true)
    return
  }
  window.mogupVoice?.cancel()
  if (chatOwner && thread().queue?.length) thread().paused = true
  placingChatPoint = false
  modelMenu(false)
  $('#toggle').classList.remove('unread')
  chatOwner = owner
  conversation(false)
  setDraft(owner.draft || '')
  showModel()
  showAttachments()
  showChatPoint()
}
function showChatPoint() {
  if (!composer) return
  const editing = page === 'editor',
    point = editing ? chatOwner.point : null,
    visible = point?.scene === cur.s,
    marker = $('#chatPointMarker')
  $('#pinPoint').hidden = !editing
  $('#pinPoint').setAttribute('aria-pressed', !!(placingChatPoint || point))
  $('#viewport').toggleAttribute('data-chat-marking', placingChatPoint)
  $('#chatPoint').hidden = !placingChatPoint && !point
  const label = placingChatPoint ? tr('agent.pickAPointInThe2')
    : visible ? (point.selection ? pointName(point.label) : tr('agent.point')+' · ' + pointName(point.label))
    : point ? tr('agent.theFrameHasChangedPick2') : ''
  if ($('#chatPointLabel').textContent !== label) $('#chatPointLabel').textContent = label
  marker.hidden = !visible || !!point.selection
  if (marker.hidden) return
  marker.style.left = photo.offsetLeft + photo.offsetWidth * point.x / 100 + 'px'
  marker.style.top = photo.offsetTop + photo.offsetHeight * point.y / 100 + 'px'
}
function cancelChatPoint() {
  if (!placingChatPoint && !chatOwner?.point) return false
  if (placingChatPoint) placingChatPoint = false
  else delete chatOwner.point
  showChatPoint()
  return true
}
const pointName = label => label.replace(/^(\d+\. )?(.*)$/s, (all, number = '', name) => number + builtInName(name))
function commentSelection() {
  if (!composer) return focusCreate()
  const target=current(), layer=selected, material=target.layers[layer]?.sticker ? hasStrap(target) ? 3 : 1 : part
  // The label also goes to the model, so it is in English and is translated when it is shown.
  const name=target.displayName || englishName(kinds[target.kind])
  const surface=englishName(partsOf(target)[material])
  const detail=layer==='object' ? '' : ' · '+inEnglish(()=>layerName(target,layer))
  chatOwner.point={
    x: Math.round(1000*frameBox.x/photo.clientWidth)/10,
    y: Math.round(1000*frameBox.y/photo.clientHeight)/10,
    target, material, layer, selection:true, scene:cur.s, stamp:JSON.stringify(cur.s),
    label:(obj+1)+'. '+name+' · '+surface+detail,
  }
  placingChatPoint=false
  showChatPoint()
  focusCreate()
}
function placeChatPoint(e) {
  if (!placingChatPoint || e.button !== 0 || !render) return false
  const r = photo.getBoundingClientRect()
  if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) return true
  e.preventDefault()
  const hit = pick(e.clientX, e.clientY),
    target = hit ? cur.s.items[hit.index] : null,
    material = hit ? hitPart(target, hit.slot) : null
  chatOwner.point = {
    x: Math.round(1000 * (e.clientX - r.left) / r.width) / 10,
    y: Math.round(1000 * (e.clientY - r.top) / r.height) / 10,
    target, material, layer: hit?.layer, scene: cur.s, stamp: JSON.stringify(cur.s),
    label: target ? (hit.index + 1) + '. ' + kinds[target.kind] + ' · ' + partsOf(target)[material] : english('shoot.background'),
  }
  placingChatPoint = false
  showChatPoint()
  focusCreate()
  return true
}
function chatUnavailable() {
  if ($('#retryChat')) return
  chat.innerHTML = '<div class="spread chatError"><span role="status">'+tr('agent.theChatDidNotLoad')+'</span>' +
    '<button id="retryChat" class="outline">'+tr('haven.tryAgain')+'</button></div>'
  const retry = $('#retryChat')
  retry.onclick = () => {
    retry.disabled = true
    const script = document.createElement('script')
    script.src = 'assets/composer.js'
    script.onload = script.onerror = () => {
      script.remove()
      retry.disabled = false
      if (typeof window.mountStudioComposer === 'function') {
        chatView()
        focusCreate()
      } else toast(tr('agent.theChatIsStillUnavailable'))
    }
    document.head.append(script)
  }
}
function setDraft(text) {
  changeDraft(text)
  composer.setText(text)
}
function mountChat() {
  if (page === 'projects' && landing && !brief) chat.classList.add('intro')
  chat.innerHTML =
    '<div class="chatStack"><div id="conversation" hidden>' +
    chatToolbarHTML(icon,tr) +
    '<div id="messages" aria-live="polite"></div></div>' +
    '<div id="chatPoint" hidden><span id="chatPointLabel" role="status"></span>' +
    '<button type="button" id="clearChatPoint" aria-label="'+tr('agent.removePoint')+'" title="'+tr('agent.removePoint')+'">' + icon('X', 13) + '</button></div>' +
    '<div id="draftInfo"><div id="attachments"></div></div></div>' +
    '<button type="button" id="pinPoint" aria-label="'+tr('agent.commentAtAPointIn')+'" title="'+tr('agent.commentAtAPointIn')+'" aria-pressed="false" hidden>' + icon('Comment', 20) + '</button>' +
    '<div id="composerHost"></div>' +
    '<div id="modelMenu" hidden><div id="effortOptions" hidden><strong id="effortValue"></strong>' +
    '<button id="currentChatModel" type="button" aria-controls="modelChoices" aria-expanded="false"><span></span>' + icon('ChevronRight', 15) + '</button>' +
    '<button id="resetEffort" type="button" aria-label="'+tr('agent.resetReasoningEffort')+'" title="'+tr('agent.resetReasoningEffort')+'">' + icon('RotateCcw', 17) + '</button>' +
    '<div id="effortTrack"><div id="effortDots" aria-hidden="true"></div>' +
    '<input id="effortRange" type="range" min="0" step="1" aria-label="'+tr('agent.reasoningEffort')+'"></div></div>' +
    '<div id="modelChoices"><button id="addProvider" type="button">' + icon('Plus',14) + tr('agent.connectAModel')+'</button>' +
    '<div id="modelOptions"></div><button id="connect"></button></div></div>'
  composer = mountStudioComposer($('#composerHost'), askAgent, changeDraft)
  $('#composer').prepend($('#pinPoint'))
  $('#toggle').setAttribute('aria-controls','conversation')
  $('#viewport').insertAdjacentHTML('beforeend', '<span id="chatPointMarker" aria-hidden="true" hidden></span>')
  $('#pinPoint').onclick = () => {
    placingChatPoint = !placingChatPoint
    if (placingChatPoint) conversation(false)
    showChatPoint()
  }
  $('#clearChatPoint').onclick = () => {
    cancelChatPoint()
    focusCreate()
  }
  $('#models').onclick = () => modelMenu($('#modelMenu').hidden)
  $('#currentChatModel').onclick = e => {
    const button = e.currentTarget, opening = $('#modelChoices').hidden
    $('#modelChoices').hidden = !opening
    button.setAttribute('aria-expanded', opening)
    if (opening) $('#modelOptions [aria-pressed=true]').focus()
  }
  $('#modelMenu').onclick = e => {
    const button = e.target.closest('button')
    if (!button) return
    if (button.id === 'addProvider' || button.id === 'connect') {
      modelMenu(false)
      return button.id === 'addProvider' ? addProvider() : setupAgent()
    }
    if (button.hasAttribute('data-model')) {
      chooseModel(Number(button.dataset.model))
      if (!modelIndex||connections[modelIndex]?.provider==='dot') { modelMenu(false); if(!modelIndex)focusCreate() }
      else modelMenu(true)
    }
  }
  document.addEventListener('pointerdown', e => {
    if (!$('#modelMenu').hidden && !e.target.closest('#models,#modelMenu')) modelMenu(false)
  })
  $('#modelMenu').onfocusout = e => {
    if (e.relatedTarget && !e.relatedTarget.closest('#models,#modelMenu')) modelMenu(false)
  }
  chat.onkeydown = e => {
    if (e.target.closest('#modelMenu') && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) e.stopPropagation()
    if (e.key !== 'Escape') return
    e.stopPropagation()
    if (window.mogupVoice?.cancel()) return
    if (!$('#modelMenu').hidden) {
      modelMenu(false)
      $('#models').focus()
    } else if (cancelChatPoint()) {
      focusCreate()
    } else {
      const wasOpen=expanded
      conversation(false)
      if(wasOpen){const toggle=$('#toggle');(toggle&&!toggle.hidden?toggle:$('#question'))?.focus()}else e.target.blur()
    }
  }
  for (const event of ['dragover', 'dragleave', 'drop']) chat.addEventListener(event, e => {
    if (!e.dataTransfer.types.includes('Files')) return
    e.preventDefault()
    e.stopPropagation()
    chat.classList.toggle('dragging', event === 'dragover')
    if (event === 'drop') {
      focusCreate()
      attachMedia([...e.dataTransfer.files])
    }
  })
  chat.addEventListener('paste', e => {
    if (!e.clipboardData.files.length || e.defaultPrevented) return
    e.preventDefault()
    attachMedia([...e.clipboardData.files])
  })
  $('#media').accept='image/png,image/jpeg,image/webp,video/*,.pdf'
  $('#attach').title=tr('agent.attachAPdfPhotoOr')
  $('#attach').onclick = () => $('#media').click()
  $('#media').onchange = e => {
    attachMedia([...e.target.files])
    e.target.value = ''
  }
  $('#toggle').onclick = () => {conversation(true);$('#collapseChat')?.focus()}
  $('#collapseChat').onclick = () => closeChatControl(conversation,$('#toggle'),$('#question'))
  $('#resetChat').onclick = () => {
    if (resetChatContext()) focusCreate()
  }
  $('#voice').onclick = () => voiceDialog()
}
function resetChatContext() {
  const last = chatOwner && thread().at(-1)
  if (last?.waiting) {
    toast(tr('agent.waitForTheReplyIn'))
    return false
  }
  if (last) last.endContext = true
  if (last) {
    sendState()
    if (expanded) conversation(true)
  }
  return true
}
function focusCreate() {
  if (!composer) {
    $('#retryChat')?.focus()
    return toast(tr('agent.theChatIsUnavailableChoose'))
  }
  $('#question').focus()
}
function thread() {
  const { provider, model } = connections[modelIndex]
  return (chatOwner.chats[provider+':'+model] ??= [])
}
function chatVersions(entries, index, next) {
  const current = entries[index], versions = current.versions
  const { versions: ignored, ...head } = current
  versions.items[versions.active] = { head, suffix: entries.slice(index + 1) }
  versions.active = next
  const selected = versions.items[next]
  entries.splice(index, entries.length - index, { ...selected.head, versions }, ...selected.suffix)
  sendState()
  conversation(true)
}
function conversation(open) {
  if (!composer) return
  const scrollBox=$('#messages'), oldTop=scrollBox.scrollTop
  const followTail=!expanded || scrollBox.scrollHeight-scrollBox.clientHeight-oldTop < 10
  expanded = open
  if (open) {
    $('#toast').textContent = ''
  }
  $('#conversation').hidden = !open
  $('#toggle').setAttribute('aria-expanded', open)
  const toggle = $('#toggle')
  const history = chatOwner && thread()
  syncChatControls(toggle,open,!!(history?.length||history?.queue?.length))
  toggle.title = tr('agent.expandChat')
  toggle.setAttribute('aria-label', toggle.title)
  if (!open) return
  $('#toggle').classList.remove('unread')
  const messages = $('#messages'),
    entries = thread(),
    editing = page === 'editor',
    brand = brief?.editing
  const locked = !!(entries.at(-1)?.waiting || entries.queue?.length)
  messages.innerHTML = entries.map((m, i) => {
    const versions = m.versions, edit = entries.editing?.index === i
    const attachments = m.input?.media.map(file => file.frames[0]
      ? '<img loading="lazy" alt="'+esc(file.name)+'" src="data:image/jpeg;base64,'+esc(file.frames[0])+'">'
      : '<small>'+esc(file.name)+'</small>').join('')
    return '<div class="chatMessage"><p class="' + m.role + '">' +
      (attachments ? '<span class="chatPhotos">'+attachments+'</span>' : '') +
      (m.point ? '<small>'+tr('agent.point')+' · ' + esc(pointName(m.point)) + '</small>' : '') + (m.source ? esc(m.text).replace(esc(m.source), link => '<a href="'+link+'" target="_blank" rel="noreferrer">'+link+'</a>') : esc(attachments ? m.input.text : m.text)) + '</p>' +
      (m.role === 'user' && m.input ? (edit
        ? '<textarea data-chat-text="' + i + '" aria-label="'+tr('agent.editMessage')+'">' + esc(entries.editing.text) + '</textarea><button type="button" data-chat-submit="' + i + '">'+tr('agent.send')+'</button><button type="button" data-chat-cancel="' + i + '">'+tr('hdri.cancel')+'</button>'
        : '<button type="button" data-chat-edit="' + i + '" aria-label="'+tr('agent.editMessage')+'"' + (locked ? ' disabled' : '') + '>'+tr('flow.edit')+'</button>') : '') +
      (versions && !edit ? '<span class="chatVersions"><button type="button" data-chat-prev="' + i + '" aria-label="'+tr('agent.previousVersion')+'"' + (locked || versions.active === 0 ? ' disabled' : '') + '>‹</button> ' + (versions.active + 1) + ' / ' + versions.items.length + ' <button type="button" data-chat-next="' + i + '" aria-label="'+tr('agent.nextVersion')+'"' + (locked || versions.active === versions.items.length - 1 ? ' disabled' : '') + '>›</button></span>' : '') +
      (m.dotSetup ? '<button type="button" data-dot-setup>'+tr('agent.setUpTheConnection')+'</button>' : '') +
      (m.endContext ? '<div class="contextBreak" role="status">'+tr('agent.contextCleared')+'</div>' : '') + '</div>'
  }).join('')
  messages.oninput = e => {
    if (e.target.hasAttribute('data-chat-text')) entries.editing.text = e.target.value
  }
  messages.onclick = e => {
    const button = e.target.closest('button')
    if (!button || button.disabled || entries.at(-1)?.waiting || entries.queue?.length) return
    if(button.hasAttribute('data-dot-setup')){window.mogupDotSettings?.('');return}
    if (button.hasAttribute('data-chat-edit')) {
      const index = Number(button.dataset.chatEdit)
      entries.editing = { index, text: entries[index].input.text }
      conversation(true)
      messages.querySelector('[data-chat-text]').focus()
    }
    if (button.hasAttribute('data-chat-cancel')) { delete entries.editing; conversation(true) }
    if (button.hasAttribute('data-chat-submit')) {
      const {index, text} = entries.editing
      askAgent(null, null, {index, text:text.trim()})
    }
    if (button.hasAttribute('data-chat-prev') || button.hasAttribute('data-chat-next')) {
      const index = Number(button.dataset.chatPrev ?? button.dataset.chatNext), v = entries[index].versions
      delete entries.editing
      chatVersions(entries, index, v.active + (button.hasAttribute('data-chat-prev') ? -1 : 1))
    }
  }
  if (entries.queue?.length) showChatQueue(messages, entries)
  const last = entries.at(-1)
  $('#resetChat').hidden = !last
  $('#resetChat').disabled = !!(last?.waiting || last?.endContext || entries.queue?.length || entries.editing)
  if (last?.endContext) {
    messages.scrollTop = followTail ? messages.scrollHeight : oldTop
    return
  }
  if (last?.signIn && !(services.providers || []).some(p => p.id === last.signIn)) {
    const again = document.createElement('button')
    again.className = 'outline'
    again.textContent = tr('agent.signInToNameAgain',{name:Object.values(accounts).find(a => a.provider === last.signIn).name})
    again.onclick = () => signInAgain(last.signIn)
    messages.append(again)
  }
  if (last?.retry) {
    const restore = document.createElement('button')
    restore.className = 'outline'
    restore.textContent = tr('agent.returnTheRequestToThe')
    restore.onclick = () => {
      if (chatOwner.draft || chatOwner.media?.length || chatOwner.preparing || chatOwner.point)
        return toast(tr('agent.clearTheDraftFirstIncluding'))
      setDraft(last.retry.query)
      chatOwner.media = last.retry.media
      chatOwner.point = last.retry.point
      markDirty()
      delete last.retry
      showAttachments()
      showChatPoint()
      focusCreate()
    }
    messages.append(restore)
  }
  if (last?.create && !brand) {
    const create = document.createElement('button')
    create.className = 'outline'
    create.textContent = editing || page === 'board' ? tr('agent.addFrame') : brief && !brief.editing ? tr('agent.addToSelection') : tr('agent.createMockup')
    create.onclick = () => {
      if (last.design) addDesign(last.design)
      if (!createFromPrompt(last.create,last.design ? [last.design.id] : undefined)) toast(tr('agent.thisObjectIsNotIn'))
    }
    messages.append(create)
  }
  if (last?.patch) {
    const apply = document.createElement('button')
    apply.textContent = tr('hdri.apply')
    apply.className = 'outline'
    apply.onclick = () => {
      if ((!last.pinned && last.target !== current()) || last.frame !== cur.s || last.stamp !== JSON.stringify(cur.s)) {
        last.text = tr('agent.theFrameOrTheSelection')
        toast(last.text)
      } else {
        try {
          applyScenePatch(last.patch, last.target)
          last.text += ' · '+tr('agent.applied')
        } catch (error) {
          last.text = error.message
          toast(last.text)
        }
      }
      delete last.patch
      conversation(false)
    }
    messages.append(apply)
  }
  messages.scrollTop = followTail ? messages.scrollHeight : oldTop
}
// "Open the drawer and close the doors" as {Drawer: 100, Doors: 0}. Null when no part is named, empty when it is not clear where to.
function askedParts(q, controls) {
  const has = (text, word) => new RegExp('(?<![a-z\\d])' + word.toLowerCase().replace(/(?<=..)s$/, '') + '(?:s|es)?(?![a-z\\d])').test(text)
  const named = text => {
    const whole = controls.filter(c => c.name.split(' ').every(word => has(text, word)))
    return whole.length ? whole : controls.filter(c => has(text, c.name.split(' ').filter(word => !/^\d+$/.test(word)).at(-1) ?? c.name))
  }
  if (!named(q).length) return null
  const parts = {}
  let go, since = []
  if (/\b(?:not|don't|never|except|without)\b/.test(q)) return parts
  for (const clause of q.split(/[,;]|\b(?:and|but|then)\b/)) {
    const number = clause.match(/(\d{1,3})\s*(%|°|deg)/), share = number && +number[1]
    const place = number ? c => Math.min(c.max, number[2] === '%' ? share * c.max / 100 : share)
      : /\b(?:half|halfway|partly|partially|slightly|ajar)\b/.test(clause) ? c => Math.round(c.max / 2)
      : /\b(?:clos|shut|push)|\bslide\b.*\b(?:in|back)\b/.test(clause) ? () => 0 : /\b(?:open|pull|slide|extend)/.test(clause) ? c => c.max : null
    // "Open the drawer and the doors halfway" is about both.
    if (/\b(?:clos|shut|push|open|pull|slide|extend)/.test(clause)) since = []
    since.push(...named(clause))
    if (place) go = place
    if (go) for (const c of since) parts[c.name] = go(c)
  }
  if (/\bonly\b/.test(q) && Object.values(parts).some(Boolean)) for (const {name} of controls) parts[name] ??= 0
  return parts
}
function localIdea(text, point) {
  const q = englishRequest(text).toLowerCase(),
    patch = {}
  const color = parseColor(q)
  const ground = /background|backdrop|(?<!(?:no|without|without an?|without the|on the) )\bfloor\b/.test(q)
  if (color) {
    const key = point?.target ? (ground ? 'ground' : partColor(point.material))
      : point || ground || /\bsurface\b/.test(q) ? 'ground' : 'color'
    patch[key] = color
  }
  if (/shadows?\b.*\b(?:match|tint|tone).*background|(?:match|tint|harmoni[sz]).*shadow|plus[ -]?darker/.test(q)) patch.tintShadows = !/\b(?:off|disable|remove|without|no|don't|do not|stop)\b/.test(q)
  if (chatLaptop(point ? point.target : current()) && /\blid\b|laptop|macbook/.test(q)) {
    const angle=q.match(/(\d{1,3})\s*(?:°|deg)/)
    if (angle && +angle[1]<=135) patch.lidAngle=+angle[1]
    else if (!angle && /\b(?:clos|shut)/.test(q)) patch.lidAngle=0
    else if (!angle && /\bopen/.test(q)) patch.lidAngle=90
  }
  const opens = openingOf(point ? point.target : current()), parts = opens?.controls && askedParts(q, opens.controls)
  // "Close to" and "close-up" are about the camera.
  if (parts) Object.assign(patch, Object.keys(parts).length && {openParts: parts})
  else if (opens &&/\b(?:un)?fold|\bun(?:cap|cork|screw)\b|\b(?:open|shut|ajar|lid|cap|cork|stopper|cover)\b|\bclosed?\b(?![ -]?(?:to|up)\b)/.test(q)) {
    const {max, half, unit} = opens, angle=q.match(/(\d{1,3})\s*(%|°|deg)/)
    const value = angle && (angle[2]==='%' && unit!=='%' ? angle[1]*max/100 : +angle[1])
    if (angle && value<=max) patch.fold=value
    else if (!angle && /\b(?:half|halfway|partly|partially|slightly|ajar)\b/.test(q)) patch.fold=half
    else if (!angle && /\b(?:open|unfold|uncap|uncork|unscrew)|\b(?:remove|lift|take)(?: off)? (?:the |its )?(?:lid|cap|cork|stopper)\b/.test(q)) patch.fold=max
    else if (!angle && /\b(?:close|shut|fold(?!er))|\b(?:lid|cap|cork|stopper) (?:back )?on\b/.test(q)) patch.fold=0
  }
  if (opens?.sheet && /\b(?:sheet|letter(?! ?spacing))\b/.test(q) && /\b(?:pull|push|slide|take|tuck|put|hide|remove|out)\b/.test(q)) {
    const share=q.match(/(\d{1,3})\s*%/)
    if (share && +share[1]<=100) patch.pull=+share[1]
    else if (/\b(?:hide|remove)\b|\b(?:push|slide|tuck|put)\b.*\b(?:back|in|inside)\b/.test(q)) patch.pull=0
    else if (/\b(?:half|halfway|partly|partially|slightly)\b/.test(q)) patch.pull=50
    else if (/\b(?:out|pull|slide)\b/.test(q)) patch.pull=100
    // The place of the sheet sets the flap.
    if (patch.pull>0) delete patch.fold
  }
  // The edge of a sticker goes from flat to folded back.
  if (opens?.names === 'peel' && /\b(?:un)?peel|\bcurl|\bflat(?:ten)?\b|\b(?:corner|edge)\b.*\b(?:lift|back|down)\b|\b(?:lift|fold|bend)\b.*\b(?:corner|edge)\b/.test(q)) {
    const share = q.match(/(\d{1,3})\s*%/)
    if (share && +share[1]<=100) patch.fold=+share[1]
    else if (!share) patch.fold = /\b(?:unpeel|flat(?:ten)?|down|remove|without|no)\b/.test(q) ? 0 :
      /\b(?:back|fully|completely|strong(?:ly)?|more|all the way)\b/.test(q) ? opens.max : opens.half
  }
  if (canStrap((point ? point.target : current())?.kind) && /\b(?:strap|lanyard|neck ribbon)\b/.test(q)) {
    if (color && !ground) {
      delete patch.color
      patch.strapColor = color
    } else patch.strap = !/\b(?:off|disable|remove|without|no|hide|delete|take away)\b/.test(q)
  }
  if (/\bglare\b/.test(q) && litScreen((point ? point.target : current())?.kind)) patch.glare = !/\b(?:off|disable|remove|without|no|hide|delete|take away)\b/.test(q)
  const sheet = point ? point.target : current()
  const wave = /\bwav(?:es?|y)\b/.test(q) && !/background|backdrop|\bsea\b|ocean/.test(q)
  if (sheetBends(sheet) && (wave || /\b(?:bend|bent|curv|curl|roll|unroll|twist|flat|straight|unbend|spiral)/.test(q))) {
    const along = /height|vertical|lengthwise|\balong\b/.test(q)
    const reverse = /revers|opposite|other way|invert/.test(q)
    const degrees=bound(Number(q.match(/(-?\d+)\s*(?:°|deg)/)?.[1] ?? -110),-270,270)
    if (/\b(?:flat|straight|unroll|unbend)/.test(q)) Object.assign(patch,flatSheet)
    else if (wave) {
      if (/\b(?:remove|off|disable|(?:no|without) wav)/.test(q)) Object.assign(patch,{waveX:0,waveY:0})
      else if (reverse && (sheet.waveX || sheet.waveY)) Object.assign(patch,{waveX:-(sheet.waveX||0),waveY:-(sheet.waveY||0)})
      else patch[along?'waveY':'waveX'] = bound(Number(q.match(/(-?\d+)\s*%/)?.[1] ?? 50),-100,100)*(reverse?-1:1)
    } else {
      if (reverse) patch.bendReverse = !sheet.bendReverse
      if (/spiral|diagonal/.test(q)) Object.assign(patch,{bendX:-225,bendY:210})
      else if (!reverse || !(sheet.bendX || sheet.bendY)) patch[along?'bendY':'bendX']=degrees
    }
  }
  if (/(?:without (?:an? |the )?|no )floor|remove the floor|levitat|float/.test(q)) patch.floating = true
  else if (/\bon (?:an? |the )?(?:floor|ground|surface|table)\b/.test(q)) patch.floating = false
  if (/from (?:above|the top)|\btop(?:-down)? view|overhead/.test(q)) Object.assign(patch, { angle: 0, elev: 89.9 })
  if (/from the front|\bfront view/.test(q)) Object.assign(patch, { angle: 0, elev: 0 })
  if (/\bmatte?\b/.test(q)) patch.gloss = 6
  if (/gloss|shiny/.test(q)) patch.gloss = 85
  return {
    patch,
    reply: Object.keys(patch).length
      ? tr('agent.iSuggestChangingTheFrame')
      : tr('agent.localModeCanChangeThe'),
  }
}
const editorPatchInstructions = `Additional patch fields: finishMap (none/ribs/paper), optics (off/soft/detail), transparent boolean, background index from backgrounds, px/py camera pan in frame units -1..1, glass, frost, reflections (boolean); glassBlur, refraction, through, bump, normalMap, spot, shine 0..100; ior 100..210 (IOR times 100); reflect, density 0..200; wallScale, baseScale 30..180; repeatMap 30..200; cameraRoll -180..180, projection perspective/orthographic (parallel edges stay parallel; isometric in the drawing sense is orthographic), fov 15..85 (perspective only), blur 0..40, lightCard 0..200, bankWidth 5..180, slit 10..160, bounce 0..100. hidden is object visibility; height 0.01..16; width and heightPx are frame pixels 240..3000 integer; overlayOpacity 0..100, overlayX/Y -0.5..0.5, overlayScale 0.05..4, overlayHidden boolean, overlayTint #RRGGBB, overlayBlend source-over/multiply/screen/overlay. layer: {key, text, font, color, x, y, scaleX, scaleY, angle, locked} edits an existing artwork layer by key from the object context; x/y are percent, scales 0.12..10, angle -180..180, text up to 72 characters, font from ${printFonts.join(', ')} or the exact name of any font of Google Fonts. {key,remove:true} deletes a layer. {createText:"...",font,color,x,y,scaleX,scaleY,angle,locked} creates a text layer. Never set text/font/color on image layers. liquid boolean fills a cup, bottle or vial that is already glass; liquidLevel 0..100, liquidColor #RRGGBB, liquidDispersion 0..100 (rainbow edges, 0 by default).`
function checkedPatch(input) {
  const patch = {}
  if (!input || typeof input !== 'object') return patch
  for (const k of ['color', 'ground','cap','ring','strapColor','liquidColor','overlayTint'])
    if (typeof input[k] === 'string' && /^#[\da-f]{6}$/i.test(input[k])) patch[k] = input[k]
  for (const [k, min, max] of [
    ['width',240,3000], ['heightPx',240,3000], ['height',.01,16], ['overlayOpacity',0,100], ['overlayX',-.5,.5], ['overlayY',-.5,.5], ['overlayScale',.05,4], ['angle', -180, 180], ['cameraRoll',-180,180], ['fov',15,85], ['blur',0,40], ['lightCard',0,200], ['bankWidth',5,180], ['slit',10,160], ['bounce',0,100], ['glassBlur',0,100], ['refraction',0,100], ['ior',100,210], ['reflect',0,200], ['through',0,100], ['density',0,200], ['liquidLevel',0,100], ['liquidDispersion',0,100], ['wallScale',30,180], ['baseScale',30,180], ['bump',0,100], ['normalMap',0,100], ['repeatMap',30,200], ['spot',0,100], ['shine',0,100],
    ['elev', -89.9, 89.9], ['px',-1,1], ['py',-1,1],
    ['gloss', 0, 100], ['metal',0,100], ['power',10,200], ['iblPower',0,250], ['iblAngle',-180,180], ['kelvin',2500,10000], ['softness',0,100], ['shadowSharpness',0,100], ['shadowFade',0,100], ['direction',-180,180],
    ['roll',-180,180], ['pitch',-180,180], ['zoom',.02,3], ['scale',.01,16],
    ['overlayAngle',-180,180], ['logoX',0,100], ['logoY',0,100], ['logoAngle',-180,180], ['logoScale',.1,4],
    ['bendX',-270,270], ['bendY',-270,270], ['waveX',-100,100], ['waveY',-100,100],
    ['cameraX',-4,4], ['cameraY',-4,4], ['cameraZ',-4,4],
    ['yaw', -180, 180], ['lidAngle', 0, 135], ['fold', 0, 180], ['pull', 0, 100],
    ['x', -40, 40],
    ['y', -40, 40],
    ['z', -40, 40],
  ])
    if (Number.isFinite(input[k]) && input[k] >= min && input[k] <= max && (!['width','heightPx'].includes(k) || Number.isInteger(input[k]))) patch[k] = input[k]
  if (input.openParts && typeof input.openParts==='object' && !Array.isArray(input.openParts)) {
    // The names are checked against the object when the patch is applied.
    const parts=Object.entries(input.openParts)
    if (parts.length && parts.length<=4 && parts.every(([name,v])=>name.length<=24 && (['closed','partly','open'].includes(v) || Number.isFinite(v) && v>=0 && v<=180))) patch.openParts=Object.fromEntries(parts)
  }
  if (typeof input.text==='string')patch.text=input.text.slice(0,180)
  const logo=typeof input.logo==='string' ? logoNumber(project?.brandAssets,input.logo) : input.logo, map=typeof input.hdri==='string' && mapId(input.hdri)
  if (Number.isInteger(logo) && project?.brandAssets?.[logo-1])patch.logo=logo
  if (map && (map==='original'||Object.hasOwn(studioMaps,map))) patch.hdri=map
  if (typeof input.look==='string' && (['soft','sun'].includes(input.look) || Object.hasOwn(looks,input.look)))patch.look=input.look
  if (input.overlay==='none'||(typeof input.overlay==='string' && Object.hasOwn(effects,input.overlay)))patch.overlay=input.overlay
  if (['soft','detail','off'].includes(input.optics)) patch.optics=input.optics
  if (['perspective','orthographic'].includes(input.projection)) patch.projection=input.projection
  if (['none','ribs','paper'].includes(input.finishMap)) patch.finishMap=input.finishMap
  if (Number.isInteger(input.background) && input.background>=0 && input.background<8) patch.background=input.background
  for (const k of ['glass','frost','reflections','hidden','overlayHidden','transparent','strap','liquid','glare']) if (typeof input[k] === 'boolean') patch[k]=input[k]
  if (['source-over','multiply','screen','overlay'].includes(input.overlayBlend)) patch.overlayBlend=input.overlayBlend
  if (typeof input.bendReverse === 'boolean') patch.bendReverse = input.bendReverse
  if (typeof input.tintShadows === 'boolean') patch.tintShadows = input.tintShadows
  if (typeof input.floating === 'boolean') patch.floating = input.floating
  if (input.layer && typeof input.layer === 'object' && !Array.isArray(input.layer)) {
    const a=input.layer, b={}
    if (typeof a.key === 'string' && /^(logo|caption|art|print[1-9]\d*)$/.test(a.key)) b.key=a.key
    if (typeof a.createText === 'string' && a.createText.trim() && a.createText.length<=72) b.createText=a.createText
    if (typeof a.text === 'string' && a.text.trim() && a.text.length<=72) b.text=a.text
    if (typeof a.font === 'string' && (printFonts.includes(a.font) || googleFonts.has(a.font))) b.font=a.font
    if (typeof a.color === 'string' && /^#[\da-f]{6}$/i.test(a.color)) b.color=a.color
    for (const [k,min,max] of [['x',0,100],['y',0,100],['scaleX',.12,10],['scaleY',.12,10],['angle',-180,180]])
      if (Number.isFinite(a[k]) && a[k]>=min && a[k]<=max) b[k]=a[k]
    for (const k of ['locked','remove']) if (typeof a[k]==='boolean') b[k]=a[k]
    if ((b.key || b.createText) && !(b.key && b.createText) && Object.keys(a).every(k=>Object.hasOwn(b,k)) && !(b.remove && (!b.key || Object.keys(b).length!==2))) patch.layer=b
  }
  return patch
}
// Decode locally to strip metadata and keep original files out of the request.
async function snapshots(file) {
  const video = file.type.startsWith('video/'),
    source = document.createElement(video ? 'video' : 'img')
  const url = URL.createObjectURL(file)
  const frames = []
  function ready(event, start) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(reject, 12000)
      source['on' + event] = () => {
        clearTimeout(timer)
        resolve()
      }
      source.onerror = () => {
        clearTimeout(timer)
        reject()
      }
      start()
    })
  }
  try {
    if (video) source.muted = true
    await ready(video ? 'loadeddata' : 'load', () => {
      source.src = url
    })
    // Browser-recorded WebM may omit duration until the first seek to the end.
    if (video && source.duration === Infinity)
      await ready('seeked', () => {
        source.currentTime = 1e10
      })
    if (video && (!Number.isFinite(source.duration) || !source.duration)) throw Error()
    const w = source.videoWidth || source.naturalWidth,
      h = source.videoHeight || source.naturalHeight
    if (!w || !h) throw Error()
    const scale = Math.min(1, 1024 / Math.max(w, h)),
      canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(w * scale))
    canvas.height = Math.max(1, Math.round(h * scale))
    // In main memory, a stopped graphics card must not blank the photo.
    const c = canvas.getContext('2d', { willReadFrequently: true })
    c.fillStyle = 'white'
    for (const f of video ? [0.1, 0.5, 0.9] : [0]) {
      if (video)
        await ready('seeked', () => {
          source.currentTime = source.duration * f
        })
      c.fillRect(0, 0, canvas.width, canvas.height)
      c.drawImage(source, 0, 0, canvas.width, canvas.height)
      frames.push(canvas.toDataURL('image/jpeg', 0.8).split(',')[1])
    }
    return { name: file.name, frames, photo:video?null:await fileInMemory(file) }
  } finally {
    URL.revokeObjectURL(url)
    source.removeAttribute('src')
    if (video) source.load()
  }
}
async function attachMedia(files) {
  const owner = chatOwner
  if (!files.length || owner.preparing) return
  owner.media ??= []
  const pdf = files.some(f=>f.type==='application/pdf'||/\.pdf$/i.test(f.name))
  if(pdf && (files.length!==1 || owner.media.length || files[0].size>80*1024*1024))return toast(tr('agent.attachOnePdfUpTo'))
  if(owner.media.some(m=>m.pdf))return toast(tr('agent.sendThePdfSeparately'))
  const slots = owner.media.reduce((n, item) => n + item.frames.length, 0)
  if (!pdf && slots + files.reduce((n, f) => n + (f.type.startsWith('video/') ? 3 : 1), 0) > 6)
    return toast(tr('agent.upToSixImagesA'))
  if (!pdf && files.some((f) => !/^(image\/(png|jpeg|webp)$|video\/)/.test(f.type) || f.size > 100e6))
    return toast(tr('agent.chooseAPngJpegOr'))
  owner.preparing = true
  showAttachments()
  try {
    const items = []
    for (const f of files) items.push(pdf ? {pdf:await fileInMemory(f),name:f.name,frames:[]} : await snapshots(f))
    owner.media.push(...items)
    markDirty()
    saveStudio()
  } catch {
    toast(pdf ? tr('brandImport.couldNotReadThePdf') : tr('agent.couldNotReadTheAttachment'))
  } finally {
    owner.preparing = false
    if (owner === chatOwner) showAttachments()
  }
}
function sendState() {
  const { name } = connections[modelIndex]
  const entries = thread(), last = entries.at(-1)
  syncChatControls($('#toggle'),expanded,!!(entries.length||entries.queue?.length))
  composer.setState({
    english: language === 'en',
    media: !!chatOwner.media?.length,
    busy: !!chatOwner.preparing,
    title: last?.waiting || entries.queue?.length ? tr('agent.addToQueue') : name ? tr('agent.sendTo',{name}) : tr('agent.runLocally'),
  })
}
function showAttachments() {
  const { media = [], preparing } = chatOwner
  $('#attach').classList.toggle('on', !!media.length)
  $('#attach').disabled = !!preparing
  sendState()
  const before = motionBefore($('#attachments'))
  $('#attachments').innerHTML =
    media
      .map(
        ({ name, frames, pdf }) =>
          '<button data-motion="file:'+motionId(frames)+'" title="'+tr('agent.remove',{name:esc(name)}) +
          '" aria-label="'+tr('agent.remove',{name:esc(name)}) +
          '">' +
          (pdf?'PDF · '+esc(name)+' · '+tr('agent.brandKitWithChatgpt'):'') +
          frames.map((frame) => '<img alt="" src="data:image/jpeg;base64,' + frame + '">').join('') +
          (frames.length > 1 ? tr('agent.3FramesWithoutSound') : '') +
          icon('X', 14) +
          '</button>',
      )
      .join('') + (preparing ? '<small>'+tr('agent.preparingAttachments')+'</small>' : '')
  motionAfter($('#attachments'), before)
  $('#attachments')
    .querySelectorAll('button')
    .forEach((b, i) => {
      b.onclick = () => {
        media.splice(i, 1)
        markDirty()
        showAttachments()
      }
    })
}
// Settings → Connections at the step this connection needs now. The request stays in the field.
// Returns true when nothing is needed: Claude Code was still being checked after the start.
async function signInAgain(provider) {
  openService = Object.keys(accounts).find(id=>accounts[id].provider===provider)
  try { loadModels(await readServices()) } catch {}
  if (connections[modelIndex].provider===provider && !connections[modelIndex].signIn) return true
  settings('connections')
}
// Some models put a few words before or after the JSON they were asked for.
function agentJSON(raw) {
  try { return JSON.parse(raw.replace(/^\x60\x60\x60(?:json)?|\x60\x60\x60$/g, '')) } catch (error) {
    const found = JSON.parse(raw.slice(raw.indexOf('{'), raw.lastIndexOf('}') + 1))
    // An example in an ordinary answer is not a command.
    if (typeof found.reply === 'string' || typeof found.execute === 'boolean') return found
    throw error
  }
}
async function postAgent(body, path = '/agent', media = false, signal) {
  const headers = { 'Content-Type': body.type || 'application/json' }
  if (media) headers['X-Mogup-Media'] = '1'
  const r = await fetch(path, { method: 'POST', body, headers, signal })
  const result = await r.json()
  if (!r.ok) throw Object.assign(Error(result.error), { status: r.status, until: result.until })
  if (path === '/agent') services.unproven = services.unproven?.filter(id => id !== JSON.parse(body).provider)
  return result.text
}
function showChatQueue(messages, entries) {
  const list = entries.queue, queue = document.createElement('div')
  const editing = list.some(item => item.edit != null)
  queue.className = 'chatQueue'
  queue.innerHTML = '<small>' + (entries.paused ? tr('agent.queuePaused') : tr('agent.inQueue')) + '</small>' +
    list.map((item, i) => '<div>' + (item.edit != null
      ? '<textarea data-queue-text="' + i + '" aria-label="'+tr('agent.queuedMessage')+'">' + esc(item.edit) +
        '</textarea><button type="button" data-queue-save="' + i + '">'+tr('hdri.save')+'</button><button type="button" data-queue-cancel="' + i + '">'+tr('hdri.cancel')+'</button>'
      : '<span>' + esc([item.text, ...item.media.map(m => m.name), item.point && pointName(item.point.label)].filter(Boolean).join(' · ')) +
        '</span><button type="button" data-queue-edit="' + i + '">'+tr('flow.edit')+'</button><button type="button" data-queue-remove="' + i + '">'+tr('hdri.delete')+'</button>') + '</div>').join('') +
    (entries.paused && !editing && !entries.at(-1)?.waiting ? '<button type="button" class="outline" data-queue-resume>'+tr('agent.resumeQueue')+'</button>' : '')
  queue.oninput = e => { list[e.target.dataset.queueText].edit = e.target.value }
  queue.onclick = e => {
    const button = e.target.closest('button')
    if (!button) return
    const {queueRemove, queueEdit, queueCancel, queueSave, queueResume} = button.dataset
    if (queueRemove != null) list.splice(+queueRemove, 1)
    if (queueEdit != null) list[queueEdit].edit = list[queueEdit].text
    if (queueCancel != null) delete list[queueCancel].edit
    if (queueSave != null) {
      const item = list[queueSave], text = item.edit.trim()
      if (!text && (!item.media.length || item.media.some(m=>m.pdf))) return toast(tr('agent.enterAMessage'))
      item.text = text
      delete item.edit
    }
    if (!list.length || queueResume != null) entries.paused = false
    conversation(true)
    if (queueEdit != null) messages.querySelector('[data-queue-text="' + queueEdit + '"]').focus()
    runChatQueue(chatOwner, entries)
  }
  messages.append(queue)
}
function runChatQueue(owner, entries) {
  if (owner !== chatOwner || entries !== thread() || entries.paused || entries.at(-1)?.waiting || !entries.queue?.length) return
  if (entries.queue.some(item => item.edit != null)) return
  const next = entries.queue[0]
  if (owner.preparing || placingChatPoint || dlg.open || (next.provider === 'codex' && shooting) ||
      (next.point && (cur.s !== next.point.scene || JSON.stringify(cur.s) !== next.point.stamp))) {
    entries.paused = true
    if (expanded) conversation(true)
    toast(next.point ? tr('agent.checkThePointInThe') : tr('agent.queuePaused2'))
    return
  }
  askAgent(null, next)
}
async function askAgent(e, queued, revision) {
  e?.preventDefault()
  const entries = thread(),
    original = revision ? entries[revision.index].input : queued,
    query = revision?.text ?? queued?.text ?? $('#question').value.trim(),
    owner = chatOwner,
    editing = page === 'editor',
    point = editing ? (original ? original.point : owner.point) : null,
    target = point ? point.target : editing && current(),
    frame = editing && cur.s,
    stamp = editing && JSON.stringify(frame),
    media = original?.media ?? owner.media ?? []
  if ((!query && !media.length) || owner.preparing) return focusCreate()
  if (entries.editing && !revision) {
    conversation(true)
    $('#messages [data-chat-text]')?.focus()
    return toast(tr('agent.sendTheEditFirstOr'))
  }
  if (placingChatPoint) return toast(tr('agent.pickAPointInThe'))
  if (point && (point.scene !== frame || point.stamp !== stamp)) {
    if (!revision && !queued) cancelChatPoint()
    return toast(tr('agent.theFrameHasChangedPick'))
  }
  const { provider, model } = connections[modelIndex]
  if (connections[modelIndex].signIn) {
    if (queued) entries.paused = true
    // The person may have gone on typing meanwhile: send only what was sent.
    if (await signInAgain(provider) && !queued && !revision && chatOwner===owner && $('#question').value.trim()===query) return askAgent()
    return
  }
  if (provider==='dot') return window.mogupDotSend?.({query,owner,entries,editing,media,revision,queued,point,visit:frameVisit})
  if(provider!=='local'&&editing&&!media.length&&!queued&&!revision&&!point&&!entries.at(-1)?.waiting&&window.mogupGeneration?.target(query)&&
    // "Create a frame with a mug" is scene work for a model without images.
    (!noImagesReason()||(russianRequests.includes(query)?russianRequests.wantsImage(query):!/^(?:please\s+)*create\s/i.test(query)))){
    if(noImagesReason()){
      entries.push({role:'user',text:query},{role:'assistant',text:noImagesReason()})
      setDraft('');conversation(true);sendState()
      return
    }
    let id
    try{id=window.mogupGeneration.authorize(query,frameVisit,'app',true)}catch(e){return toast(e.message)}
    const binding={document:crypto.randomUUID(),revision:1,visit:frameVisit}
    entries.push({role:'user',text:query})
    const answer={role:'assistant',waiting:true,text:tr('agent.mogupGeneratingTheImage')};entries.push(answer)
    setDraft('');conversation(true);sendState()
    try{
      for(;;){
        const receipt=window.mogupGeneration.step(id,binding)
        if(!receipt.ok)throw Error(receipt.error)
        if(receipt.saved){answer.text='Mogup · '+receipt.saved;break}
        if(receipt.applied){answer.text=[tr('agent.mogupTheImageIsApplied'),receipt.hint].filter(Boolean).join(' · ');break}
        await new Promise(resolve=>setTimeout(resolve,700))
      }
    }catch(e){answer.text=tr('agent.mogupTheImageWasNot')+' '+e.message}
    finally{window.mogupGeneration.dismiss(id);answer.waiting=false;saveLater();if(chatOwner===owner){conversation(true);sendState()}}
    return
  }
  if (provider==='codex' && shooting && !entries.at(-1)?.waiting)return toast(tr('agent.generationIsInProgressYour'))
  if (media.length && connections[modelIndex].textOnly) return toast(tr('agent.thisCliAcceptsTextOnly'))
  if (media.length && !modelIndex) {
    modelMenu(true)
    if (services.codex === 'signedOut') {
      $('#connect').focus()
      return toast(tr('agent.signInWithChatgptTo'))
    }
    if (!connections.some(c=>!['local','dot'].includes(c.provider))) {
      modelMenu(false)
      return setupAgent()
    }
    return toast(tr('agent.chooseAModelToSend'))
  }
  const pdf=media.find(m=>m.pdf)?.pdf
  if(pdf && !usingCodex())return toast(tr('agent.chooseChatgptToAnalyzeA'))
  if(pdf && !query)return toast(tr('agent.sayWhatToDoWith'))
  if (revision && (entries.at(-1)?.waiting || entries.queue?.length)) return
  const input = {text:query, media:[...media], point, provider, model, effort:queued?.effort ?? effort}
  if (!original) {
    setDraft('')
    owner.media = []
    delete owner.point
    showChatPoint()
    markDirty()
    if (entries.at(-1)?.waiting || entries.queue?.length) {
      entries.queue ??= []
      entries.queue.push(input)
      showAttachments()
      conversation(true)
      return
    }
  }
  if (queued) entries.queue.shift()
  chat.classList.remove('intro')
  let versions
  if (revision) {
    const old = entries[revision.index]
    versions = old.versions || { active: 0, items: [null] }
    const { versions: ignored, ...head } = old
    versions.items[versions.active] = { head, suffix: entries.slice(revision.index + 1) }
    versions.active = versions.items.length
    versions.items.push(null)
    entries.splice(revision.index)
    delete entries.editing
  }
  const attachments = media.map((m) => (m.pdf ? 'PDF' : m.frames.length === 1 ? tr('agent.photo') : tr('agent.video3FramesWithoutSound')))
  // The agent asked for a link, a drawing or dimensions: this message is the answer.
  const answersSource = !!entries.at(-1)?.needsSource
  // Its picture or drawing may have come in an earlier message of the same request.
  let sourceMedia = media
  if (answersSource && !media.length && !connections[modelIndex].textOnly)
    for (let i = entries.length - 1; i > 0 && entries[i].needsSource && !sourceMedia.length; i -= 2) sourceMedia = entries[i - 1].input?.media ?? []
  entries.push({ role: 'user', text: [query, ...attachments].join('\n'), point: point?.label, input, versions })
  const asked = englishRequest(query)
  // A picture of the object itself also needs a source, unless it is artwork for a ready model.
  const pictured = media.length && !/logo|artwork|sticker|screen|print|label|background|design|brand|\b(?:with|on) (?:an?|the|this|my)\b/i.test(asked)
  const modelDesign = !point && !brief?.editing && provider!=='local' && (answersSource || isModelRequest(query)) && (answersSource || pictured || !promptKinds(query).length || /https:\/\/|\d\s*_?(?:mm|[cs]m|inch(?:es)?)\b|\d\s*(?:[x×*]|\bby\b|\bon\b)\s*\d|die-?line|drawing|blueprint|projection|flat pattern|\bmodel (?:an?|the|me|this)\b/i.test(asked))
  const designer = modelDesign && provider==='codex' && roleModel('design') ? connections.find(c=>c.provider==='codex' && c.model===roleModel('design')) : null
  const reply = { role: 'assistant', text: modelDesign?tr('agent.comparingTheShapeAndSize'):tr('agent.thinking'), waiting: true }
  entries.push(reply)
  showAttachments()
  if (!queued || expanded) conversation(true)
  const completed=[]
  let executing=false, failed=false, caseExecution=false, sourced=null
  try {
    let result
    if (provider === 'local') {
      if (brief?.editing) {
        reply.text = tr('agent.connectAModelToChat',{brandHint:brandHint()})
        return
      }
      const text = promptText(query)
      if (text.includes('?') || /^(?:how|where|what|which|why|when|who|is|are|do|does|should|(?:can|could|may) (?:i|we))\s/.test(text)) {
        reply.text = point ? tr('agent.forALocalEditName') : editing || page === 'board'
          ? tr('agent.forANewFrameType')
          : tr('agent.chooseAnObjectInThe')
        return
      }
      const creating = !point && (!editing || /mock-?up|\bcreate\b|\bnew (?:project|case|frame)\b|\bframe with\b|\badd\b.*(?:\bframe\b|\bto\b.*\bcase\b)/.test(text))
      const matches = promptKinds(text)
      if (creating && matches.length && !clearCreation(text, matches)) {
        reply.text = tr('agent.foundInTheLibraryUse',{value:matches.map(k => kinds[k]).join(' + ')})
        reply.create = query
      } else if (creating && createFromPrompt(query, matches)) {
        reply.text = tr('agent.applied')
        // The new frame has a chat of its own: the answer goes there too.
        executing = caseExecution = true
      } else if (creating) {
        reply.text = tr('agent.couldNotFindTheObject')
      } else result = localIdea(query, point)
      if (creating) return
    } else {
      const active=()=>owner===chatOwner && thread()===entries && !dlg.open && (!editing || (page==='editor' && cur.s===frame && (point || current()===target) && JSON.stringify(frame)===stamp))
      const update=text=>{reply.text=text;if(chatOwner===owner && expanded)conversation(true)}
      let imported=''
      if(!point && pdf && /brand|palette|identity|colou?rs|\bparse\b|analy[sz]e|extract|guide/i.test(asked)) {
        imported=await prepareChatPdf(pdf,active,update)
        completed.push(imported)
        if(!/mock-?up|\bframes?\b|laptop|macbook|generat|export|\bscreen|\bmugs?\b|\b(?:a|the) can\b|bottle|business card|\bb[- ]?cards?\b/i.test(asked)){reply.text=imported;return}
      }
      const images = (modelDesign ? sourceMedia : media).flatMap((m) => m.frames)
      const drawing = modelDesign && sourceMedia.find(m=>m.pdf)?.pdf
      let received = ''
      if (drawing) {
        const doc = await loadPdf(drawing)
        try {
          for (let n = 1; n <= Math.min(doc.numPages, 6); n++) images.push((await pdfPage(doc, n, 1600)).canvas.toDataURL('image/jpeg', 0.85).split(',')[1])
          received = ' The images are pages 1 to ' + images.length + ' of ' + doc.numPages + ' of the attached PDF.'
        } finally { await doc.destroy() }
      }
      if (sourceMedia !== media && images.length) received += ' The person attached the images earlier in this request.'
      const state=mogupContext(point)
      const casesStamp=agentCaseStamp(), names=namesStamp()
      const visit=frameVisit
      const destination=page==='editor'?cur:null
      const system=mogupInstructions+scenePlanInstructions+' '+editorPatchInstructions+casePlanInstructions+(modelDesign?' '+modelGuide+(searchesWeb(provider)?'':' You have no web search here. Do not return a draft unless the person gave the dimensions.'):'')+received+' '+imported+' Current state '+state
      // Fit whole turns under the server's text budget. Never truncate the current request.
      const messages=[{role:'user',content:entries.at(-2).text}]
      let remaining=128*1024-1024-new Blob([JSON.stringify([system,messages])]).size
      if (remaining<0) throw Error(tr('agent.theMessageAndTheScene'))
      for (let i=entries.length-3;i>0 && !entries[i].endContext;i-=2) {
        const [asked,answer]=entries.slice(i-1,i+1)
        const pair=[{role:asked.role,content:asked.text},{role:answer.role,content:hideNames(answer.sent ?? answer.text,asked.input?.media)}]
        remaining-=new Blob([JSON.stringify(pair)]).size
        if (remaining<0) break
        messages.unshift(...pair)
      }
      messages.unshift({role:'system',content:system})
      const raw = await postAgent(
        JSON.stringify({ provider, model:designer?.model || model, messages, images, modelDesign, effort: usingCodex() ? (designer?.levels && !designer.levels.includes(input.effort) ? designer.levels[0] : input.effort) : undefined }),
        '/agent',
        !!images.length,
      )
      try {
        result = agentJSON(raw)
      } catch {
        result = { reply: raw }
      }
      let evidence
      if(result?.draft && !result.casePlan && !point && (modelDesign || result.execute===true)) {
        const said=[]
        for(let i=entries.length-2;i>=0 && !entries[i].endContext;i--) if(entries[i].role==='user') said.push(englishRequest(entries[i].input?.text ?? entries[i].text))
        evidence={text:said,files:images.length,search:modelDesign && searchesWeb(provider)}
        sourced=sourcedDesign(result.draft,evidence)
        if(!sourced.design) {
          reply.needsSource=true
          reply.text=imported+(sourced.missing==='shape' ? tr('agent.couldNotBuildAShape') : tr('agent.aRealSourceIsNeeded'))
          const nearest=[query,result.draft.name,result.draft.shape].map(v=>promptKinds(String(v || '').toLowerCase())[0]).find(Boolean)
          if(nearest) {
            reply.text+='\n'+tr('agent.theClosestReadyModel',{value:kinds[nearest]})
            reply.create=nearest
          }
          return
        }
        if(sourced.design.source) reply.source=sourced.design.source
        update(designNote(sourced.design,sourced.from))
      }
      if(result?.execute===true) {
        const unchanged=()=>frameVisit===visit && !drag && !gesture && owner===chatOwner && entries===thread() && !dlg.open && (!destination || destination===cur) && state===mogupContext(point) && names===namesStamp() && (!(result.casePlan || result.frame!=null || result.brand) || casesStamp===agentCaseStamp()) && (!editing || imported || active())
        if(!unchanged()) {
          failed=true
          reply.text=tr('agent.theFrameOrTheSelection')
          return
        }
        const frameError=result.casePlan && inEnglish(()=>caseFrameError(result.casePlan))
        if(frameError) {
          const originalCase=result.casePlan
          update(tr('agent.refiningTheFramePlan'))
          const retryMessages=[...messages,{role:'assistant',content:raw},{role:'user',content:'Fix only the JSON of the plan, keep the request and the intent. Error: '+frameError}]
          if(new Blob([JSON.stringify(retryMessages)]).size>127*1024) throw Error(tr('agent.thePlanIsTooLong'))
          const corrected=await postAgent(JSON.stringify({provider,model:designer?.model || model,messages:retryMessages,images:[],modelDesign,effort:usingCodex() ? (designer?.levels && !designer.levels.includes(input.effort) ? designer.levels[0] : input.effort) : undefined}),'/agent',false)
          if(!unchanged()) throw Error(tr('agent.theFrameOrTheSelection'))
          try {result=agentJSON(corrected)} catch {throw Error(tr('agent.couldNotValidateTheFrame'))}
          if(result?.execute!==true || !result.casePlan || caseFrameError(result.casePlan) || !sameCaseIntent(originalCase,result.casePlan)) throw Error(tr('agent.couldNotValidateTheFrame'))
        }
        executing=true
        // The answer follows the person to the frame that the command opened.
        caseExecution=!!result.casePlan || !!result.tools?.some?.(t=>['scene_frame','scene_save_frame','scene_discard_frame','scene_set_board','scene_board_picture','scene_export_board'].includes(t?.name)) || result.frame!==undefined
        const session={active:unchanged,evidence,request:connections[modelIndex].textOnly?null:{provider,model,effort:provider==='codex'?input.effort:undefined}}
        const summary=await agentWorkflow(result,query,media,update,completed,point,session)
        reply.text=(sourced ? designNote(sourced.design,sourced.from)+'\n' : '')+(summary || tr('agent.specifyTheActionAndThe'))+(result.tools?.length && typeof result.later==='string' && result.later.trim() ? '\n'+result.later.trim().slice(0,300) : '')
        if(summary && page==='editor' && (!editing || frame===cur.s || result.create || result.generate)) {
          toast((completed.findLast(text=>text!==tr('agentScene.thisModelCannotSee'))||summary)+' · '+tr('agent.detailsInTheChat'))
        }
        return
      }
      if(imported)result={...result,reply:imported+(result?.reply||'')}
      if(sourced) {
        const {design,from}=sourced
        reply.text=[result.reply,designNote(design,from)].filter(Boolean).join('\n')
        // The person moved on while the agent was looking: leave the model behind a button.
        if(frameVisit!==visit || drag || gesture || state!==mogupContext(point) || !active()) {
          Object.assign(reply,{design,create:design.name})
          return
        }
        update(reply.text)
        executing=true
        addDesign(design)
        createFromPrompt(design.name,[design.id])
        return
      }
      if(modelDesign && (result?.needsSource===true || !result?.create && !result?.patch)) reply.needsSource=true
    }
    if (!point && typeof result?.create === 'string' && result.create.trim()) reply.create = result.create.slice(0, 300)
    const patch = checkedPatch(editing && !reply.create && result?.patch),
      labels = patchLabels()
    reply.text = String(result?.reply || tr('agent.suggestion'))
    if (reply.create) {
      const value = Object.hasOwn(kinds,reply.create) ? kinds[reply.create] : reply.create
      reply.text += '\n' + (reply.needsSource ? tr('agent.theClosestReadyModel',{value}) : value)
    }
    if (Object.keys(patch).length) {
      reply.text +=
        '\n' +
        Object.entries(patch)
          .map(([k, v]) => labels[k] + ' ' + (k === 'tintShadows' || k === 'bendReverse' ? (v ? tr('agent.on') : tr('agent.off')) : k === 'floating' ? (v ? tr('agent.noFloor') : tr('agent.onTheFloor')) : k === 'openParts' ? Object.entries(v).map(part => part.join(' ')).join(', ') : v))
          .join(' · ')
      if (patch.ground || patch.floating !== undefined) reply.text += ' · '+tr('agent.studioBackground')
      Object.assign(reply, { patch, target, frame, stamp, pinned: !!point })
    }
  } catch (error) {
    failed=true
    reply.text = error instanceof TypeError ? tr('agent.couldNotReachTheAgent') : error.message
    // The sign-in ended: the way back stands right under the message.
    if (error.status === 401 && Object.values(accounts).some(a => a.provider === provider)) {
      reply.signIn = provider
      services.providers = services.providers.filter(p => p.id !== provider)
    }
    if (completed.length) {
      reply.text=completed.join(' · ')+'\n'+tr('agent.repeatOnlyTheUnfinishedStep',{text:reply.text})
      if(chatOwner===owner && expanded) conversation(true)
      else toast(reply.text)
      return
    }
    if (!queued && !revision && !owner.draft && !owner.media.length && !owner.preparing && !owner.point && model === connections[modelIndex].model && provider === connections[modelIndex].provider) {
      reply.text += ' '+tr('agent.yourRequestIsBackIn')
      owner.draft = query
      owner.media = media
      owner.point = point
      markDirty()
      if (owner === chatOwner) {
        setDraft(query)
        showAttachments()
        showChatPoint()
      }
    } else {
      reply.retry = { query, media, point }
    }
  } finally {
    reply.waiting = false
    // What the next request says about this answer, while the names it mentions are still here.
    const sent = hideNames(reply.text, media)
    if (sent !== reply.text) reply.sent = sent
    if (entries.queue?.length) {
      const changed = editing && !executing && (current() !== target || JSON.stringify(cur.s) !== stamp)
      if (failed || changed || owner !== chatOwner || entries !== thread()) entries.paused = true
    }
    if(executing && chatOwner!==owner && (!editing || caseExecution || sourced) && (page==='editor' || boardShown()) && connections[modelIndex]?.model===model && connections[modelIndex]?.provider===provider) {
      thread().push({role:'user',text:query},{role:'assistant',text:reply.text,source:reply.source,...(reply.sent && {sent:reply.sent})})
      sendState()
      // The source and the dimensions must be in sight next to the new model.
      if(sourced) conversation(true)
      else $('#toggle').classList.add('unread')
    }
    if (chatOwner === owner && entries === thread()) {
      sendState()
      if (expanded || sourced?.design) conversation(true)
      else if (provider !== 'local') $('#toggle').classList.add('unread')
    }
    if (!failed) runChatQueue(owner, entries)
  }
}
function voiceDialog(idea = false) {
  const owner=chatOwner, scene=cur, field=idea?$('#idea'):$('#question')
  if (!field) return
  window.mogupVoice.open({
    host:idea?field.parentElement:$('#composer'), isIdea:idea, language,
    cloud:!!services.voice, disabled:!!services.privateTrial, focus:()=>field.focus(),
    current:()=>idea ? page==='editor'&&cur===scene&&field.isConnected : chatOwner===owner&&field.isConnected,
    receive:text=>{
      if(!idea){setDraft([owner.draft,text].filter(Boolean).join(' '));return}
      const value=[field.value,text].filter(Boolean).join(' ')
      if(field.maxLength>=0 && value.length>field.maxLength)throw Error(tr('voice.shortenTheDescription'))
      field.value=value;field.dispatchEvent(new Event('input',{bubbles:true}))
    },
  })
}
