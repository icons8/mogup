// MiniMax by subscription, through its official CLI (npm package mmx-cli).
// The user installs it and signs in with "mmx auth login". Mogup only starts it
// and never reads its sign-in or passes keys from the environment.
import { spawn } from 'node:child_process'
import { access, lstat, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import { homedir, tmpdir } from 'node:os'
import { delimiter, dirname, join } from 'node:path'
import { checkedPng, imageFailure, imageTimeout, logRevisedPrompt, wholeRatio } from './image-providers.mjs'
import { sceneCLIs } from './scene-cli.mjs'

const model = 'MiniMax-H3-Image'
const maxOutput = 1024 * 1024
// The prompt is a command line argument, Windows allows 32767 characters in total.
const maxPrompt = 24000

const searchDirs = env => [...(env.PATH || env.Path || '').split(delimiter).filter(Boolean),
  ...(process.platform === 'win32' ? [env.APPDATA && join(env.APPDATA, 'npm')]
    : [join(homedir(), '.local/bin'), join(homedir(), '.npm-global/bin'), '/opt/homebrew/bin', '/usr/local/bin', '/usr/bin'])].filter(Boolean)

// The script itself, not its .cmd wrapper: a wrapper would need a shell.
async function findScript(dirs) {
  for (const dir of dirs) {
    const wrapper = join(dir, process.platform === 'win32' ? 'mmx.cmd' : 'mmx')
    try { await access(wrapper) } catch { continue }
    const link = await realpath(wrapper).catch(() => '')
    for (const file of [link.endsWith('.mjs') && link, join(dir, 'node_modules/mmx-cli/dist/mmx.mjs'),
      join(dir, '../mmx-cli/dist/mmx.mjs'), join(dir, '../lib/node_modules/mmx-cli/dist/mmx.mjs')]) {
      if (file && await access(file).then(() => true, () => false)) return file
    }
  }
  throw imageFailure('NOT_INSTALLED')
}

const exitCodes = { 3: 'LOGIN', 4: 'LIMIT', 5: 'TIMEOUT', 6: 'INCOMPLETE', 10: 'DECLINED' }
function exitFailure(code, text) {
  if (/\b2068\b/.test(text)) return 'ACCESS' // The plan does not include the model.
  if (/\b1027\b/.test(text)) return 'DECLINED'
  if (code === 6 && /ENOTFOUND|EAI_AGAIN|ECONNREFUSED/.test(text)) return 'CONNECT'
  return exitCodes[code] || 'FAILED'
}

async function run(env, args, { cwd, input = '', timeout, signal }) {
  const dirs = searchDirs(env), script = await findScript(dirs)
  const clean = { HOME: env.HOME || homedir(), USERPROFILE: env.USERPROFILE, PATH: [...dirs, dirname(process.execPath)].join(delimiter),
    SystemRoot: env.SystemRoot, WINDIR: env.WINDIR, TEMP: env.TEMP, TMP: env.TMP, TMPDIR: env.TMPDIR, LANG: env.LANG }
  for (const key of Object.keys(clean)) if (clean[key] == null) delete clean[key]
  signal?.throwIfAborted()
  return new Promise((resolve, reject) => {
    // Inside the desktop app execPath is Electron, so take the node that installed the CLI.
    const child = spawn(process.versions.electron ? 'node' : process.execPath, [script, ...args],
      { cwd, env: clean, shell: false, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] })
    const out = [], errors = []
    let bytes = 0, stopped
    const stop = code => { stopped ??= code; child.kill() }
    const timer = setTimeout(stop, timeout, 'TIMEOUT')
    const cancel = () => stop('INCOMPLETE')
    signal?.addEventListener('abort', cancel, { once: true })
    const collect = list => chunk => { bytes += chunk.length; if (bytes > maxOutput) stop('FAILED'); else list.push(chunk) }
    child.stdout.on('data', collect(out))
    child.stderr.on('data', collect(errors))
    child.stdin.on('error', () => {})
    const done = () => { clearTimeout(timer); signal?.removeEventListener('abort', cancel) }
    child.on('error', () => { done(); reject(imageFailure('NOT_INSTALLED')) })
    child.on('close', code => {
      done()
      const text = Buffer.concat(out).toString('utf8')
      if (stopped) return reject(imageFailure(stopped))
      // Killed from outside: the request had already left.
      if (code === null) return reject(imageFailure('INCOMPLETE'))
      if (code) return reject(imageFailure(exitFailure(code, text + Buffer.concat(errors).toString('utf8'))))
      try { resolve(JSON.parse(text)) } catch { reject(imageFailure('FAILED')) }
    })
    child.stdin.end(input)
  })
}

async function inTempDir(work) {
  const cwd = await mkdtemp(join(tmpdir(), 'mogup-mmx-'))
  try { return await work(cwd) } finally { await rm(cwd, { recursive: true, force: true, maxRetries: 3 }) }
}

const global = ['--non-interactive', '--output', 'json']

export function mmxProfile(env = process.env, { timeout = imageTimeout, chatTimeout = 120000 } = {}) {
  const signInHint = 'Install it with "npm install -g mmx-cli", then run "mmx auth login" in a terminal.'
  return {
    id: 'mmx-minimax', name: 'MiniMax', signInHint, models: ['MiniMax-M4', 'MiniMax-M3.1-Flash', 'MiniMax-M3'],
    ask: (chatModel, messages) => inTempDir(async cwd => {
      // The CLI keeps only the last system message, so send one.
      const system = messages.filter(m => m.role === 'system').map(m => m.content).join('\n\n')
      const input = JSON.stringify([...(system ? [{ role: 'system', content: system }] : []), ...messages.filter(m => m.role !== 'system')])
      const reply = await run(env, ['text', 'chat', '--model', chatModel, '--messages-file', '-', '--max-tokens', '16000', ...global], { cwd, input, timeout: chatTimeout })
      if (reply.stop_reason === 'max_tokens' || !Array.isArray(reply.content)) throw imageFailure('FAILED')
      return reply.content.filter(part => part?.type === 'text').map(part => part.text).join('')
    }),
    image: {
      name: 'MiniMax', family: 'minimax', model, transparent: false, imageGeneration: true, editsFrame: true, paid: false, signInHint,
      generate: ({ prompt, images = [], format, signal }) => inTempDir(async cwd => {
        if (prompt.length > maxPrompt) throw imageFailure('TOO_LONG')
        const files = images.map((_, i) => join(cwd, 'image-' + (i + 1) + '.jpg')), out = join(cwd, 'result.png')
        await Promise.all(files.map((file, i) => writeFile(file, images[i])))
        const reply = await run(env, ['image', 'generate', '--model', model, '--prompt=' + prompt, ...files.flatMap(file => ['--image', file]),
          '--aspect-ratio', wholeRatio(format), '--area', '2K', '--output-format', 'png', '--n', '1', '--out', out,
          '--timeout', String(Math.ceil(imageTimeout / 1000)), '--quiet', ...global], { cwd, timeout, signal })
        logRevisedPrompt('MiniMax', reply.revised_prompts?.[0])
        // Only the file we asked for counts, never a path named in the reply.
        const info = await lstat(out).catch(() => null)
        if (!info?.isFile()) throw imageFailure('EMPTY_IMAGE')
        if (info.size > 25e6) throw imageFailure('IMAGE_SIZE')
        return checkedPng(await readFile(out))
      }),
    },
  }
}

// Everything the user can attach by its own sign-in.
export const connectorProfiles = (env = process.env, options) => [...sceneCLIs(env, options), mmxProfile(env)]
