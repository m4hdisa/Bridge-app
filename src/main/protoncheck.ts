// Proton's own check that a person is signing in (its captcha), on Proton's page, in a window of Bridge's
// own. The page goes through the same way in as the sign-in (`proxyPort`): Proton's site is filtered in
// Iran, and its token only counts from the address that asked for it. The window has a session of its
// own, kept only in memory, so nothing of it stays and nothing else in Bridge goes through that proxy.
//
// The page posts its answer as a message to the window:
// HUMAN_VERIFICATION_SUCCESS with the token, CLOSE, or ERROR. Bridge listens for those messages in the
// page and hands them over through the page's console, with a mark of its own.
import { BrowserWindow, dialog, session } from 'electron'
import type { ProtonCheckAnswer } from './proton'

const MARK = 'BRIDGE-PROTON-HV '
const PARTITION = 'proton-check'

/** Runs in Proton's page once it has loaded: every message to the window goes to the console with Bridge's mark. */
const LISTEN = `(() => {
  if (window.__bridgeHv) return
  window.__bridgeHv = true
  window.addEventListener('message', (e) => {
    try {
      const text = typeof e.data === 'string' ? e.data : JSON.stringify(e.data)
      if (text && text.length < 20000) console.log(${JSON.stringify(MARK)} + text)
    } catch {}
  })
})()`

interface Texts {
  title: string
  loading: string
  problem: (why: string) => string
  stopQuestion: string
  stop: string
  keepGoing: string
}

function texts(fa: boolean): Texts {
  return fa
    ? {
        title: 'Proton می‌خواهد مطمئن شود که شما انسان هستید',
        loading: 'در حال باز کردن بررسی Proton… ممکن است کمی طول بکشد',
        problem: (why) => `بررسی به مشکل خورد: ${why}`,
        stopQuestion: 'ورود متوقف شود؟',
        stop: 'توقف',
        keepGoing: 'ادامه'
      }
    : {
        title: 'Proton wants to make sure you are a person',
        loading: 'Opening Proton\'s check… this can take a moment',
        problem: (why) => `The check had a problem: ${why}`,
        stopQuestion: 'Stop signing in?',
        stop: 'Stop',
        keepGoing: 'Keep going'
      }
}

/**
 * Shows Proton's check and waits for it. The answer, or undefined when the user stopped signing in (closing
 * the window asks first) or `signal` ended the sign-in. The window and its session go either way.
 */
export async function showProtonCheck(url: string, proxyPort: number | undefined, signal: AbortSignal, parent: BrowserWindow | undefined, fa: boolean, log: (line: string) => void = () => undefined): Promise<ProtonCheckAnswer | undefined> {
  if (signal.aborted) return undefined
  const words = texts(fa)
  const ses = session.fromPartition(PARTITION)
  // Loaded only once the proxy is in place, so nothing goes out straight; without a way in, straight as the sign-in went.
  await ses.setProxy(proxyPort ? { proxyRules: `socks5://127.0.0.1:${proxyPort}`, proxyBypassRules: '<-loopback>' } : { mode: 'direct' })
  const win = new BrowserWindow({
    width: 480,
    height: 720,
    minWidth: 360,
    minHeight: 520,
    parent: parent && !parent.isDestroyed() ? parent : undefined,
    modal: !!parent && !parent.isDestroyed() && parent.isVisible(),
    title: words.loading,
    autoHideMenuBar: true,
    backgroundColor: '#17171a',
    show: false,
    webPreferences: { session: ses, sandbox: true, contextIsolation: true, nodeIntegration: false, devTools: false }
  })
  // The page's title would replace Bridge's words.
  win.on('page-title-updated', (e) => e.preventDefault())
  // Links on the page (Proton's terms, for one) would leave the way in: they don't open.
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  win.webContents.on('will-navigate', (e, to) => {
    if (!/^https:\/\/([a-z0-9-]+\.)*proton\.me\//i.test(to)) e.preventDefault()
  })
  win.once('ready-to-show', () => !win.isDestroyed() && win.show())
  // Through a slow way in, the page may take long or never draw: the window shows anyway after a moment, with Chromium's error if it failed.
  setTimeout(() => !win.isDestroyed() && !win.isVisible() && win.show(), 1500)
  win.webContents.on('did-fail-load', () => !win.isDestroyed() && !win.isVisible() && win.show())

  return new Promise<ProtonCheckAnswer | undefined>((resolve) => {
    let done = false
    const finish = (answer?: ProtonCheckAnswer) => {
      if (done) return
      done = true
      signal.removeEventListener('abort', aborted)
      if (!win.isDestroyed()) win.destroy()
      void ses.clearStorageData().catch(() => undefined)
      void ses.setProxy({ mode: 'direct' }).catch(() => undefined)
      resolve(answer)
    }
    const aborted = () => finish()
    signal.addEventListener('abort', aborted)

    // What the page did, in Bridge's log: an empty window says nothing by itself.
    const started = Date.now()
    const secs = () => Math.round((Date.now() - started) / 1000)
    let drawn = false
    let reloaded = false
    let errors = 0
    win.webContents.on('did-fail-load', (_e, code, why, at, main) => main && log(`Proton VPN check: the page didn't load (${why} ${code}) after ${secs()} s: ${at.split('?')[0]}`))
    win.webContents.on('did-finish-load', () => {
      log(`Proton VPN check: page loaded after ${secs()} s`)
      if (!win.isDestroyed()) win.setTitle(words.title)
    })
    // Proton's page draws its check itself; if nothing appears in it, the page is loaded again once.
    const watch = setInterval(() => {
      if (done || win.isDestroyed()) return clearInterval(watch)
      void win.webContents
        .executeJavaScript('(document.body && document.body.innerText.trim().length) || document.querySelectorAll("iframe").length', true)
        .then((n: number) => {
          if (n) {
            if (!drawn) log(`Proton VPN check: the check appeared after ${secs()} s`)
            drawn = true
            return
          }
          if (!reloaded && secs() > 45) {
            reloaded = true
            log('Proton VPN check: the page is still empty after 45 s; loading it again')
            win.webContents.reloadIgnoringCache()
          }
        })
        .catch(() => undefined)
    }, 3000)
    win.webContents.on('dom-ready', () => void win.webContents.executeJavaScript(LISTEN, true).catch(() => undefined))
    win.webContents.on('console-message', (details) => {
      const line = details.message
      if (!line.startsWith(MARK)) {
        if (details.level === 'error' && errors++ < 5) log(`Proton VPN check: page error: ${line.slice(0, 200)}`)
        return
      }
      let o: { type?: string; payload?: { token?: string; type?: string; message?: string }; message?: string }
      try {
        o = JSON.parse(line.slice(MARK.length)) as typeof o
      } catch {
        return
      }
      if (o.type === 'HUMAN_VERIFICATION_SUCCESS') {
        const token = String(o.payload?.token ?? '')
        // The program reads the token and its kind as two words.
        if (token && !/\s/.test(token)) finish({ token, type: String(o.payload?.type || 'captcha').replace(/\s/g, '') || 'captcha' })
      } else if (o.type === 'CLOSE') finish()
      else if (o.type === 'ERROR') {
        const why = String(o.payload?.message || o.message || '?').slice(0, 200)
        log(`Proton VPN check: the page reported a problem (${why})`)
        if (!win.isDestroyed()) win.setTitle(words.problem(why))
      }
    })
    // Closing the window by mistake shouldn't lose the sign-in: it asks first.
    win.on('close', (e) => {
      if (done) return
      e.preventDefault()
      void dialog
        .showMessageBox(win, { type: 'question', buttons: [words.stop, words.keepGoing], defaultId: 1, cancelId: 1, message: words.stopQuestion, noLink: true })
        .then((r) => r.response === 0 && finish())
    })
    win.webContents.once('render-process-gone', () => finish())

    // Not embedded, as in Proton's own Linux app: solved as a full page, the check records its answer on
    // Proton's token, which the program then sends back. (embed=true kept the answer in the page, and
    // Proton refused it.) theme 1 is dark, like Bridge.
    const page = `${url}${url.includes('?') ? '&' : '?'}theme=1&vpn=true`
    win.loadURL(page).catch(() => {
      // A page that didn't load still shows Chromium's error in the window; closing it asks as always.
    })
  })
}
