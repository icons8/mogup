import { crc32 } from 'node:zlib'
import test from 'node:test'
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { chmod, mkdir, mkdtemp, realpath, rm, symlink, utimes, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { resolveCodexExecutable } from '../../server/codex.mjs'

const execute = promisify(execFile)
async function fixture(t) {
  const dir = await mkdtemp(join(tmpdir(), 'mogup-codex-test-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  return realpath(dir)
}
async function put(path, content = '') {
  await mkdir(dirname(path), { recursive: true })
  await writeFile(path, content)
}

for (const layout of ['nested', 'hoisted', 'legacy']) {
  test('Windows npm-only PATH resolves ' + layout + ' native executable', async t => {
    const dir = await fixture(t)
    await put(join(dir, 'codex.cmd'))
    await put(join(dir, 'codex'))
    const root = join(dir, 'node_modules', '@openai', 'codex')
    const vendor = layout === 'nested' ? join(root, 'node_modules', '@openai', 'codex-win32-x64', 'vendor')
      : layout === 'hoisted' ? join(dir, 'node_modules', '@openai', 'codex-win32-x64', 'vendor')
      : join(root, 'vendor')
    await mkdir(root, { recursive: true })
    const binary = join(vendor, 'x86_64-pc-windows-msvc', 'bin', 'codex.exe')
    await put(binary)
    assert.equal(await resolveCodexExecutable('win32', 'x64', dir), binary)
  })
}

test('Linux npm symlink resolves the native platform package', { skip: process.platform === 'win32' }, async t => {
  const dir = await fixture(t)
  const bin = join(dir, 'bin')
  const root = join(dir, 'lib', 'node_modules', '@openai', 'codex')
  const launcher = join(root, 'bin', 'codex.js')
  await put(launcher)
  await mkdir(bin)
  await symlink(launcher, join(bin, 'codex'))
  const binary = join(dir, 'lib', 'node_modules', '@openai', 'codex-linux-x64', 'vendor',
    'x86_64-unknown-linux-musl', 'bin', 'codex')
  await put(binary)
  assert.equal(await resolveCodexExecutable('linux', 'x64', bin), binary)
})

test('Windows status, explicit login and request use the same native binary', { skip: process.platform === 'win32' }, async t => {
  const dir = await fixture(t)
  await put(join(dir, 'codex.cmd'))
  await put(join(dir, 'codex'))
  const binary = join(dir, 'node_modules', '@openai', 'codex-win32-x64', 'vendor',
    'x86_64-pc-windows-msvc', 'bin', 'codex.exe')
  await mkdir(join(dir, 'node_modules', '@openai', 'codex'), { recursive: true })
  const signedIn = join(dir, 'signed-in')
  const log = join(dir, 'calls')
  await put(binary, `#!/bin/sh
printf '%s\\n' "$1" >> "${log}"
case "$1" in
  --version) echo 'codex-cli 0.11.0' ;;
  login)
    if [ "$2" = status ]; then
      if [ -f "${signedIn}" ]; then echo 'Logged in using ChatGPT'; else echo 'Not logged in' >&2; exit 1; fi
    else
      : > "${signedIn}"
    fi ;;
  exec)
    if [ "$2" = --help ]; then echo '      --disable <FEATURE>'; exit 0; fi
    printf '%s\\n' '{"type":"item.completed","item":{"type":"agent_message","text":"mock reply"}}' '{"type":"turn.completed"}' ;;
esac
`)
  await chmod(binary, 0o755)
  const url = pathToFileURL(join(import.meta.dirname, '../..', 'server/codex.mjs')).href
  const serverUrl = pathToFileURL(join(import.meta.dirname, '../..', 'server.mjs')).href
  const code = `
    Object.defineProperty(process, 'platform', {value:'win32'})
    Object.defineProperty(process, 'arch', {value:'x64'})
    const m = await import(${JSON.stringify(url)})
    if (await m.loginState() !== 'signedOut') throw Error('expected signedOut')
    await m.loginCodex()
    if (await m.loginState() !== 'ready') throw Error('expected ready')
    if (await m.codexRequest('test') !== 'mock reply') throw Error('unexpected reply')
    const { studioServer } = await import(${JSON.stringify(serverUrl)})
    const { rename, unlink } = await import('node:fs/promises')
    const { once } = await import('node:events')
    const server = studioServer({}, fetch, m.codexRequest, {state: 'ready', login: m.loginCodex})
    server.listen(0, '127.0.0.1')
    await once(server, 'listening')
    const url = 'http://127.0.0.1:' + server.address().port + '/agent'
    async function state() { return (await fetch(url)).json() }
    try {
      await rename(${JSON.stringify(binary)}, ${JSON.stringify(binary + '.disabled')})
      const missing = await state()
      if (missing.codex !== 'unavailable' || missing.providers.length) throw Error('expected missing')
      await rename(${JSON.stringify(binary + '.disabled')}, ${JSON.stringify(binary)})
      const ready = await state()
      if (ready.codex !== 'ready' || !ready.providers.some(p => p.id === 'codex')) throw Error('expected restored')
      await unlink(${JSON.stringify(signedIn)})
      const signedOut = await state()
      if (signedOut.codex !== 'signedOut' || signedOut.providers.length) throw Error('expected signed out')
    } finally { await new Promise(resolve => server.close(resolve)) }
  `
  await execute(process.execPath, ['--input-type=module', '-e', code], {
    env: { ...process.env, PATH: dir, APPDATA: '', TEMP: dir, TMP: dir },
  })
  const { readFile } = await import('node:fs/promises')
  assert.deepEqual((await readFile(log, 'utf8')).trim().split('\n').filter(word => word !== '--version'), ['login', 'login', 'login', 'login', 'login', 'login', 'exec', 'exec', 'login', 'login'])
})

test('an old or unclear Codex gets nothing but --version', { skip: process.platform === 'win32' }, async t => {
  const dir = await fixture(t), log = join(dir, 'calls'), says = join(dir, 'says'), codex = join(dir, 'codex')
  await put(codex, `#!/bin/sh
printf '%s\\n' "$*" >> "${log}"
if [ "$1" = --version ]; then
  case "$(cat "${says}")" in hangs) exec sleep 30;; fails) echo 'codex-cli 0.10.0'; exit 3;; esac
  cat "${says}"
else echo 'Logged in using ChatGPT'; fi
`)
  await chmod(codex, 0o755)
  const code = `
    const { writeFile } = await import('node:fs/promises')
    const m = await import(${JSON.stringify(pathToFileURL(join(import.meta.dirname, '../..', 'server/codex.mjs')).href)})
    for (const [version, state] of [['0.1.2505172129', 'outdated'], ['codex-cli 0.10.0', 'outdated'], ['', 'error'], ['0.178.0', 'error'], ['fails', 'error'], ['hangs', 'error'], ['codex-cli 0.11.0', 'ready'], ['codex-cli 0.178.0-alpha.3', 'ready']]) {
      await writeFile(${JSON.stringify(says)}, version)
      const got = await m.loginState(undefined, version === 'hangs' ? 1000 : undefined)
      if (got !== state) throw Error(version + ': ' + got)
      if (state === 'ready' || version === 'hangs') continue
      await m.loginCodex().then(() => { throw Error('signed in') }, e => { if (!(state === 'outdated' ? /too old/ : /Could not check/).test(e.message)) throw e })
      await m.codexRequest('test').then(() => { throw Error('answered') }, e => { if (e.code !== (state === 'outdated' ? 'CLI_COMPAT' : 'CHECK')) throw e })
    }
  `
  await execute(process.execPath, ['--input-type=module', '-e', code], { env: { ...process.env, PATH: dir + ':/usr/bin:/bin', TMPDIR: dir } })
  const { readFile } = await import('node:fs/promises')
  assert.deepEqual((await readFile(log, 'utf8')).trim().split('\n').filter(call => call !== '--version'), ['login status', 'login status'])
})

test('on Linux only the sign-in of Codex gets the desktop, and no command gets a key', { skip: process.platform === 'win32' }, async t => {
  const dir = await fixture(t), log = join(dir, 'calls'), codex = join(dir, 'codex')
  await put(codex, `#!/bin/sh
{ echo "# $*"; env; } >> "${log}"
if [ "$1" = --version ]; then echo 'codex-cli 0.178.0'
elif [ "$2" = status ]; then echo 'Not logged in'; exit 1; fi
`)
  await chmod(codex, 0o755)
  const desktop = { DISPLAY: ':7', WAYLAND_DISPLAY: 'wayland-7', XAUTHORITY: '/run/x', XDG_RUNTIME_DIR: '/run/user/7', XDG_CURRENT_DESKTOP: 'GNOME',
    XDG_SESSION_TYPE: 'wayland', XDG_DATA_DIRS: '/usr/share', DBUS_SESSION_BUS_ADDRESS: 'unix:path=/run/bus', BROWSER: 'firefox' }
  const code = platform => `
    Object.defineProperty(process, 'platform', { value: '${platform}' })
    const m = await import(${JSON.stringify(pathToFileURL(join(import.meta.dirname, '../..', 'server/codex.mjs')).href)})
    await m.loginCodex().then(() => { throw Error('signed in') }, e => { if (!/Could not sign in/.test(e.message)) throw e })
  `
  const { readFile } = await import('node:fs/promises')
  for (const platform of ['linux', 'darwin']) {
    await put(log, '')
    await execute(process.execPath, ['--input-type=module', '-e', code(platform)], { env: { PATH: dir + ':/usr/bin:/bin', HOME: dir, TMPDIR: dir, ...desktop,
      OPENAI_API_KEY: 'secret', CODEX_API_KEY: 'secret', OPENAI_BASE_URL: 'secret', XDG_CONFIG_HOME: 'other' } })
    const calls = (await readFile(log, 'utf8')).split(/^# /m).slice(1).map(text => {
      const [words, ...lines] = text.trim().split('\n')
      return [words, lines.filter(line => /^(DISPLAY|WAYLAND_|XAUTH|XDG_|DBUS_|BROWSER|OPENAI_|CODEX_)/.test(line)).sort()]
    })
    const none = [['--version', []], ['login status', []]]
    assert.deepEqual(calls, [...none, ['login', platform === 'linux' ? Object.entries(desktop).map(pair => pair.join('=')).sort() : []], ...none])
  }
})

test('a slow Codex does not hold the editor and stays connected when a check fails', { skip: process.platform === 'win32' }, async t => {
  const dir = await fixture(t), log = join(dir, 'calls'), mode = join(dir, 'mode'), codex = join(dir, 'codex')
  await put(codex, `#!/bin/sh
printf '%s\\n' "$*" >> "${log}"
if [ "$1" = --version ]; then echo 'codex-cli 0.178.0'
else case "$(cat "${mode}")" in
  slow) sleep 6; echo 'Logged in using ChatGPT';;
  fails) echo 'busy'; exit 3;;
  *) echo 'Not logged in'; exit 1;;
esac; fi
`)
  await chmod(codex, 0o755)
  const { readFile } = await import('node:fs/promises')
  await put(mode, 'slow')
  const url = name => JSON.stringify(pathToFileURL(join(import.meta.dirname, '../..', name)).href)
  const code = `
    const { writeFile, readFile } = await import('node:fs/promises')
    const { deepEqual, equal } = (await import('node:assert')).strict
    const { codexRequest, loginCodex } = await import(${url('server/codex.mjs')})
    const { studioServer } = await import(${url('server.mjs')})
    const server = studioServer({}, fetch, codexRequest, { login: loginCodex }).listen(0, '127.0.0.1')
    await new Promise(done => server.once('listening', done))
    const origin = 'http://127.0.0.1:' + server.address().port
    const get = async () => (await fetch(origin + '/agent')).json()
    const settled = async () => { for (;;) { const reply = await get(); if (!reply.checking) return reply; await new Promise(done => setTimeout(done, 200)) } }
    const started = Date.now()
    for (const reply of await Promise.all([get(), get()])) deepEqual([reply.checking, reply.accounts.gpt, reply.providers], [true, 'checking', []])
    if (Date.now() - started > 5500) throw Error('the answer waited for Codex')
    const start = await settled()
    // No model was asked, so the sign-in is only what Codex says.
    deepEqual([start.providers[0].id, start.unproven], ['codex', ['codex']])
    deepEqual((await readFile(${JSON.stringify(log)}, 'utf8')).trim().split('\\n'), ['--version', 'login status'])
    // A new check of a connected Codex does not take it away, neither while it runs nor when it fails.
    const again = await get()
    deepEqual([again.checking, again.accounts, again.codex, again.providers.length], [true, undefined, 'ready', 1])
    await settled()
    await writeFile(${JSON.stringify(mode)}, 'fails')
    const failed = await settled()
    deepEqual([failed.codex, failed.providers.length], ['ready', 1])
    const refused = await fetch(origin + '/connections', { method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json' }, body: '{"profile":"codex"}' })
    equal(refused.status, 503)
    equal((await refused.json()).error, 'Could not check Codex. Try again.')
    equal((await get()).codex, 'ready')
    await writeFile(${JSON.stringify(mode)}, 'out')
    const out = await settled()
    deepEqual([out.codex, out.providers], ['signedOut', []])
    server.close()
  `
  await execute(process.execPath, ['--input-type=module', '-e', code], { env: { ...process.env, PATH: dir + ':/usr/bin:/bin', TMPDIR: dir } })
  assert.ok((await readFile(log, 'utf8')).split('\n').every(call => ['', '--version', 'login status'].includes(call)))
})

test('image result belongs to one successful thread, with or without image item', async t => {
  const {turnImage} = await import('../../server/codex.mjs')
  const dir = await fixture(t), id = '12345678-1234-1234-1234-123456789012'
  const start = {type:'thread.started',thread_id:id}, done = {type:'turn.completed'}
  const events = [start,done]
  const since = Date.now()
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR4nGP4/x8AAwAB//wl3FEAAAAASUVORK5CYII=','base64')
  const file = join(dir,id,'exec-output.png')
  await put(file,png.subarray(0,50))
  const read = turnImage(events,dir,since)
  await new Promise(resolve => setTimeout(resolve,40))
  await put(file,png)
  assert.deepEqual(await read,png)
  assert.deepEqual(await turnImage([start,{type:'item.completed',item:{type:'image_generation_call'}},done],dir,since),png)
  for (const [message,code] of [['connection refused','CONNECT'],['ECONNREFUSED','CONNECT'],["I cannot help with that request.",'DECLINED'],['usage limit reached','LIMIT'],['content_policy_violation','DECLINED'],['Please log in','LOGIN'],['model is not supported','ACCESS']]) {
    const error = {type:'error',message}
    assert.deepEqual(await turnImage([start,error,done],dir,since),png)
    for (const log of [[start,error], [start,error,{type:'turn.failed'}], [start,error,{type:'turn.failed'},done]])
      await assert.rejects(turnImage(log,dir,since),{code})
    await assert.rejects(turnImage([start,error,done],join(dir,'missing'),since),{code})
  }
  for (const log of [[start], [start,{type:'turn.failed'},done], [start,{type:'error'}],
      [start,start,done], [{...start,thread_id:'../'+id},done], [start,done,done]]) {
    await assert.rejects(turnImage(log,dir,since),{code:'INCOMPLETE'})
  }
  await assert.rejects(turnImage([start,{type:'item.completed',item:{type:'agent_message',text:'I cannot generate that.'}},done],dir,since),{code:'DECLINED'})

  const other = await fixture(t)
  await put(join(other,id,'old.png'),png)
  await utimes(join(other,id,'old.png'),1,1)
  await put(join(other,'foreign','new.png'),png)
  if (process.platform !== 'win32') await symlink(file,join(other,id,'link.png'))
  const partial = await fixture(t)
  await put(join(partial,id,'partial.png'),png.subarray(0,-8))
  const corrupt = Buffer.from(png)
  corrupt[42] ^= 1
  await put(join(partial,id,'corrupt.png'),corrupt)
  corrupt[41] = 0
  const end = 41 + corrupt.readUInt32BE(33)
  corrupt.writeUInt32BE(crc32(corrupt.subarray(37,end)),end)
  await put(join(partial,id,'deflate.png'),corrupt)
  await Promise.all([
    assert.rejects(turnImage(events,other,since),{code:'EMPTY_IMAGE'}),
    assert.rejects(turnImage(events,partial,since),{code:'IMAGE_FORMAT'}),
    assert.rejects(turnImage(events,join(dir,'missing'),since),{code:'EMPTY_IMAGE'}),
  ])
})

test('an error before a completed turn does not lose the image', async t => {
  const {turnImage} = await import('../../server/codex.mjs')
  const dir = await fixture(t), empty = await fixture(t), id = '12345678-1234-1234-1234-123456789012', since = Date.now()
  const start = {type:'thread.started',thread_id:id}, done = {type:'turn.completed'}
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR4nGP4/x8AAwAB//wl3FEAAAAASUVORK5CYII=','base64')
  await put(join(dir,id,'exec-output.png'),png)
  const lost = why => [2,3,4,5].map(n => ({type:'error',message:`Reconnecting... ${n}/5 (${why})`}))
  const forbidden = lost('unexpected status 403 Forbidden: <html>\n  <head>, url: wss://example.com/, cf-ray: 1-HEL'), closed = lost('stream closed')
  // The events of a real request in their order. The text of the error item, the tool names and the phases were not recorded, these are made up.
  const say = (id,text) => ({type:'item.completed',item:{id,type:'agent_message',text,phase:'commentary'}})
  const tool = (step,id) => ({type:'item.'+step,item:{id,type:'tool_call',tool:'image'}})
  const work = [{type:'item.completed',item:{id:'0',type:'error',message:'Made up text',severity:'warning'}},
    say('1','I’m applying the imagegen skill and will make one built-in edit using your prompt verbatim.'),
    tool('started','2'),tool('completed','2'),tool('started','3'),tool('started','4'),tool('completed','3'),tool('completed','4'),
    say('5','Done. Generated the studio product photograph with one built-in image edit.')]
  assert.deepEqual(await turnImage([start,{type:'turn.started'},...forbidden,...work,done],dir,since),png)
  assert.deepEqual(await turnImage([start,...closed,...work,done],dir,since),png)
  // Any words of an error event. Without an image they still give the reason.
  for (const [message,code] of [['Reconnecting... 2/5','INCOMPLETE'],['Reconnecting... 2/5 failed','INCOMPLETE'],['stream closed','INCOMPLETE'],
    ['stream disconnected before completion','INCOMPLETE'],[undefined,'INCOMPLETE'],['403 Forbidden','ACCESS'],['429 Too Many Requests','LIMIT'],
    ['usage limit reached','LIMIT'],['Please log in','LOGIN'],['model is not supported','ACCESS']]) {
    const log = [start,...closed,{type:'error',message},...work,done]
    assert.deepEqual(await turnImage(log,dir,since),png,message)
    await assert.rejects(turnImage(log,join(empty,'missing'),since),{code},message)
  }

  // Every other failure keeps the code it had.
  for (const [log,code] of [
    [[...closed,{type:'turn.failed',error:{message:'stream closed'}}],'INCOMPLETE'],
    [[...forbidden,{type:'turn.failed',error:{message:'unexpected status 403 Forbidden'}}],'ACCESS'],
    [[...closed,{type:'turn.failed'},done],'INCOMPLETE'],
    [forbidden,'ACCESS'], [closed,'INCOMPLETE'], [[done,...closed],'INCOMPLETE'], [[...closed,done,done],'INCOMPLETE'],
    [[...forbidden,{type:'error',message:'usage limit reached'}],'LIMIT'],
    [[...forbidden,{type:'error',message:'Please log in'},{type:'turn.failed'}],'LOGIN'],
    [[start,...closed,done],'INCOMPLETE'], [[{...start,thread_id:'../'+id},...closed,done],'INCOMPLETE'],
    [[...forbidden,{type:'item.completed',item:{type:'agent_message',text:'I cannot generate that.'}},done],'DECLINED'],
    [[...closed,{type:'item.completed',item:{type:'refusal'}},done],'INCOMPLETE'],
    [[...closed,{type:'item.completed',item:{type:'tool_call',status:'failed'}},done],'INCOMPLETE'],
    [[...closed,{type:'item.completed',item:{type:'tool_call',error:{message:'stream closed'}}},done],'INCOMPLETE'],
  ]) await assert.rejects(turnImage([start,...log],dir,since),{code},JSON.stringify(log))
  // An old file and the image of another thread are not this image.
  await put(join(empty,id,'old.png'),png)
  await utimes(join(empty,id,'old.png'),1,1)
  await put(join(empty,'12345678-1234-1234-1234-123456789013','new.png'),png)
  await Promise.all([[forbidden,'ACCESS'],[closed,'INCOMPLETE'],[[{type:'error',message:'429 Too Many Requests'}],'LIMIT']].map(([log,code]) =>
    assert.rejects(turnImage([start,...log,done],empty,since),{code})))
})

test('request adapts subagent flags to CLI help and reports incompatible CLI safely', { skip: process.platform === 'win32' }, async t => {
  const dir = await fixture(t)
  const binary = join(dir, 'codex')
  const log = join(dir, 'args')
  const url = pathToFileURL(join(import.meta.dirname, '../..', 'server/codex.mjs')).href
  for (const mode of ['modern', 'old', 'broken', 'no-controls']) {
    await put(binary, `#!/bin/sh
if [ "$1" = --version ]; then echo 'codex-cli 0.177.3'; exit 0; fi
if [ "$1" = login ]; then echo 'Logged in using ChatGPT'; exit 0; fi
if [ "$2" = --help ]; then
  if [ "${mode}" = modern ]; then echo ' --no-subagents --disable <FEATURE>'
  elif [ "${mode}" = no-controls ]; then echo 'Usage: codex exec'
  else echo ' --disable <FEATURE>'; fi
  exit 0
fi
printf '%s\\n' "$@" > "${log}"
if [ "${mode}" = broken ]; then echo "error: unexpected argument '--secret-path' found" >&2; exit 2; fi
printf '%s\\n' '{"type":"item.completed","item":{"type":"agent_message","text":"ok"}}' '{"type":"turn.completed"}'
`)
    await chmod(binary, 0o755)
    const code = `
      const { codexRequest } = await import(${JSON.stringify(url)})
      try {
        const result = await codexRequest('test')
        if (['broken','no-controls'].includes(${JSON.stringify(mode)}) || result !== 'ok') throw Error('unexpected success')
      } catch (e) {
        if (!['broken','no-controls'].includes(${JSON.stringify(mode)}) || e.code !== 'CLI_COMPAT') throw e
        if (e.message.includes('secret-path')) throw Error('leaked CLI output')
      }
    `
    await execute(process.execPath, ['--input-type=module', '-e', code], { env: { ...process.env, PATH: dir } })
    if (mode !== 'no-controls') {
      const { readFile } = await import('node:fs/promises')
      const args = (await readFile(log, 'utf8')).trim().split('\n')
      assert.ok(args.includes('--ephemeral'))
      assert.ok(!args.includes('resume'))
      assert.equal(args.includes('--no-subagents'), mode === 'modern')
      for (const flag of ['multi_agent', 'multi_agent_v2']) assert.equal(args[args.indexOf(flag) - 1], '--disable')
      assert.equal(args[args.indexOf('--sandbox') + 1], 'read-only')
      for (const flag of ['apps', 'plugins', 'shell_tool', 'unified_exec', 'view_image', 'image_generation'])
        assert.equal(args[args.indexOf(flag) - 1], '--disable')
    }
  }
})
