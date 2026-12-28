import { execFile } from 'node:child_process'
import '../src/romanize.js'
import { crc32, createInflate } from 'node:zlib'
import { open, lstat, mkdtemp, readFile, readdir, realpath, rm, stat, writeFile } from 'node:fs/promises'
import { homedir, tmpdir } from 'node:os'
import { delimiter, dirname, join, resolve as resolvePath } from 'node:path'

export const codexModel = 'gpt-6.3-astra'
export const promptModel = 'gpt-6.2-sol'
export const imageModel = 'gpt-6-luna'
export const defaultCatalog = {
  [codexModel]: ['low','medium','high','xhigh'],
  [promptModel]: ['low','medium','high','xhigh'],
  [imageModel]: ['low'],
}

// Use only the public model labels and effort levels exposed by this installation.
export async function codexCatalog() {
  try {
    const cache = JSON.parse(await readFile(join(homedir(), '.codex', 'models_cache.json'), 'utf8'))
    const list = cache.models.filter(m => m.visibility === 'list' && /^[a-z0-9._-]+$/i.test(m.slug))
    if (list.length) return Object.fromEntries(list.map(m => [m.slug,
      m.supported_reasoning_levels.map(x => x.effort).filter(x => ['low','medium','high','xhigh','max','ultra','persistent'].includes(x))]))
  } catch {}
  return defaultCatalog
}

// Only run an installed CLI in a fresh directory. Do not inherit API keys or provider overrides.
const env = {
  HOME: homedir(),
  USER: process.env.USER,
  PATH: process.env.PATH,
  TMPDIR: tmpdir(),
  LANG: 'en_US.UTF-8',
  ...(process.platform === 'win32' ? { USERPROFILE: homedir(), SystemRoot: process.env.SystemRoot, TEMP: tmpdir() } : {}),
}

// On Linux these lead "codex login" to the browser. Without them its page does not open. No other command needs them.
const desktop = process.platform === 'linux' ? Object.fromEntries(['DISPLAY', 'WAYLAND_DISPLAY', 'XAUTHORITY', 'XDG_RUNTIME_DIR',
  'XDG_CURRENT_DESKTOP', 'XDG_SESSION_TYPE', 'XDG_DATA_DIRS', 'DBUS_SESSION_BUS_ADDRESS', 'BROWSER']
  .filter(name => process.env[name]).map(name => [name, process.env[name]])) : {}

// Locate the native binary used by the npm launcher. Windows .cmd shims cannot
// be passed to execFile without a shell.
export async function resolveCodexExecutable(platform = process.platform, arch = process.arch, searchPath = env.PATH) {
  const targets = {
    win32: { x64: 'x86_64-pc-windows-msvc', arm64: 'aarch64-pc-windows-msvc' },
    linux: { x64: 'x86_64-unknown-linux-musl', arm64: 'aarch64-unknown-linux-musl' },
    darwin: { x64: 'x86_64-apple-darwin', arm64: 'aarch64-apple-darwin' },
  }
  const target = targets[platform]?.[arch]
  async function isFile(path) {
    try { return (await stat(path)).isFile() } catch { return false }
  }
  const extra = platform === 'win32'
    ? [process.env.LOCALAPPDATA && join(process.env.LOCALAPPDATA, 'Programs', 'OpenAI', 'Codex', 'bin'),
      process.env.APPDATA && join(process.env.APPDATA, 'npm')]
    : [join(homedir(), '.local', 'bin'), join(homedir(), '.npm-global', 'bin'), '/usr/local/bin', '/usr/bin',
      // Homebrew and the ChatGPT app. The PATH of an app opened from Finder has neither.
      ...(platform === 'darwin' ? ['/opt/homebrew/bin', '/Applications/ChatGPT.app/Contents/Resources/codex-cli/bin'] : [])]
  const entries = [...(searchPath || '').split(platform === 'win32' ? ';' : delimiter), ...extra].filter(Boolean)
  for (const entry of new Set(entries)) {
    const dir = entry.trim().replace(/^"|"$/g, '')
    if (!dir) continue
    const prefix = resolvePath(dir)
    const direct = join(prefix, platform === 'win32' ? 'codex.exe' : 'codex')
    if (platform === 'win32' && await isFile(direct)) return direct
    const shim = join(prefix, 'codex')
    if (!(await isFile(shim)) && !(await isFile(join(prefix, 'codex.cmd')))) continue
    const roots = [
      join(prefix, 'node_modules', '@openai', 'codex'),
      join(prefix, '..', 'lib', 'node_modules', '@openai', 'codex'),
      join(prefix, '..', '@openai', 'codex'),
    ]
    let canonicalShim
    try { canonicalShim = await realpath(shim) } catch {}
    if (canonicalShim?.endsWith(join('bin', 'codex.js'))) roots.unshift(dirname(dirname(canonicalShim)))
    for (const root of roots) {
      if (!target) break
      let canonical
      try { canonical = await realpath(root) } catch { continue }
      const modules = dirname(dirname(canonical))
      const platformPackage = '@openai/codex-' + platform + '-' + arch
      for (const vendor of [
        join(canonical, 'node_modules', platformPackage, 'vendor'),
        join(modules, platformPackage, 'vendor'),
        join(canonical, 'vendor'),
      ]) {
        const binary = join(vendor, target, 'bin', platform === 'win32' ? 'codex.exe' : 'codex')
        if (await isFile(binary)) return binary
      }
    }
    if (platform !== 'win32' && await isFile(direct) && !canonicalShim?.endsWith(join('bin', 'codex.js'))) return direct
  }
  throw Object.assign(Error('Codex executable not found'), { code: 'ENOENT' })
}

function run(cwd, args, input = '', timeout = 300000, signal, extra) {
  return resolveCodexExecutable().then(executable => new Promise((resolve, reject) => {
    const child = execFile(
      executable,
      args,
      { env: { ...env, ...extra }, cwd, timeout, maxBuffer: 2 ** 20, signal },
      (error, stdout, stderr) =>
        error
          ? reject(Object.assign(error, { output: stdout + stderr }))
          : resolve(input ? stdout : stdout + stderr),
    )
    // Codex may exit before it reads the prompt (EPIPE). Its exit code and output say why.
    child.stdin.on('error', () => {})
    child.stdin.end(input)
  }))
}

// Older versions of both programs take the words of a status command for a request or start a sign-in.
// So the version comes first, each time: the person may update the program while Mogup is open.
export function atLeast(version, minimum) {
  const i = minimum.findIndex((part, n) => Number(version?.[n + 1]) !== part)
  return Boolean(version) && (i < 0 || Number(version[i + 1]) > minimum[i])
}
// The first version with "codex login status".
const minimum = [0, 11, 0]
// A busy computer needs up to a minute for the shortest answer.
const checkTimeout = 60000

export async function loginState(cwd = tmpdir(), wait = checkTimeout) {
  try {
    // The oldest versions print the number alone.
    const version = /^(codex-cli )?(\d+)\.(\d+)\.(\d+)/m.exec(await run(cwd, ['--version'], '', wait))
    if (version && !atLeast(version.slice(1), minimum)) return 'outdated'
    // No clear answer does not mean an old version.
    if (!version?.[1]) return 'error'
    const status = await run(cwd, ['login', 'status'], '', wait)
    if (/not logged in/i.test(status)) return 'signedOut'
    return /Logged in using ChatGPT/i.test(status) ? 'ready' : 'other'
  } catch (e) {
    if (e.code === 'ENOENT') return 'unavailable'
    return /not logged in/i.test(e.output) ? 'signedOut' : 'error'
  }
}

// again: Codex still says it is signed in, but ChatGPT refused the sign-in.
export async function loginCodex({ signal, again } = {}) {
  // Do not replace an existing API login.
  const state = await loginState()
  if (state === 'unavailable') throw Error('Codex CLI is unavailable.')
  if (state === 'outdated') throw Error('Codex CLI is too old.')
  if (state === 'error') throw Error('Could not check the Codex sign-in.')
  if (state === 'signedOut' || (state === 'ready' && again)) await run(tmpdir(), ['login'], '', 300000, signal, desktop)
  // A check that did not finish is no refusal: the first request shows the truth.
  if (!['ready', 'error'].includes(await loginState())) throw Error('Could not sign in with ChatGPT.')
}

// When a used up limit opens again: “3pm”, “Mon 12:00am”, “Dec 27, 8:38 AM”. Only a time in this form leaves the output of a program.
export const resetTime = text => /\b(?:resets|try again)(?: at)? ((?:(?:mon|tue|wed|thu|fri|sat|sun) |[a-z]{3} \d{1,2}(?:st|nd|rd|th)?,?(?: \d{4},?)?(?: at)? )?\d{1,2}(?::\d\d)? ?[ap]m)\b/i.exec(text)?.[1]

// Report only known conditions to the editor. Never send provider logs or paths.
function cliFailure(message, fallback) {
  // The model refuses in the language of the request, so Russian messages are recognized as well.
  const text = romanize(message)
  const code =
    /unexpected argument|unrecognized (?:option|argument)|unknown (?:option|argument|feature)|invalid (?:option|argument)|wasn't expected|was not expected/i.test(message) ? 'CLI_COMPAT' :
    /usage.limit|rate.limit|quota.exceeded|insufficient_quota|out of credits|too many requests/i.test(message) || /LIMIT (?:ZAPROSOV|PODPISKI)/.test(text) ? 'LIMIT' :
    /not logged in|unauthorized|authentication.failed|please log in|refresh.token/i.test(message) ? 'LOGIN' :
    /moderation|safety policy|content[_ ]policy|safety.block|\brefusal\b|request (?:was )?refused|I refuse|(?:can(?:not|['’]t)|unable to) (?:help|assist|comply|fulfi[l]+|generate|create|provide)/i.test(message) || /NE MOGU (?:POMOCH|VYPOLNIT|SOZDAT|SGENERIROVAT)|POLITIK[AIU] (?:BEZOPASNOSTI|KONTENTA)|NARUSHAET PRAVIL/.test(text) ? 'DECLINED' :
    /forbidden|not available|not supported|unsupported.model|access.denied|do not have access/i.test(message) || /NET DOSTUPA|NEDOSTUP[NE]/.test(text) ? 'ACCESS' :
    /connection refused|ECONNREFUSED|failed to connect|network is unreachable|ENOTFOUND|EAI_AGAIN/i.test(message) ? 'CONNECT' : fallback
  return Object.assign(Error('Codex request failed'),{code,...(code==='LIMIT' && {until:resetTime(message)})})
}

async function subagentFlags(cwd) {
  let help
  try { help = await run(cwd, ['exec', '--help'], '', checkTimeout) }
  catch (error) { throw Object.assign(Error('Codex CLI compatibility check failed'), { code: error.killed ? 'CHECK' : 'CLI_COMPAT' }) }
  if (!/--disable\b/.test(help)) throw Object.assign(Error('Codex CLI lacks feature controls'), { code: 'CLI_COMPAT' })
  // The v2 feature takes precedence over the default subagent preference.
  return [...(/--no-subagents\b/.test(help) ? ['--no-subagents'] : []),
    '--disable', 'multi_agent', '--disable', 'multi_agent_v2']
}

// Validate the PNG container before it reaches the browser, including partial
// writes that already contain an end marker but have incomplete image data.
export async function completePng(png) {
  if (png.subarray(0,8).toString('hex') !== '89504e470d0a1a0a') return false
  const data = []
  for (let i = 8; i + 12 <= png.length;) {
    const n = png.readUInt32BE(i), end = i + 8 + n
    if (end + 4 > png.length || crc32(png.subarray(i+4,end)) !== png.readUInt32BE(end)) return false
    const type = png.toString('latin1', i+4, i+8)
    if (i === 8 && (type !== 'IHDR' || n !== 13 || !png.readUInt32BE(16) || !png.readUInt32BE(20))) return false
    if (type === 'IDAT' && n) data.push(png.subarray(i+8,end))
    if (type === 'IEND') {
      if (!data.length || n || end + 4 !== png.length) return false
      const pixels = png.readUInt32BE(16) * png.readUInt32BE(20)
      if (pixels > 16777216) return false
      try {
        const stream = createInflate()
        for (const chunk of data) stream.write(chunk)
        stream.end()
        let size = 0
        for await (const bytes of stream) {
          size += bytes.length
          if (size > 96 * 1024 ** 2) return false
        }
        return size > 0
      } catch { return false }
    }
    i = end + 4
  }
  return false
}

export async function turnImage(events, root, startedAt) {
  // exec --ephemeral starts one new thread. CLI 0.177.3 can omit the image
  // item entirely. A successful turn and its own fresh PNG are both required.
  const threads = events.filter(e => e.type === 'thread.started')
  const id = threads[0]?.thread_id
  const reason = list => cliFailure(list.map(e => e.error?.message || e.message || e.item?.error?.message || e.item?.text || '').join(' '), 'INCOMPLETE')
  // An error event is not the end: Codex may go on, complete the turn and leave a paid image.
  // It only gives the reason when there is no image.
  const failure = reason(events), rest = events.filter(e => e.type !== 'error')
  if (reason(rest).code !== 'INCOMPLETE' || threads.length !== 1 || typeof id !== 'string' ||
      !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(id) || !Number.isFinite(startedAt) ||
      events.at(-1)?.type !== 'turn.completed' || events.filter(e => e.type === 'turn.completed').length !== 1 ||
      rest.some(e => e.type === 'turn.failed' || e.error || e.item?.error ||
        e.item?.status === 'failed' || e.item?.type === 'refusal')) throw failure

  // Never use an agent-supplied filename or search other threads. Wait for
  // the local write, without making a second image request.
  const dir = join(root, id)
  let problem = 'EMPTY_IMAGE'
  for (const delay of [0,200,650,1300]) {
    if (delay) await new Promise(resolve => setTimeout(resolve,delay))
    try {
      if (!(await lstat(root)).isDirectory() || !(await lstat(dir)).isDirectory()) break
      for (const name of await readdir(dir)) {
        if (!/^[a-z0-9_-]+\.png$/i.test(name)) continue
        const file = join(dir,name), info = await lstat(file)
        if (!info.isFile() || info.nlink !== 1 || info.mtimeMs < startedAt) continue
        problem = 'IMAGE_FORMAT'
        if (info.size < 57 || info.size > 25e6) continue
        const handle = await open(file,'r')
        try {
          const current = await handle.stat()
          if (!current.isFile() || current.ino !== info.ino || current.dev !== info.dev || current.size !== info.size) continue
          const png = await handle.readFile()
          if (png.length === info.size && await completePng(png)) return png
        } finally {
          await handle.close()
        }
      }
    } catch (error) {
      if (error.code !== 'ENOENT') problem = 'IMAGE_READ'
    }
  }
  throw rest.length < events.length ? failure : cliFailure('',problem)
}

export async function codexRequest(prompt, image = false, images = [], effort = 'high', research = false, model = codexModel) {
  const cwd = await mkdtemp(join(tmpdir(), 'mogup-cli-'))
  try {
    const state = await loginState(cwd)
    if (state === 'unavailable') throw Error('Codex CLI is unavailable.')
    if (state === 'outdated') throw cliFailure('','CLI_COMPAT')
    if (state === 'error') throw cliFailure('','CHECK')
    if (state !== 'ready') throw cliFailure('','LOGIN')
    const subagents = await subagentFlags(cwd)
    const args = [
      'exec',
      '--ignore-user-config',
      ...subagents,
      '--skip-git-repo-check',
      '--ephemeral',
      '--sandbox',
      'read-only',
      '-c',
      'forced_login_method="chatgpt"',
      '-c',
      'approval_policy="never"',
      '-c',
      research && !image ? 'web_search="live"' : 'web_search="disabled"',
      '--disable',
      'apps',
      '--disable',
      'plugins',
      '--disable',
      'shell_tool',
      '--disable',
      'unified_exec',
      '--disable',
      'view_image',
      '-m',
      model,
      '-c',
      'model_reasoning_effort=' + JSON.stringify(effort),
      '--json',
    ]
    if (!image) args.push('--disable', 'image_generation')
    for (const [i, data] of images.entries()) {
      const path = join(cwd, i + '.jpg')
      await writeFile(path, data, { flag: 'wx', mode: 0o600 })
      args.push('--image', path)
    }
    let output
    const startedAt = Date.now()
    try {
      output=await run(cwd,[...args,'-'],prompt,image ? 480000 : 300000)
    } catch (error) {
      throw cliFailure(error.output || '',error.killed?'TIMEOUT':'FAILED')
    }
    let events
    try { events=output.trim().split('\n').map(line=>JSON.parse(line)) }
    catch { throw cliFailure('', 'INCOMPLETE') }
    if (image) return await turnImage(events,join(env.HOME,'.codex','generated_images'),startedAt)
    if (events.at(-1)?.type!=='turn.completed') throw cliFailure(output,'INCOMPLETE')
    return events.findLast(e=>e.type==='item.completed' && e.item?.type==='agent_message')?.item.text
  } finally {
    await rm(cwd, { recursive: true, force: true })
  }
}
