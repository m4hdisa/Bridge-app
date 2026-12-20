<div align="center">

<a href="https://github.com/m4hdisa/Bridge-app/releases/latest"><img src="docs/hero.png" alt="Bridge: a free VPN for Windows and Android. Free WARP in 12 countries, Firefox VPN, Per-App routing and your own V2Ray / Xray configs"></a>

# Bridge: free VPN for Windows and Android

**Free WARP in 12 countries and Firefox VPN in 33, with no config to find. Per-App routing, and a V2Ray / Xray / sing-box client for your own servers. Made to get through heavy internet filtering, such as Iran's.**

[![Download for Windows](https://img.shields.io/badge/Download-Windows-2563eb?style=for-the-badge&logo=data:image/svg%2bxml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHZpZXdCb3g9IjAgMCAyNCAyNCI+PHBhdGggZmlsbD0id2hpdGUiIGQ9Ik0yIDQuNWw4LjUtMS4ydjguMkgyek0xMS41IDMuMkwyMiAxLjh2OS43SDExLjV6TTIgMTIuNWg4LjV2OC4yTDIgMTkuNXpNMTEuNSAxMi41SDIydjkuN2wtMTAuNS0xLjR6Ii8+PC9zdmc+)](https://github.com/m4hdisa/Bridge-app/releases/latest)
[![Download for Android](https://img.shields.io/badge/Download-Android-16a34a?style=for-the-badge&logo=android&logoColor=white)](https://github.com/m4hdisa/Bridge-Android/releases/latest)
[![Star Bridge on GitHub](https://img.shields.io/github/stars/m4hdisa/Bridge-app?style=for-the-badge&logo=github&label=Star&color=f5b301)](https://github.com/m4hdisa/Bridge-app/stargazers)

[![Windows version](https://img.shields.io/github/v/release/m4hdisa/Bridge-app?label=Windows&color=2563eb)](https://github.com/m4hdisa/Bridge-app/releases/latest)
[![Android version](https://img.shields.io/github/v/release/m4hdisa/Bridge-Android?label=Android&color=16a34a)](https://github.com/m4hdisa/Bridge-Android/releases/latest)
[![Downloads](https://img.shields.io/github/downloads/m4hdisa/Bridge-app/total?label=downloads&color=64748b)](https://github.com/m4hdisa/Bridge-app/releases)
[![License](https://img.shields.io/github/license/m4hdisa/Bridge-app?color=64748b)](LICENSE)
[![Telegram](https://img.shields.io/badge/Telegram-Bridge__solution-229ED9?logo=telegram&logoColor=white)](https://t.me/Bridge_solution)

**English** · [فارسی](README.fa.md) · [Русский](README.ru.md) · [中文](README.zh.md)

⭐ **If Bridge gets you online, star it.** Stars help other people looking for a free VPN find it.

</div>

## Download

| | Platform | Get it | Notes |
|---|---|---|---|
| **Windows** | Windows 10 / 11, x64 | [**Download Bridge for Windows**](https://github.com/m4hdisa/Bridge-app/releases/latest) | `Bridge.Setup.x.y.z.exe`. Updates itself after that. |
| **Android** | Android 7+ | [**Download Bridge for Android**](https://github.com/m4hdisa/Bridge-Android/releases/latest) | `arm64-v8a` fits almost every phone. [Source](https://github.com/m4hdisa/Bridge-Android) |

Install over an older version to update; your servers and settings are kept. After that, Bridge shows **Install and restart** when a new version is out.

Per-App and Full VPN modes need administrator rights. Bridge offers a **Restart as admin** button when needed.

## What Bridge is

Bridge is a **free, open-source VPN app** for people whose internet is filtered. You don't need to buy a server or hunt for configs: open it, pick **Free WARP** or **Firefox VPN**, and press Connect. When you do have servers of your own, Bridge is also a full **V2Ray / Xray / sing-box client** for VLESS, VMess, Trojan, Shadowsocks, Hysteria2 and TUIC links and subscriptions.

It is built and tested against Iran's filtering, and the interface is in **English and Persian**.

| You want to… | Use | Cost |
|---|---|---|
| Just get online, no setup | **Free WARP** (Cloudflare) | Free, no account |
| Leave from another country, so sites that block your country open | **Free WARP + Psiphon**: 12 countries | Free, no account |
| Another free way in when WARP is blocked | **Firefox VPN**: Mozilla's proxies in 33 countries | Free Mozilla account |
| More free ways, or the hardest one to block | **Opera**, **VeePN**, **Tor** | Free, no account |
| Hide one tunnel inside another | **Combined tunnel**: for example WARP inside Opera, or Tor inside WARP | Free |
| Find out what works best on your internet | **Full test**: opens every way, checks blocked sites, speed, calls and cuts | Free |
| Use servers you already have | **Your own configs**: VLESS, VMess, Trojan, Shadowsocks, Hysteria2, TUIC | Your server |
| Send only some apps (a browser, Telegram) through the VPN | **Per-App** mode | Free |

## Screenshots

### Windows

| Dashboard | Free WARP locations |
|---|---|
| ![Bridge dashboard, connected through Free WARP](docs/dashboard.png) | ![Free WARP: Fastest, Iran, or one of 12 countries through Psiphon](docs/servers.png) |
| **Firefox VPN in 33 countries, with pings** | **WARP speed finder** |
| ![Firefox VPN: Mozilla account and 33 locations, each with its ping](docs/firefox-locations.png) | ![WARP speed finder measuring each way into Free WARP](docs/speed-finder.png) |
| **Per-App: pick the apps that use the VPN** | **In Persian** |
| ![Apps page: each app set to VPN, Direct or Block](docs/apps.png) | ![Bridge dashboard in Persian](docs/dashboard-fa.png) |

### Android

<p align="center">
<img src="docs/android-home.png" width="200" alt="Bridge for Android: connected through Free WARP with a map of the route">
<img src="docs/android-locations.png" width="200" alt="Bridge for Android: Free WARP locations">
<img src="docs/android-firefox.png" width="200" alt="Bridge for Android: connected through Firefox VPN">
<img src="docs/android-firefox-accounts.png" width="200" alt="Bridge for Android: Mozilla accounts and Firefox VPN locations with pings">
</p>

## At a glance

> [!TIP]
> **Free, and in 12 countries.** Free WARP needs no config, no subscription and no account. Pick a **location**: Germany, Netherlands, United Kingdom, France, Sweden, Finland, Switzerland, Austria, Canada, United States, Japan or Singapore, and Bridge connects you there for free.

- **Free WARP:** Cloudflare WARP with no config, no subscription and no account to make. [More below](#free-warp-no-config-needed).
- **Free WARP in 12 countries:** pick a country and leave from outside Iran, so sites that refuse Iranian users open. [More below](#free-warp--psiphon-an-exit-outside-iran).
- **Firefox VPN in 33 countries:** Mozilla's free proxies, with a free Mozilla account. [More below](#firefox-vpn-mozillas-free-proxies).
- **Per-App routing:** only the apps you choose use the VPN. With the Per-App driver there is no VPN adapter at all, so connecting or switching servers never interrupts a game.
- **Your own servers:** VLESS, VMess, Trojan, Shadowsocks, Hysteria2 and TUIC, on [sing-box](https://github.com/SagerNet/sing-box) or [Xray-core](https://github.com/XTLS/Xray-core), with subscriptions.
- **English and Persian**, right to left in Persian.

News and updates: [**t.me/Bridge_solution**](https://t.me/Bridge_solution)

---

## Free WARP: no config needed

> [!TIP]
> **No server? Start here.** Open **Servers**, find the **Free WARP** card, press **Use**, then **Connect** on the Dashboard. That's all.

Bridge connects to **Cloudflare WARP** through the [Aether](https://github.com/CluvexStudio/Aether) core. Each time you connect, it **tries several ways through your network at once** and keeps the fastest one that works. The first connect can take up to a minute; a saved config connects in seconds. Sites see a Cloudflare address, and a few of them ask for a captcha.

### Location

**Free WARP isn't stuck in one place.** Choose where your traffic leaves from on the Free WARP card:

| Location | What it does | Speed |
|---|---|---|
| **Fastest** *(default)* | Every fast way at once, keeps the first that works. The exit is usually registered in Iran: **filtering is bypassed**, but sites that block Iranian users may refuse. | Fastest |
| **Iran** | WARP only, the same as Fastest. | Fastest |
| **Any country** | **WARP + Psiphon**, with whatever exit Psiphon has. | Slower |
| **A country** (12 to choose from) | **WARP + Psiphon** with an exit in that country. | Slower |

### The ways Bridge tries

| Way | Runs over | Good for |
|---|---|---|
| **MASQUE over HTTP/3** | UDP (QUIC) | The fastest. Some networks block UDP, often Irancell. |
| **MASQUE over HTTP/2** | TCP | Networks that block QUIC / UDP. |
| **HTTP/2 + fragment** | TCP, split TLS handshake | Networks that reset the handshake, some home internet. |
| **HTTP/2 over IPv6** | TCP over IPv6 | Hamrah-e Aval (MCI), which filters Cloudflare's IPv4 addresses. |
| **Gool** / **MASQUE in MASQUE** | Two hops | Tried by *Find configs*. Sometimes gets a foreign exit, but from Iran usually not. Slow. |
| **HTTP/3 over IPv6** | UDP over IPv6 | Hamrah-e Aval too, and faster than HTTP/2. |
| **WireGuard** | UDP | As fast as HTTP/3 and shows no server name. Gets through on Irancell, usually not on Hamrah-e Aval. It needs an account of its own, which Bridge makes by itself after the first connection. |

### Saved configs and sharing

- **Find configs** tests every way on *your* network, looks for several gateways, measures each one's speed (about 10 MB each) and saves them fastest first. **Connecting to a saved config skips the search and takes seconds.**
- **Share with someone** (the **⋯** menu on the card) copies a link with a WARP account of its own. A friend who can't reach Cloudflare's sign-up copies it and chooses **Add servers → Links from clipboard**.
- **Can't make a WARP account?** When Cloudflare's sign-up is blocked, Bridge tries again with a TLS fragment, then through one of your own servers.

### When the network blocks WARP

**Bridge reconnects WARP by itself.** After two failed health checks in a row (about 40 s), if your own internet still works, Bridge opens a new tunnel. When that keeps failing it waits longer before each next try: **1, 2, 5, then 10 minutes**, so it doesn't hammer the network.

**The server name.** Iran's firewall lets a WARP tunnel connect and then cuts it when the tunnel shows a server name it has learned, such as Aether's `www.cloudflare.com`. Bridge shows `chatgpt.com` instead, and moves on to the next clean name by itself when the firewall learns the one in use.

- **Network test** (the stethoscope on the Free WARP card) shows where WARP is blocked on your network and which names get through. You can also type a name of your own, test it, or use it straight away.
- **SNI finder** (Tools) checks dozens of names on your network and keeps the clean ones; Free WARP moves through those first.
- **WARP speed finder** (Tools) measures the download of each way in (HTTP/2, HTTP/2 with a split ClientHello, HTTP/3, WireGuard) with your best clean names, keeps the fastest that isn't cut within half a minute, and Fastest connects with it on the same Cloudflare gateway.

> [!NOTE]
> If no name gets through, the firewall is blocking WARP itself. Try another network (a mobile hotspot, for example), a location through Psiphon, or a server of your own.

### Your own WARP+ key

Have a **WARP+** subscription? Press the **key icon** on the Free WARP card and paste the key from the 1.1.1.1 app (**Menu → Account → Key**). It goes only to Cloudflare; Bridge doesn't keep it. One key works on up to five devices. WARP+ can be faster, but it **doesn't make WARP harder to block**.

---

## Free WARP + Psiphon: an exit outside Iran

> [!IMPORTANT]
> **From Iran, WARP usually exits in Iran, even with two hops.** To leave from another country, choose a **country** (or **Any country**) under **Location** on the Free WARP card.

Bridge runs **[Psiphon](https://github.com/Psiphon-Labs/psiphon-tunnel-core) inside WARP**: WARP gets through the filtering, and Psiphon carries your traffic out of another country. Sites that refuse Iranian users open.

| | What to expect |
|---|---|
| **Countries** | Germany, Netherlands, United Kingdom, France, Sweden, Finland, Switzerland, Austria, Canada, United States, Japan, Singapore, or **Any country**. Psiphon decides which it really has at any time. |
| **Connecting** | Up to **a minute and a half** longer than WARP alone. |
| **Speed** | Slower than WARP alone. |
| **Calls and games** | Ones that use **UDP may not work**. |
| **If Psiphon can't connect** | Bridge **connects with Fastest instead**, so you are never left offline. |
| **Privacy** | Your traffic passes through the Psiphon network. |

Bridge runs the official, unmodified `psiphon-tunnel-core.exe` from the Aether release. Bridge is **not affiliated with Psiphon Inc.** or with Cloudflare.

---

## Firefox VPN: Mozilla's free proxies

Another free way in, for when WARP doesn't get through. On the **Servers** page choose **Add servers → Firefox VPN**, then **Add account** and sign in with a **Mozilla account** (free at accounts.firefox.com). If Mozilla asks for a code from your email, a two-step code or a CAPTCHA, Bridge shows it.

- **Data:** each account has its own **monthly allowance**; the card shows what's left and when it resets. Add more accounts and Bridge moves on to the next when one runs out.
- **Location:** Recommended (Mozilla picks), or one of **33 countries** across Europe, the Americas, Asia, Africa and Oceania. **Test ping** shows each one's ping while you are connected.
- **From Iran:** Mozilla refuses Iranian addresses, so the connection goes through a shared relay first.

It runs through the core of [Arman VPN](https://github.com/armanlife/arman-vpn-client) (GPL-3.0), unmodified, as a separate program. Your password goes only to Mozilla. Bridge and Arman VPN are **not made, owned, sponsored or endorsed by Mozilla**, and Mozilla may stop this working at any time. Firefox and the Firefox logo are trademarks of the Mozilla Foundation.

---

## For days when the internet is cut off

Hidden until you need it: turn on *Ways for days when the internet is cut off* under Settings, and the section appears on the Servers page. If a connection fails, the Dashboard offers emergency mode either way.

- **Emergency mode:** one choice that tries every way Bridge has, several at once, until one carries real traffic. When that one dies, it moves to the next without disconnecting.
- **Get ready:** one button brings your subscriptions, public configs, Tor bridges and DNS servers up to date, and shows what would be there if the internet closed now. It also saves **a kit** to a USB stick: your own file (private), one for friends with nothing of yours in it, and Bridge's installer.
- **Ways you set up once, beforehand.** Emergency mode then uses them by itself:
  - **Psiphon through a friend:** someone you trust abroad runs Psiphon's [Conduit](https://conduit.psiphon.ca) and sends you their pairing link.
  - **Google relay:** a script in your own Google account fetches web pages for browsers, as long as Google opens. It needs a certificate on your computer; Bridge says what that means before you install it.
  - **DNS tunnel:** to a server and domain of your own abroad, hidden in DNS questions. Slow, but often the last way that works. Bridge finds the DNS servers that still reach it.
  - **Your own server on Cloudflare:** paste a token, and Bridge makes the server in your free Cloudflare account.

Google's and Cloudflare's terms don't allow this use of an account, so use one you need for nothing else.

## All features

<details open>
<summary><b>Connecting</b></summary>

- **Protocols:** VLESS (Reality, XTLS Vision, xhttp, VLESS Encryption), VMess, Trojan, Shadowsocks, Hysteria2, TUIC.
- **Two cores:** [sing-box](https://github.com/SagerNet/sing-box) runs everything it supports, and [Xray-core](https://github.com/XTLS/Xray-core) takes over the configs sing-box can't run (xhttp, VLESS Encryption, HTTP header over TCP). Bridge picks the core automatically, and you can change it per server.
- **Four connection modes:**
  - **Per-App**: only the apps you choose use the VPN. With the optional Per-App driver (one click on the Apps page) it works like Proxifier: no VPN adapter, so connecting, disconnecting or switching servers never interrupts other apps, such as games.
  - **Full VPN**: the whole system goes through the VPN.
  - **System Proxy**: sets the Windows proxy.
  - **Proxy only**: a local SOCKS5/HTTP proxy on `127.0.0.1:2080`, with no system changes.
- **Share with other devices (LAN):** turn on *Share over LAN* under Settings, and phones, TVs and computers on the same modem or cable use this computer's VPN in every mode. Set their proxy to the address Bridge shows (HTTP or SOCKS5, port 2081). Only your own network gets in, a password is optional, and the other devices can't reach this computer or your modem through it. Devices and apps without a proxy setting stay on their normal internet.
- **Switching servers without reconnecting:** servers that answered their last test are kept ready, so picking another one while connected moves the VPN at once.
- **Auto server:** pings every server in the background. **Auto (best ping)** connects to the fastest one and moves to another if it stops responding.
- **Iranian sites go direct** (`.ir` and the Iran geoip/geosite lists).

</details>

<details open>
<summary><b>Apps and sites</b></summary>

- **App rules:** set each app to VPN, Direct, Other VPN (handed to another VPN tool already running, such as a game booster) or Block. Changes apply instantly, without reconnecting.
- **Sites on the VPN in Per-App:** add a site such as `youtube.com` and it goes through the VPN from any app.
- **Works next to other VPN tools:** when Bridge detects one (WARP, game VPNs such as EZConnect), it keeps its own traffic out of their way, and one click on the Dashboard switches to settings compatible with them.

</details>

<details>
<summary><b>Servers and subscriptions</b></summary>

- **More kinds of subscription:** besides share links, Bridge reads whole Xray, sing-box and Clash config files in JSON, keeping fragment settings. For a [BPB Panel](https://github.com/bia-pain-bache/BPB-Worker-Panel), you can add any of its subscription links or just the panel's own address. WireGuard-only subscriptions aren't imported.
- **Subscriptions:** shows traffic left, days left and config count, and updates automatically. When a panel doesn't send usage headers, Bridge reads usage from the config names.
- **Free public configs (off until you turn them on):** Add servers, Free public configs downloads [a list rebuilt and tested every day](https://github.com/m4hdisa/Bridge-configs) and other public lists from GitHub, tests about 400 configs on your own network and keeps up to 12 that really carry HTTPS, leave outside Iran, answer steadily and open blocked sites. They are ranked by download, upload, ping, lost requests and those sites together, and when the one in use becomes slow, Bridge moves to a better one. **Nobody knows who runs these servers.** They can see your IP address and which sites you open, so use them to get online and for ordinary browsing, not for logins or anything sensitive. Auto only uses them if you have no server of your own. Configs behind Cloudflare come from [a second daily list](https://github.com/m4hdisa/Bridge-configs) moved onto a Cloudflare address that answers from Iran, an idea from [patterniha/Free-Configs](https://github.com/patterniha/Free-Configs). Lists: [Anonymous](https://github.com/4n0nymou3/multi-proxy-config-fetcher), [barry-far](https://github.com/barry-far/V2ray-Config), [MatinGhanbari](https://github.com/MatinGhanbari/v2ray-configs), [Danialsamadi](https://github.com/Danialsamadi/v2go), [Rayan-Config](https://github.com/Rayan-Config/C-Sub), [TGParse](https://github.com/Surfboardv2ray/TGParse), [hamedcode](https://github.com/hamedcode/port-based-v2ray-configs), [nyeinkokoaung404](https://github.com/nyeinkokoaung404/V2ray-Configs), [V2RayAggregator](https://github.com/mahdibland/V2RayAggregator).

</details>

<details>
<summary><b>Status, tools and the rest</b></summary>

- **Live status:** what Bridge is doing while it connects, real latency tests, health charts for the VPN and the direct internet, the VPN exit location with its flag, live speed and per-app traffic.
- **Tools:** a speed test that also shows how much the VPN adapter costs, and an MTU finder for your line. The speed test contacts Cloudflare (speed.cloudflare.com) only when you start it.
- **Discord activity:** shows your connection (server, mode, exit country with its flag) on your Discord profile. Your IP address is never shown. Can be turned off in Settings.
- **English and Persian:** the whole interface, right to left in Persian.
- **Updates:** Bridge checks this repository's releases and installs a new version in one click, after checking it against GitHub's SHA-256. When GitHub is blocked, the download goes through the VPN or any way that opens.

</details>

## Build from source

Requires Node.js 22+ and Go 1.26+ on Windows (put `go` on PATH, or set `GO` to its `go.exe`).

```bash
npm install
npm run fetch-core   # downloads sing-box, Xray, Aether, the Arman VPN core, the Per-App driver and the Iran rule-sets into resources/, builds bridge-perapp.exe
npm run dev          # run the app
npm run dist         # build the installers into dist/
```

`npm run dist` makes two installers. `Bridge Setup <version>.exe` is the one people download: Bridge's own window (`native/setup`, on Windows' WebView2 through [go-webview2](https://github.com/jchv/go-webview2), MIT) with the second one inside it, which it runs silently. `Bridge-Update-<version>.exe` is electron-builder's installer, which `latest.yml` points at, so updates download it and install it as before; it also runs on its own pages on PCs without WebView2.

`npm run dev:ui` runs the interface in a normal browser with a fake backend, so you can work on the UI without touching the network.

Tests (they don't change any network settings):

```bash
npm run typecheck
npm run selftest
```

## Third-party software

The installer bundles these programs. They are downloaded at build time, checked against pinned SHA-256 hashes, and are not part of this repository:

- [sing-box](https://github.com/SagerNet/sing-box), GPL-3.0-or-later. Source: https://github.com/SagerNet/sing-box
- [Xray-core](https://github.com/XTLS/Xray-core), MPL-2.0. Source: https://github.com/XTLS/Xray-core
- [Aether](https://github.com/CluvexStudio/Aether) by CluvexStudio ([Telegram](https://t.me/CluvexStudio)), AGPL-3.0, for the free WARP server, with [Psiphon](https://github.com/Psiphon-Labs/psiphon-tunnel-core) (GPL-3.0) from the same Aether release for WARP + Psiphon. Bridge runs the official `aether.exe` and `psiphon-tunnel-core.exe` unmodified, as a separate program. Source: https://github.com/CluvexStudio/Aether
- [Tor](https://www.torproject.org/) and [lyrebird](https://gitlab.torproject.org/tpo/anti-censorship/pluggable-transports/lyrebird) by the Tor Project (BSD licenses, in `resources/tor/licenses`): the official Tor Expert Bundle, unmodified and checked against a pinned SHA-256 hash, run as a separate program. Tor is a trademark of The Tor Project, which has no part in Bridge and does not endorse it.
- [opera-proxy](https://github.com/Snawoot/opera-proxy) (MIT), whose description of Opera's sign-in Bridge's own `bridge-free.exe` (source in `native/free`) follows, and [VPeeN](https://github.com/SirBNL/VPeeN) (MIT), the same for VeePN. Bridge is not affiliated with Opera or VeePN.
- [MasterDnsVPN](https://github.com/masterking32/MasterDnsVPN) (MIT) for the DNS tunnel and [MasterHttpRelayVPN-RUST](https://github.com/therealaleph/MasterHttpRelayVPN-RUST) (MIT) for the Google relay, both unmodified and run as separate programs.
- [Arman VPN](https://github.com/armanlife/arman-vpn-client) by armanlife, GPL-3.0, for Firefox VPN. Bridge ships its `arman-vpn-core.exe` as `bridge-fox.exe` (renamed, otherwise unmodified) and runs it as a separate program. Source: https://github.com/armanlife/arman-vpn-client
- [Iran sing-box rule-sets](https://github.com/Chocolate4U/Iran-sing-box-rules) by Chocolate4U.
- [Telegram Animated Emojis](https://github.com/Tarikul-Islam-Anik/Telegram-Animated-Emojis) by Tarikul Islam Anik, the animated emoji in the app (the emoji artwork is Telegram's).

For Per-App without the VPN adapter, Bridge has its own `bridge-perapp.exe` (source in `native/perapp`, built with Go 1.26 or newer by `scripts/fetch-core.mjs`), which hands only the chosen apps' connections to Bridge. It is built on [ndisapi-go](https://github.com/wiresock/ndisapi-go) (MIT), the Go library of the [Windows Packet Filter](https://www.ntkernel.com/windows-packet-filter/) driver, and its ProxiFyre example. The installer includes that driver, 3.6.2.1 by NT KERNEL (freeware for non-commercial use; its EULA allows including it in free products and ships with it), unmodified and checked against a pinned SHA-256 hash, and offers to install it on its own page (the Apps page offers the same later), with no download. It stays out of Windows' list of installed apps and goes when Bridge is uninstalled; no other program or service is added. Licenses are in `resources/perapp`.

The app is built with [Electron](https://www.electronjs.org/), React, Tailwind CSS and [shadcn/ui](https://ui.shadcn.com/). Its fonts are [Geist and Geist Mono](https://github.com/vercel/geist-font) by Vercel, SIL Open Font License 1.1 (`src/renderer/src/assets/fonts/Geist-OFL.txt`). The sidebar icons are [Phosphor](https://phosphoricons.com/) (MIT); the rest are [Lucide](https://lucide.dev/) (ISC).

The Persian interface uses **Yekan Bakh** by Reza Bakhtiarifard ([fontiran.com](https://fontiran.com)), a commercial font licensed for the official builds. It is not part of this repository: builds without it (`src/renderer/public/fonts/yekan-bakh/`) fall back to the system font.

## License

Bridge is licensed under the [GNU General Public License v3.0](LICENSE).

It comes with [added terms](ADDITIONAL-TERMS.md), as section 7 of the GPL allows: every copy or changed version must keep the credit "Based on Bridge by m4hdisa: https://github.com/m4hdisa/Bridge-app" in its README, its download page and the app's About screen, may not be presented as someone else's own work, and must have its own name and icon. Please copy Bridge by forking it on GitHub.
