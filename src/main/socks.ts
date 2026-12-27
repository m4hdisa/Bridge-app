// SOCKS has no standard share link: clients, Telegram and proxy sellers each write it their own way.
// This reads all of them, and writes the one form the rest of Bridge works with.
import { decodeBase64 } from './parser'

export interface SocksServer {
  version: '4' | '4a' | '5'
  host: string
  port: number
  user: string
  pass: string
  name: string
}

/** An address that can't be mistaken for a login: an IP, a name with a dot in it, or localhost. */
const ADDRESS = String.raw`(?:\[[\da-f:.]+\]|(?:[\w-]+\.)+[\w-]+|localhost):\d{1,5}`
const IS_ADDRESS = new RegExp(`^${ADDRESS}$`, 'i')
const ADDRESS_FIRST = new RegExp(`^(${ADDRESS})[:@](.+)$`, 'i')
const ADDRESS_LAST = new RegExp(`^(.+):(${ADDRESS})$`, 'i')
/** A whole line that is a proxy without "socks5://": host:port, with a login before or after it. */
const BARE = new RegExp(String.raw`^(?![a-z\d+.-]+://)(?:\S+@|[^\s:@]+:\S+:)?${ADDRESS}(?:[:@][^\s#]+)?(?:#.*)?$`, 'i')
const TELEGRAM = /^(?:tg:\/\/|(?:https?:\/\/)?(?:t|telegram)\.me\/)socks\/?\?(.+)$/i

function decoded(s: string): string {
  try {
    return decodeURIComponent(s)
  } catch {
    return s
  }
}

/** The text inside base64, or undefined if it isn't base64 of readable text. */
function fromBase64(s: string): string | undefined {
  if (!/^[\w+/-]+=*$/.test(s)) return undefined
  const text = decodeBase64(s)
  return /[\x00-\x1f\ufffd]/.test(text) ? undefined : text
}

function splitLogin(body: string): { address: string; login: string } {
  const at = body.lastIndexOf('@')
  const usual = { address: body.slice(at + 1), login: body.slice(0, Math.max(at, 0)) }
  if (IS_ADDRESS.test(usual.address)) return usual
  const first = ADDRESS_FIRST.exec(body)
  if (first) return { address: first[1], login: first[2] }
  const last = ADDRESS_LAST.exec(body)
  return last ? { address: last[2], login: last[1] } : usual
}

/** Splits "user:password" at the first colon; a password may hold more of them. */
function cut(login: string): [string, string] {
  const colon = login.indexOf(':')
  return colon < 0 ? [login, ''] : [login.slice(0, colon), login.slice(colon + 1)]
}

/** Reads a socks://, socks4://, socks4a://, socks5:// or socks5h:// link. */
export function readSocks(link: string): SocksServer {
  const m = /^socks(4a?|5h?)?:\/\/([^?#]*)(?:\?([^#]*))?(?:#(.*))?$/i.exec(link.trim())
  if (!m) throw new Error('SOCKS link is malformed')
  let body = m[2]
  // Shadowrocket puts the login and the address into base64 together.
  const whole = /[:@.]/.test(body) ? undefined : fromBase64(body)
  if (whole && /:\d+$/.test(whole)) body = whole
  const { address, login } = splitLogin(body.replace(/\/+$/, ''))
  const a = /^(?:\[([\da-f:.]+)\]|([^\s:/@[\]]+))(?::(\d+))?$/i.exec(address)
  const port = Number(a?.[3] ?? 1080)
  if (!a || port < 1 || port > 65535) throw new Error('SOCKS link is malformed')
  // v2rayN and v2rayNG write the login as base64("user:password").
  const plain = login.includes(':') ? undefined : fromBase64(decoded(login))
  const [user, pass] = plain?.includes(':') ? cut(plain) : cut(login).map(decoded)
  const version = m[1]?.toLowerCase()
  return {
    version: version === '4' || version === '4a' ? version : '5',
    host: a[1] ?? a[2],
    port,
    user,
    pass,
    name: decoded(m[4] ?? '') || new URLSearchParams(m[3]).get('remarks') || ''
  }
}

export function socksLink(s: SocksServer): string {
  // The colon stays even without a password, so the user name isn't taken for base64 when read again.
  const login = s.user || s.pass ? `${encodeURIComponent(s.user)}:${encodeURIComponent(s.pass)}@` : ''
  const host = s.host.includes(':') ? `[${s.host}]` : s.host
  return `socks${s.version}://${login}${host}:${s.port}${s.name ? `#${encodeURIComponent(s.name)}` : ''}`
}

function lineToLink(line: string): string {
  const text = line.trim()
  try {
    const telegram = TELEGRAM.exec(text)
    if (telegram) {
      const q = new URLSearchParams(telegram[1])
      const [host, port] = [q.get('server'), Number(q.get('port'))]
      return host && port ? socksLink({ version: '5', host, port, user: q.get('user') ?? '', pass: q.get('pass') ?? '', name: '' }) : line
    }
    return BARE.test(text) ? socksLink(readSocks(`socks5://${text}`)) : line
  } catch {
    return line
  }
}

/**
 * Turns the lines of pasted text that are a SOCKS proxy without "socks5://", or Telegram's proxy link, into
 * links. Only for text the user pastes: in a downloaded list a bare host:port can be anything.
 */
export function pastedSocks(text: string): string {
  return text.split('\n').map(lineToLink).join('\n')
}
