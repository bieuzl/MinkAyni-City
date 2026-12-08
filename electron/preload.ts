import { contextBridge, ipcRenderer } from 'electron';

export interface AylluBridgeApi {
  readonly isDesktop: true;
  readonly platform: NodeJS.Platform;
  getSessionToken(): Promise<string>;
}

const aylluBridge: AylluBridgeApi = Object.freeze({
  isDesktop: true,
  platform: process.platform,
  getSessionToken: (): Promise<string> => ipcRenderer.invoke('ayllu:get-session-token')
});

contextBridge.exposeInMainWorld('aylluBridge', aylluBridge);
