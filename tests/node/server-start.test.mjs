import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

// The other tests import server.mjs, so only a separate process runs the lines behind import.meta.main.
for (const args of [[], ['--codex']]) test(['node server.mjs', ...args].join(' ') + ' starts and serves the page', { timeout: 15000 }, async t => {
  // An empty home and PATH: no settings, sign-ins or tools of this computer take part.
  const home = await mkdtemp(join(tmpdir(), 'mogup-start-'))
  const env = { HOME: home, USERPROFILE: home, PATH: '', TMPDIR: tmpdir(), TEMP: tmpdir(), TMP: tmpdir() }
  if (process.env.SystemRoot) env.SystemRoot = process.env.SystemRoot
  const app = spawn(process.execPath, [fileURLToPath(new URL('../../server.mjs', import.meta.url)), ...args], { cwd: home, env, stdio: ['ignore', 'pipe', 'pipe'] })
  const closed = once(app, 'close')
  t.after(async () => {
    app.kill('SIGKILL')
    await closed
    await rm(home, { recursive: true, force: true })
  })
  let out = '', errors = ''
  app.stderr.setEncoding('utf8').on('data', text => { errors += text })
  // Port 49172 may be taken, then the program picks a free one and names it.
  const url = await new Promise((resolve, reject) => {
    app.stdout.setEncoding('utf8').on('data', text => {
      const found = (out += text).match(/Mogup · (http:\/\/127\.0\.0\.1:\d+)\n/)
      if (found) resolve(found[1])
    })
    closed.then(([code]) => reject(Error('server.mjs stopped with code ' + code + '\n' + errors)), reject)
  })
  const page = await fetch(url + '/', { signal: t.signal })
  assert.equal(page.status, 200)
  assert.match(await page.text(), /<title>/)
  assert.equal(app.exitCode, null)
})
