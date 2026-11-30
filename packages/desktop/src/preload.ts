import { contextBridge, ipcRenderer } from 'electron';

contextBridge.exposeInMainWorld('efbDesktop', {
  isDesktop: true,
  hideWindow: () => ipcRenderer.send('efb:hide'),
  toggleClickThrough: () => ipcRenderer.send('efb:toggle-click-through'),
  setSizePreset: (preset: 'compact' | 'standard' | 'wide') => ipcRenderer.send('efb:set-size', preset),
  getHotkeys: () => ipcRenderer.invoke('efb:get-hotkeys'),
  openMapsDir: () => ipcRenderer.invoke('efb:open-maps-dir'),
  onClickThroughChanged: (cb: (enabled: boolean) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, enabled: boolean) => cb(enabled);
    ipcRenderer.on('efb:click-through-changed', listener);
    return () => {
      ipcRenderer.removeListener('efb:click-through-changed', listener);
    };
  }
});
