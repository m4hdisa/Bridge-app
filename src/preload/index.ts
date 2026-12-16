import { contextBridge, ipcRenderer } from 'electron'
import type { BridgeApi } from '../shared/types'

const invoke = (channel: string) => (...args: unknown[]) => ipcRenderer.invoke(channel, ...args)

function subscribe<T>(channel: string) {
  return (cb: (payload: T) => void) => {
    const listener = (_e: unknown, payload: T) => cb(payload)
    ipcRenderer.on(channel, listener)
    return () => ipcRenderer.removeListener(channel, listener)
  }
}

const api: BridgeApi = {
  getState: invoke('getState'),
  getStatus: invoke('getStatus'),
  getLogs: invoke('getLogs'),
  importText: invoke('importText'),
  importClipboard: invoke('importClipboard'),
  removeServer: invoke('removeServer'),
  selectServer: invoke('selectServer'),
  setServerEngine: invoke('setServerEngine'),
  addWarpServer: invoke('addWarpServer'),
  setWarpMethod: invoke('setWarpMethod'),
  findWarpConfigs: invoke('findWarpConfigs'),
  diagnoseWarp: invoke('diagnoseWarp'),
  stopWarpDiagnosis: invoke('stopWarpDiagnosis'),
  getWarpNames: invoke('getWarpNames'),
  setWarpName: invoke('setWarpName'),
  findWarpNames: invoke('findWarpNames'),
  forgetWarpName: invoke('forgetWarpName'),
  findWarpSpeed: invoke('findWarpSpeed'),
  getWarpSpeed: invoke('getWarpSpeed'),
  forgetWarpSpeed: invoke('forgetWarpSpeed'),
  firefoxInfo: invoke('firefoxInfo'),
  firefoxSignIn: invoke('firefoxSignIn'),
  firefoxSignInStep: invoke('firefoxSignInStep'),
  firefoxSignInAnswer: invoke('firefoxSignInAnswer'),
  firefoxSignInCancel: invoke('firefoxSignInCancel'),
  firefoxRemoveAccount: invoke('firefoxRemoveAccount'),
  firefoxPingLocations: invoke('firefoxPingLocations'),
  addFirefoxServer: invoke('addFirefoxServer'),
  setFirefoxLocation: invoke('setFirefoxLocation'),
  setFirefoxPsiphon: invoke('setFirefoxPsiphon'),
  onWarpDiagnosis: subscribe('warpDiagnosis'),
  onFirefoxInfo: subscribe('firefoxInfo'),
  onWarpSpeed: subscribe('warpSpeed'),
  shareWarp: invoke('shareWarp'),
  setWarpKey: invoke('setWarpKey'),
  clearWarpKey: invoke('clearWarpKey'),
  testLatency: invoke('testLatency'),
  addSubscription: invoke('addSubscription'),
  updateSubscription: invoke('updateSubscription'),
  removeSubscription: invoke('removeSubscription'),
  addPublicConfigs: invoke('addPublicConfigs'),
  updateSettings: invoke('updateSettings'),
  saveAppRule: invoke('saveAppRule'),
  removeAppRule: invoke('removeAppRule'),
  setVpnSites: invoke('setVpnSites'),
  listProcesses: invoke('listProcesses'),
  pickExe: invoke('pickExe'),
  connect: invoke('connect'),
  disconnect: invoke('disconnect'),
  checkHealth: invoke('checkHealth'),
  getSpeedTest: invoke('getSpeedTest'),
  runSpeedTest: invoke('runSpeedTest'),
  stopSpeedTest: invoke('stopSpeedTest'),
  onSpeedTest: subscribe('speedTest'),
  findMtu: invoke('findMtu'),
  isAdmin: invoke('isAdmin'),
  relaunchAsAdmin: invoke('relaunchAsAdmin'),
  perAppDriver: invoke('perAppDriver'),
  installPerAppDriver: invoke('installPerAppDriver'),
  onState: subscribe('state'),
  onStatus: subscribe('status'),
  onStats: subscribe('stats'),
  onLogs: subscribe('logs'),
  getUpdate: invoke('getUpdate'),
  checkUpdate: invoke('checkUpdate'),
  installUpdate: invoke('installUpdate'),
  openUpdatePage: invoke('openUpdatePage'),
  onUpdate: subscribe('update')
} as BridgeApi

contextBridge.exposeInMainWorld('bridge', api)
