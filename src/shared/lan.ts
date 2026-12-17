// Sharing the VPN with other devices on the same network: a second local proxy that they can reach.
import type { Settings } from './types'

/** The name that goes with the password, when the user sets one. */
export const LAN_USER = 'bridge'

/** The port other devices use: the one after Bridge's own local proxy. */
export function lanPort(settings: Pick<Settings, 'mixedPort'>): number {
  return settings.mixedPort < 65535 ? settings.mixedPort + 1 : settings.mixedPort - 1
}
