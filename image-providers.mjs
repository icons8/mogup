// One door for every model that can make an image. A provider says what it can do:
//   family       which prompt set of image-prompts.mjs it reads
//   editsFrame   it edits the attached frame instead of painting a new one
//   transparent  it can return artwork without a background
//   paid         every image is charged to an API key
// and makes one PNG: generate({prompt, images, format, transparent, signal}).
// A request is sent once. After a broken connection nobody knows whether it was charged.
import http from 'node:http'
import https from 'node:https'
import { Readable } from 'node:stream'
import { completePng } from './codex.mjs'

export const imageTimeout = 660000
const maxPng = 25e6
const maxReply = 36 * 1024 ** 2

export const imageFailure = code => Object.assign(Error('Image request failed'), { code })

export async function checkedPng(png) {
  if (!png?.length) throw imageFailure('EMPTY_IMAGE')
  if (png.length > maxPng) throw imageFailure('IMAGE_SIZE')
  if (!await completePng(png)) throw imageFailure('IMAGE_FORMAT')
  return png
}

// The model may rewrite the prompt. The log of the local server shows what it really drew.
export function logRevisedPrompt(name, text) {
  if (typeof text === 'string' && text) console.info(name + ' revised the prompt: ' + JSON.stringify(text.slice(0, 8000)))
}

// ChatGPT through the installed Codex. lead holds instructions for its image tool.
export const codexImages = cli => ({
  id: 'codex', name: 'ChatGPT', family: 'gpt', imageGeneration: true, editsFrame: true, transparent: true,
  generate: ({ prompt, lead = '', images = [], effort = 'low', model }) => cli(lead + prompt, true, images, effort, false, model),
})

const sides = format => format.split(':').map(Number)

// The closest X:Y of whole numbers up to 300, between 1:3 and 3:1.
export function wholeRatio(format) {
  const [w, h] = sides(format)
  const ratio = Math.min(3, Math.max(1 / 3, w / h))
  let best = [1, 1], error = Infinity
  for (let y = 1; y <= 300; y++) {
    const x = Math.round(ratio * y)
    if (x < 1 || x > 300 || x > 3 * y || y > 3 * x) continue
    const e = Math.abs(x / y - ratio)
    if (e < error - 1e-9) [best, error] = [[x, y], e]
  }
  return best.join(':')
}

// OpenAI takes pixels: both sides divisible by 16, about 2.4 MP here.
export function pixelSize(format) {
  const [w, h] = sides(format)
  const ratio = Math.min(3, Math.max(1 / 3, w / h))
  let best, error = Infinity
  for (let y = 864; y <= 2688; y += 16) {
    const x = Math.round(ratio * y / 16) * 16
    if (x * y < 2e6 || x * y > 2.8e6 || x > 3 * y || y > 3 * x) continue
    const e = Math.abs(x / y / ratio - 1)
    if (e < error - 1e-9) [best, error] = [[x, y], e]
  }
  return best.join('x')
}

// Without a matching ratio Google keeps the one of the attached frame.
const googleRatios = ['1:1', '2:3', '3:2', '3:4', '4:3', '4:5', '5:4', '9:16', '16:9', '21:9', '1:8', '8:1', '1:4', '4:1']
export function googleRatio(format) {
  const [w, h] = sides(format)
  return googleRatios.find(r => { const [x, y] = sides(r); return Math.abs(w / h / (x / y) - 1) < .005 })
}

const dataUrl = jpeg => 'data:image/jpeg;base64,' + jpeg.toString('base64')
const bearer = token => ({ Authorization: 'Bearer ' + token })

// Only these exact hosts make images. Any other address stays a chat connection.
const services = {
  'api.openai.com': {
    name: 'OpenAI', family: 'gpt', model: 'gpt-image-2.6-sunburst', transparent: true,
    request: ({ model, token, prompt, images, format, transparent }) => ({
      path: '/v1/images/' + (images.length ? 'edits' : 'generations'), headers: bearer(token),
      body: { model, prompt, ...(images.length ? { images: images.map(i => ({ image_url: dataUrl(i) })) } : {}),
        size: pixelSize(format), output_format: 'png', ...(transparent ? { background: 'transparent' } : {}), n: 1 },
    }),
    image: reply => reply.data?.[0]?.b64_json,
  },
  'api.minimax.io': {
    name: 'MiniMax', family: 'minimax', model: 'MiniMax-H3-Image', transparent: false,
    request: ({ model, token, prompt, images, format }) => ({
      path: '/v1/images/' + (images.length ? 'edits' : 'generations'), headers: bearer(token),
      body: { model, prompt, ...(images.length ? { images: images.map(i => ({ image_url: dataUrl(i) })) } : {}),
        aspect_ratio: wholeRatio(format), area: '2K', output_format: 'png', response_format: 'b64_json', n: 1 },
    }),
    image: reply => reply.data?.[0]?.b64_json,
  },
  'generativelanguage.googleapis.com': {
    name: 'Google', family: 'nano-banana', model: 'gemini-nano-banana-3', transparent: true,
    // https://ai.google.dev/gemini-api/docs/pricing: the free tier has no images.
    limitHint: ' A free key makes no images: turn on billing for it in Google AI Studio.',
    request: ({ model, token, prompt, images, format, transparent }) => ({
      path: '/v1beta/interactions', headers: { 'x-goog-api-key': token, 'Api-Revision': '2026-05-20' },
      body: { model, store: false,
        input: [{ type: 'text', text: prompt }, ...images.map(i => ({ type: 'image', mime_type: 'image/jpeg', data: i.toString('base64') }))],
        response_format: { type: 'image', mime_type: 'image/png', aspect_ratio: googleRatio(format), image_size: '2K', background: transparent ? 'transparent' : 'opaque' } },
    }),
    image(reply) {
      const image = reply.steps?.flatMap(s => s.type === 'model_output' ? s.content || [] : []).findLast(c => c.type === 'image')?.data
      if (!image && reply.status === 'completed') throw imageFailure('DECLINED') // It answered with words.
      if (reply.status && reply.status !== 'completed') throw imageFailure('INCOMPLETE')
      return image
    },
  },
}

async function readAll(body, limit) {
  const chunks = []
  let size = 0
  for await (const chunk of body || []) {
    size += chunk.length
    if (size > limit) throw imageFailure('IMAGE_SIZE')
    chunks.push(chunk)
  }
  return Buffer.concat(chunks)
}

// Built-in fetch gives up when no headers arrive for 300 seconds. An image can take longer.
export function longFetch(url, { method, headers, body, signal }, agent) {
  return new Promise((resolve, reject) => {
    const request = (url.startsWith('http:') ? http : https).request(url,
      { method, headers: { ...headers, 'Content-Length': Buffer.byteLength(body) }, signal, agent },
      response => {
        signal?.addEventListener('abort', () => response.destroy(signal.reason), { once: true })
        resolve({ ok: response.statusCode >= 200 && response.statusCode < 300, status: response.statusCode, body: Readable.toWeb(response) })
      })
    request.on('socket', socket => socket.setKeepAlive(true, 30000))
    request.on('error', reject)
    // While a proxy keeps silent the request has no socket yet and says nothing of its end.
    signal?.addEventListener('abort', () => reject(signal.reason), { once: true })
    request.end(body)
  })
}

// Built-in fetch does not see the proxy of the person. Only the requests with a key and a text body go this way:
// the chat and the images of a connection. proxy: the variables for an address, as in a terminal.
export const proxyFetch = (proxy = async () => process.env) => async (url, options) =>
  String(url).startsWith('https:') && typeof options?.body === 'string'
    ? longFetch(String(url), options, new https.Agent({ proxyEnv: await proxy(String(url)) }))
    : fetch(url, options)

// The provider's own words never leave this function: they can repeat the key or the prompt.
function httpFailure(status, text) {
  if (/moderation_blocked|content_policy|safety|"code"\s*:\s*"?1027\b|PROHIBITED_CONTENT/i.test(text)) return 'DECLINED'
  // The other block codes of the Gemini Interactions API. They come with 400.
  if (/"code"\s*:\s*"(jailbreak|blocklist|content_blocked|recitation|spii|language|image_recitation|image_other|no_image)"/.test(text)) return 'DECLINED'
  if (/location is not supported/i.test(text)) return 'REGION'
  if ([402, 429].includes(status) || /insufficient_quota|billing_hard_limit/i.test(text)) return 'LIMIT'
  if (status === 401 || /API_KEY_INVALID|invalid_api_key|API key not valid/i.test(text)) return 'LOGIN'
  if ([403, 404].includes(status)) return 'ACCESS'
  if (status === 422) return 'DECLINED'
  if (status === 503) return 'BUSY'
  return [408, 504].includes(status) ? 'TIMEOUT' : 'FAILED'
}

export function apiImages(url, token, send = fetch) {
  const { protocol, host } = URL.parse(url) || {}
  if (protocol !== 'https:' || !token || !Object.hasOwn(services, host)) return null
  const service = services[host], { name, family, model, transparent } = service
  return {
    name, family, model, transparent, imageGeneration: true, editsFrame: true, paid: true, limitHint: service.limitHint, signInHint: 'Check the ' + name + ' key in the connections.',
    async generate({ prompt, images = [], format, transparent = false, signal }) {
      const { path, headers, body } = service.request({ model, token, prompt, images, format, transparent })
      const timer = AbortSignal.timeout(imageTimeout)
      let reply
      try {
        const response = await (send === fetch ? longFetch : send)('https://' + host + path, {
          method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' }, body: JSON.stringify(body),
          signal: signal ? AbortSignal.any([timer, signal]) : timer, redirect: 'error',
        })
        if (!response.ok) {
          const text = (await readAll(response.body, 256 * 1024).catch(() => '')).toString()
          throw imageFailure(httpFailure(response.status, text))
        }
        const text = (await readAll(response.body, maxReply)).toString()
        try { reply = JSON.parse(text) } catch { throw imageFailure('INCOMPLETE') }
      } catch (error) {
        if (error.message === 'Image request failed') throw error
        if (timer.aborted) throw imageFailure('TIMEOUT')
        const code = error.cause?.code || error.code
        throw imageFailure(['ENOTFOUND', 'EAI_AGAIN', 'ECONNREFUSED', 'ENETUNREACH', 'UND_ERR_CONNECT_TIMEOUT', 'ERR_PROXY_TUNNEL'].includes(code) ? 'CONNECT' : 'INCOMPLETE')
      }
      if (!reply || typeof reply !== 'object') throw imageFailure('INCOMPLETE')
      if (reply.error) throw imageFailure(httpFailure(0, JSON.stringify(reply.error)))
      const data = service.image(reply)
      logRevisedPrompt(name, reply.data?.[0]?.revised_prompt)
      return checkedPng(typeof data === 'string' ? Buffer.from(data, 'base64') : null)
    },
  }
}

// Status and text for the editor. The code comes from the provider, the words are ours.
export function explainFailure({ name, signInHint = '', limitHint = '' }, code) {
  const charged = ' It may still have been charged: check your usage before trying again. The frame is kept.'
  return {
    LIMIT: [429, 'The ' + name + ' limit or balance is used up. Try again later.' + limitHint],
    REGION: [403, name + ' does not work in your country or region. Choose another connection.'],
    LOGIN: [401, name + ' did not accept the sign-in. ' + signInHint],
    NOT_INSTALLED: [503, name + ' is not installed. ' + signInHint],
    ACCESS: [403, name + ' did not give access to this model. Check your plan.'],
    DECLINED: [422, name + ' declined the request. Change the description or the references.'],
    TOO_LONG: [400, 'The description is too long for ' + name + '. Make it shorter.'],
    BUSY: [503, name + ' is overloaded. Try again in a few minutes. The frame is kept.'],
    CONNECT: [503, 'Could not reach ' + name + '. Check the connection.'],
    TIMEOUT: [504, name + ' did not reply in time.' + charged],
    INCOMPLETE: [502, 'The connection to ' + name + ' broke before the result arrived.' + charged],
    EMPTY_IMAGE: [502, 'The reply of ' + name + ' has no image. The frame is kept.'],
    IMAGE_FORMAT: [502, 'The image from ' + name + ' is damaged or is not a PNG. The frame is kept.'],
    IMAGE_SIZE: [502, 'The image from ' + name + ' is too large. The frame is kept.'],
  }[code] || [502, 'Could not get a result from ' + name + '. The frame is kept.']
}
