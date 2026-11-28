// Sites on the VPN in Per-App mode: every program reaches them through the VPN, even programs
// that aren't in the app list. A site covers its subdomains (youtube.com covers www.youtube.com).

/** The fake addresses Bridge's DNS gives sites on the VPN (sing-box's fakeip range). */
export const SITE_FAKE_RANGE = '198.18.0.0/15'

/**
 * Other domains a popular site loads from, so adding the site works on its own: YouTube's videos
 * come from googlevideo.com, not youtube.com. Shown under the site, so nothing is hidden.
 */
export const SITE_COMPANIONS: Record<string, string[]> = {
  'youtube.com': ['youtu.be', 'googlevideo.com', 'ytimg.com', 'ggpht.com', 'youtube-nocookie.com', 'youtubei.googleapis.com'],
  'instagram.com': ['cdninstagram.com', 'fbcdn.net'],
  'facebook.com': ['fbcdn.net', 'fb.com', 'messenger.com'],
  'x.com': ['twitter.com', 'twimg.com', 't.co'],
  'twitter.com': ['x.com', 'twimg.com', 't.co'],
  'discord.com': ['discord.gg', 'discordapp.com', 'discordapp.net', 'discord.media'],
  'twitch.tv': ['ttvnw.net', 'jtvnw.net', 'twitchcdn.net'],
  'spotify.com': ['scdn.co', 'spotifycdn.com'],
  'telegram.org': ['t.me', 'telegram.me', 'telesco.pe'],
  'whatsapp.com': ['whatsapp.net', 'wa.me'],
  'reddit.com': ['redd.it', 'redditmedia.com', 'redditstatic.com']
}

/**
 * The domain someone typed or pasted ("https://www.YouTube.com/watch?v=…" → "youtube.com"), or
 * undefined when it isn't one.
 */
export function normalizeSite(input: string): string | undefined {
  let s = input.trim().toLowerCase()
  s = s.replace(/^[a-z][a-z0-9+.-]*:\/\//, '')
  s = s.split(/[/?#]/)[0]
  s = s.replace(/^[^@]*@/, '').replace(/:\d+$/, '')
  s = s.replace(/^\*\./, '').replace(/^\.+|\.+$/g, '').replace(/^www\./, '')
  if (s.length > 253 || !/^(?!-)[a-z0-9-]{1,63}(?<!-)(\.(?!-)[a-z0-9-]{1,63}(?<!-))+$/.test(s)) return undefined
  // An IPv4 address isn't a site: its name never goes through DNS.
  if (/^[\d.]+$/.test(s)) return undefined
  return s
}

/** Every domain the sites cover, companions included, once each. */
export function siteDomains(sites: string[]): string[] {
  return [...new Set(sites.flatMap((s) => [s, ...(SITE_COMPANIONS[s] ?? [])]))]
}
