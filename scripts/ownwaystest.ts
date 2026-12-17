// The ways a user sets up (see src/main/ownways.ts), opened for real with only local ports on 127.0.0.1:
//   npx tsx scripts/ownwaystest.ts dns <folder of the MasterDnsVPN server for Windows>
//   npx tsx scripts/ownwaystest.ts google
// The DNS tunnel gets a server of its own on this computer. For the Google relay both halves are tried apart:
// the very script a user would paste there, with a few lines in place of Google's own functions, and the relay
// with an address that doesn't exist. No Google account is used and no certificate is installed.
import { execFileSync, spawn } from 'node:child_process'
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { Core } from '../src/main/core'
import { asksThrough, dnsFrom, WebOnlyPort } from '../src/main/ownways'
import { quickPing, quickSpeed, trustOn } from '../src/main/speedtest'
import { DEFAULT_SETTINGS } from '../src/main/store'
import { checkSites } from '../src/main/waytest'
import { freePort } from '../src/main/system'
import { newWayServer } from '../src/main/ways'

const root = join(__dirname, '..')
const [what, folder] = process.argv.slice(2)
const dataDir = join(root, 'out', 'ownwaystest')
rmSync(dataDir, { recursive: true, force: true })
mkdirSync(dataDir, { recursive: true })
const r = (...p: string[]) => join(root, 'resources', ...p)
const core = new Core({ singBox: r('core', 'sing-box.exe'), rulesDir: r('rules'), aether: r('aether', 'aether.exe'), ownways: r('ownways'), dataDir, manageSystemProxy: false })
core.on('log', (l: { text: string }) => process.argv.includes('--verbose') && console.log('   ', l.text))
let failed = 0
const say = (ok: boolean, text: string) => (ok || failed++, console.log(`${ok ? 'ok  ' : 'FAIL'} ${text}`))
const port = 20000 + Math.floor(Math.random() * 20000)

async function dns(): Promise<void> {
  const dir = join(dataDir, 'server')
  mkdirSync(dir)
  const exe = join(folder, readdirSync(folder).find((f) => /^MasterDnsVPN_Server.*\.exe$/.test(f))!)
  const key = 'cc28d4a12eb9d7df2693d8e19503ffba'
  writeFileSync(join(dir, 'encrypt_key.txt'), key)
  const set = (s: string, k: string, v: string) => s.replace(new RegExp(`^${k} *=.*$`, 'm'), `${k} = ${v}`)
  let config = readFileSync(join(folder, 'server_config.toml'), 'utf8')
  for (const [k, v] of [['DOMAIN', '["t.example.test"]'], ['UDP_HOST', '"127.0.0.1"'], ['UDP_PORT', '15353'], ['PROTOCOL_TYPE', '"SOCKS5"'], ['DATA_ENCRYPTION_METHOD', '5']]) config = set(config, k, v)
  writeFileSync(join(dir, 'server_config.toml'), config)
  const server = spawn(exe, ['-config', 'server_config.toml'], { cwd: dir, windowsHide: true, stdio: 'ignore' })
  try {
    await new Promise((x) => setTimeout(x, 2000))
    say((await asksThrough('127.0.0.1', 't.example.test', 3000, 15353)) !== undefined, 'a question reaches the server')
    say((await asksThrough('127.0.0.1', 'other.example.test', 1500, 15353)) === undefined, 'a question for another domain does not count')
    core.own.setDns(dnsFrom({ domain: 't.example.test', key }))
    process.env.BRIDGE_TEST_DNS = '127.0.0.1:15353'
    const t0 = Date.now()
    await core.start(newWayServer('d', [{ kind: 'dns' }], 'none'), { ...DEFAULT_SETTINGS, mode: 'proxy-only', mixedPort: port }, [])
    say((await quickPing(port, 15_000)) !== undefined, `connected through DNS questions in ${((Date.now() - t0) / 1000).toFixed(1)} s`)
    console.log('     speed', await quickSpeed(port), 'sites', (await checkSites(port)).map((s) => `${s.name} ${s.state}`).join(', '))
    await core.stop()
  } finally {
    server.kill()
  }
}

/** Google's UrlFetchApp and the rest the script uses, in a few lines. The script's calls are synchronous, so requests go through a small child program. */
function runScript(code: string, body: string): string {
  const fetchSync = (url: string, o: { method?: string; headers?: Record<string, string>; payload?: number[]; contentType?: string; followRedirects?: boolean }) => {
    const out = execFileSync(process.execPath, ['-e', `let s='';process.stdin.on('data',d=>s+=d).on('end',async()=>{const o=JSON.parse(s);const r=await fetch(o.url,{method:o.method,headers:o.headers,body:o.body?Buffer.from(o.body,'base64'):undefined,redirect:'manual'});const h={};for(const [k,v] of r.headers)if(!['content-encoding','transfer-encoding','content-length'].includes(k))h[k]=v;process.stdout.write(JSON.stringify({s:r.status,h,b:Buffer.from(await r.arrayBuffer()).toString('base64')}))})`], { input: JSON.stringify({ url, method: (o.method ?? 'get').toUpperCase(), headers: { ...o.headers, ...(o.contentType ? { 'content-type': o.contentType } : {}) }, body: o.payload ? Buffer.from(Uint8Array.from(o.payload)).toString('base64') : undefined }), maxBuffer: 1e8 })
    const x = JSON.parse(out.toString()) as { s: number; h: Record<string, string>; b: string }
    return { getResponseCode: () => x.s, getAllHeaders: () => x.h, getHeaders: () => x.h, getContent: () => [...Buffer.from(x.b, 'base64')], getContentText: () => Buffer.from(x.b, 'base64').toString() }
  }
  const UrlFetchApp = { fetch: fetchSync, fetchAll: (all: { url: string }[]) => all.map((a) => fetchSync(a.url, a as never)) }
  const Utilities = {
    base64Encode: (b: number[] | string) => Buffer.from(b as never).toString('base64'), base64Decode: (s: string) => [...Buffer.from(s, 'base64')],
    gzip: () => { throw new Error('none') }, newBlob: (b: number[]) => ({ getBytes: () => b })
  }
  const ContentService = { MimeType: { JSON: 'json' }, createTextOutput: (t: string) => ({ setMimeType: () => ({ text: t }), text: t }) }
  const HtmlService = { createHtmlOutput: (t: string) => ({ setXFrameOptionsMode: () => ({ text: t }), text: t }) }
  const run = new Function('UrlFetchApp', 'Utilities', 'ContentService', 'HtmlService', 'e', `${code}\nreturn doPost(e)`)
  return (run(UrlFetchApp, Utilities, ContentService, HtmlService, { postData: { contents: body } }) as { text: string }).text
}

async function google(): Promise<void> {
  const code = core.own.googleScript()
  say(!code.includes('CHANGE_ME_TO_A_STRONG_SECRET'), 'the script gets a key of its own')
  const key = code.match(/const AUTH_KEY = "([^"]+)"/)![1]
  const ask = (body: unknown) => runScript(code, JSON.stringify(body))
  const one = JSON.parse(ask({ k: key, u: 'https://www.cloudflare.com/cdn-cgi/trace', m: 'GET' })) as { s?: number; b?: string }
  say(one.s === 200 && Buffer.from(one.b ?? '', 'base64').toString().includes('warp='), 'the script fetches a page for who has the key')
  const two = JSON.parse(ask({ k: key, q: [{ u: 'https://www.google.com/generate_204' }, { u: 'https://www.cloudflare.com/cdn-cgi/trace' }] })) as { q?: { s: number }[] }
  say(two.q?.map((x) => x.s).join() === '204,200', 'and several at once')
  say(!ask({ k: 'wrong', u: 'https://www.google.com/' }).includes('"s"'), 'and nothing for who has not')
  core.own.setGoogle('https://script.google.com/macros/s/AKfycbTESTTESTTESTTESTTESTTESTTESTTEST/exec')
  const inner = await freePort()
  const own = core.own as unknown as { googleConfig: (a: number, b: number) => string; googleCa: () => string | undefined }
  const relay = spawn(core.own.googleExe!, ['-c', own.googleConfig(await freePort(), inner), '--no-cert-check'], { windowsHide: true, stdio: 'ignore' })
  try {
    for (let i = 0; i < 50 && !own.googleCa(); i++) await new Promise((x) => setTimeout(x, 100))
    const gate = new WebOnlyPort()
    const at = await gate.open(inner)
    say((await quickPing(at, 8000)) === undefined, "its pages don't count while its certificate isn't known")
    trustOn(at, own.googleCa())
    say((await quickPing(at, 8000)) !== undefined, "Google's pages open through it, checked against its certificate")
    say((await quickPing(at, 8000, 'cloudflare')) === undefined, 'other pages need the real script')
    gate.close()
  } finally {
    relay.kill()
  }
  await core.start(newWayServer('g', [{ kind: 'google' }], 'none'), { ...DEFAULT_SETTINGS, mode: 'proxy-only', mixedPort: port }, []).then(
    () => say(false, 'connected with an address that does not exist'),
    (e) => say(/doesn't answer at this address/.test(String(e)), `an address that doesn't exist is told apart (${e instanceof Error ? e.message : e})`)
  )
}

void (what === 'dns' ? dns() : google()).then(() => process.exit(failed ? 1 : 0), async (e) => (console.error(e), await core.stop(), process.exit(1)))
