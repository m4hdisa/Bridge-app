// What differs between Windows and Linux when Bridge starts and names programs.
import { spawn, type ChildProcess, type SpawnOptions } from 'node:child_process'

export const WINDOWS = process.platform === 'win32'
export const LINUX = process.platform === 'linux'
/** For messages: whose DNS cache, whose proxy. */
export const OS_NAME = LINUX ? 'Linux' : 'Windows'

/** A program's file name here: "xray" is xray.exe on Windows. */
export const exeName = (name: string) => (WINDOWS ? `${name}.exe` : name)

/** The last part of a program's path, whichever system the path is from. */
export function fileName(path: string): string {
  return path.split(path.startsWith('/') ? '/' : '\\').pop() || path
}

/**
 * Starts one of Bridge's engines. On Windows this is spawn with no console window. On Linux the
 * engine leads a process group of its own, and kill() ends all of it at once, as taskkill /T /F does
 * on Windows: Aether's Psiphon would otherwise live on and keep its data file locked.
 */
export function spawnEngine(exe: string, args: string[], options: SpawnOptions = {}): ChildProcess {
  if (WINDOWS) return spawn(exe, args, { windowsHide: true, ...options })
  const child = spawn(exe, args, { ...options, detached: true })
  const { pid } = child
  if (!pid) return child
  child.kill = () => {
    try {
      return process.kill(-pid, 'SIGKILL')
    } catch {
      return false
    }
  }
  // It ended by itself: whatever it started goes with it.
  child.prependOnceListener('exit', () => child.kill())
  return child
}
