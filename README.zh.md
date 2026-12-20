<div align="center">

<a href="https://github.com/m4hdisa/Bridge-app/releases/latest"><img src="docs/hero-zh.png" alt="Bridge：适用于 Windows 和 Android 的免费 VPN。12 个国家的 Free WARP、Firefox VPN、分应用代理，以及自有 V2Ray / Xray 配置"></a>

# Bridge：适用于 Windows 和 Android 的免费 VPN

**12 个国家的 Free WARP 和 33 个国家的 Firefox VPN，无需寻找配置。支持分应用代理（Per-App），也是一个完整的 V2Ray / Xray / sing-box 客户端，可用于你自己的服务器。专为突破严格的网络封锁而设计。**

[![Download for Windows](https://img.shields.io/badge/Download-Windows-2563eb?style=for-the-badge&logo=data:image/svg%2bxml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHZpZXdCb3g9IjAgMCAyNCAyNCI+PHBhdGggZmlsbD0id2hpdGUiIGQ9Ik0yIDQuNWw4LjUtMS4ydjguMkgyek0xMS41IDMuMkwyMiAxLjh2OS43SDExLjV6TTIgMTIuNWg4LjV2OC4yTDIgMTkuNXpNMTEuNSAxMi41SDIydjkuN2wtMTAuNS0xLjR6Ii8+PC9zdmc+)](https://github.com/m4hdisa/Bridge-app/releases/latest)
[![Download for Android](https://img.shields.io/badge/Download-Android-16a34a?style=for-the-badge&logo=android&logoColor=white)](https://github.com/m4hdisa/Bridge-Android/releases/latest)
[![Star Bridge on GitHub](https://img.shields.io/github/stars/m4hdisa/Bridge-app?style=for-the-badge&logo=github&label=Star&color=f5b301)](https://github.com/m4hdisa/Bridge-app/stargazers)

[![Windows version](https://img.shields.io/github/v/release/m4hdisa/Bridge-app?label=Windows&color=2563eb)](https://github.com/m4hdisa/Bridge-app/releases/latest)
[![Android version](https://img.shields.io/github/v/release/m4hdisa/Bridge-Android?label=Android&color=16a34a)](https://github.com/m4hdisa/Bridge-Android/releases/latest)
[![Downloads](https://img.shields.io/github/downloads/m4hdisa/Bridge-app/total?label=downloads&color=64748b)](https://github.com/m4hdisa/Bridge-app/releases)
[![License](https://img.shields.io/github/license/m4hdisa/Bridge-app?color=64748b)](LICENSE)
[![Telegram](https://img.shields.io/badge/Telegram-Bridge__solution-229ED9?logo=telegram&logoColor=white)](https://t.me/Bridge_solution)

[English](README.md) · [فارسی](README.fa.md) · [Русский](README.ru.md) · **中文**

⭐ **如果 Bridge 帮你连上了网，请点个 Star。** 这样其他寻找免费 VPN 的人也能更容易找到它。

</div>

> [!NOTE]
> 程序界面为**英语和波斯语**。本页是中文译文，所有功能的详细说明请看[英文版](README.md)。

## 下载

| | 系统 | 下载 | 说明 |
|---|---|---|---|
| **Windows** | Windows 10 / 11，x64 | [**下载 Windows 版 Bridge**](https://github.com/m4hdisa/Bridge-app/releases/latest) | `Bridge.Setup.x.y.z.exe`，之后会自动更新。 |
| **Android** | Android 7+ | [**下载 Android 版 Bridge**](https://github.com/m4hdisa/Bridge-Android/releases/latest) | `arm64-v8a` 适合几乎所有手机。[源代码](https://github.com/m4hdisa/Bridge-Android) |

升级时直接覆盖安装旧版本即可，服务器和设置都会保留。Per-App 和 Full VPN 模式需要管理员权限，Bridge 会在需要时提供 **Restart as admin** 按钮。

## Bridge 是什么

Bridge 是一款**免费、开源的 VPN 应用**，面向网络受到过滤的用户。你不需要购买服务器，也不需要到处找配置：打开程序，选择 **Free WARP** 或 **Firefox VPN**，然后点 Connect。如果你有自己的服务器，Bridge 也是一个完整的 **V2Ray / Xray / sing-box 客户端**，支持 VLESS、VMess、Trojan、Shadowsocks、Hysteria2 和 TUIC 的链接与订阅。

Bridge 是针对伊朗的网络过滤开发和测试的。我们无法保证每种方式都能在你的网络中使用，所以它内置了多种不同的连接方式。

| 你想要… | 选择 | 费用 |
|---|---|---|
| 直接上网，无需任何设置 | **Free WARP**（Cloudflare） | 免费，无需账户 |
| 从其他国家出口，打开屏蔽你所在国家的网站 | **Free WARP + Psiphon**：12 个国家 | 免费，无需账户 |
| WARP 被封时的另一种免费方式 | **Firefox VPN**：Mozilla 在 33 个国家的代理 | 免费 Mozilla 账户 |
| 使用你已有的服务器 | **自有配置**：VLESS、VMess、Trojan、Shadowsocks、Hysteria2、TUIC | 你的服务器 |
| 只让部分应用（浏览器、Telegram）走 VPN | **Per-App** 模式 | 免费 |

## 截图

### Windows

| 主界面 | Free WARP 位置 |
|---|---|
| ![Bridge 主界面，通过 Free WARP 连接](docs/dashboard.png) | ![Free WARP：Fastest、Iran，或通过 Psiphon 的 12 个国家之一](docs/servers.png) |
| **Firefox VPN：33 个国家，显示延迟** | **WARP speed finder** |
| ![Firefox VPN：Mozilla 账户和 33 个位置及各自延迟](docs/firefox-locations.png) | ![WARP speed finder 正在测量每种连接方式](docs/speed-finder.png) |

### Android

<p align="center">
<img src="docs/android-home.png" width="200" alt="Android 版 Bridge：通过 Free WARP 连接，显示路线地图">
<img src="docs/android-locations.png" width="200" alt="Android 版 Bridge：Free WARP 位置">
<img src="docs/android-firefox.png" width="200" alt="Android 版 Bridge：通过 Firefox VPN 连接">
<img src="docs/android-firefox-accounts.png" width="200" alt="Android 版 Bridge：Mozilla 账户和带延迟的 Firefox VPN 位置">
</p>

## 功能

- **Free WARP：** 无需配置、订阅或账户的 Cloudflare WARP。每次连接时，Bridge 会**同时尝试多种方式**（基于 HTTP/3 和 HTTP/2 的 MASQUE、TLS 分片的 HTTP/2、IPv6），并保留最快的一种。
- **12 个国家的 Free WARP：** Bridge 在 WARP 内运行 [Psiphon](https://github.com/Psiphon-Labs/psiphon-tunnel-core)，让流量从你选择的国家出口：德国、荷兰、英国、法国、瑞典、芬兰、瑞士、奥地利、加拿大、美国、日本或新加坡。
- **WARP 被干扰时：** Bridge 会自动重连，换用“干净”的服务器名称（SNI），还能在你的网络中搜索可用名称（**SNI finder**）。**WARP speed finder** 测量每种方式的速度并记住最快的一种。
- **Firefox VPN：** Firefox 内置的 Mozilla 免费代理。用免费的 Mozilla 账户登录；每个账户有独立的月流量，用完后 Bridge 会自动切换到下一个账户。33 个国家，每个都显示延迟。
- **Per-App：** 只有你选择的应用走 VPN。安装 Per-App 驱动后完全不需要 VPN 网卡，连接或切换服务器都不会打断游戏。
- **四种模式：** Per-App、Full VPN、系统代理，或仅在 `127.0.0.1:2080` 提供本地 SOCKS5/HTTP 代理。
- **自有服务器：** 基于 [sing-box](https://github.com/SagerNet/sing-box) 或 [Xray-core](https://github.com/XTLS/Xray-core) 的 VLESS（Reality、XTLS Vision、xhttp）、VMess、Trojan、Shadowsocks、Hysteria2、TUIC，支持订阅，以及 JSON 格式的 Xray / sing-box / Clash 配置和 BPB 面板。
- **Auto：** 在后台测试所有服务器的延迟，并连接最快的一个。

## 从源代码构建

需要 Windows 上的 Node.js 22+ 和 Go 1.26+。

```bash
npm install
npm run fetch-core
npm run dev
npm run dist
```

## 第三方软件

安装包包含 [sing-box](https://github.com/SagerNet/sing-box)（GPL-3.0）、[Xray-core](https://github.com/XTLS/Xray-core)（MPL-2.0）、[Aether](https://github.com/CluvexStudio/Aether)（AGPL-3.0）及其中的 [Psiphon](https://github.com/Psiphon-Labs/psiphon-tunnel-core)（GPL-3.0），以及用于 Firefox VPN 的 [Arman VPN](https://github.com/armanlife/arman-vpn-client) 核心（GPL-3.0）。它们都未经修改，作为独立程序运行。完整列表和许可证见[英文版](README.md#third-party-software)。

Tor 网络使用 Tor Project 官方的 Tor Expert Bundle（BSD 许可证），同样未经修改。Bridge 与 Cloudflare、Psiphon Inc.、Mozilla、Opera、VeePN 或 The Tor Project 均无关联。Firefox 和 Firefox 标志是 Mozilla Foundation 的商标；Bridge 并非由 Mozilla 制作或认可。

## 许可证

Bridge 采用 [GNU General Public License v3.0](LICENSE) 许可证。

并按 GPL 第 7 条附加了[附加条款](ADDITIONAL-TERMS.md)：任何副本或修改版都必须在 README、下载页和应用的“关于”页面保留 "Based on Bridge by m4hdisa: https://github.com/m4hdisa/Bridge-app"，不得声称是他人的原创作品，并且必须使用自己的名称和图标。请通过在 GitHub 上 fork 来复制 Bridge。
