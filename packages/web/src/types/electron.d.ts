export interface DesktopBridge {
  isDesktop: boolean;
  hideWindow: () => void;
  toggleClickThrough: () => void;
  setSizePreset: (preset: 'compact' | 'standard' | 'wide') => void;
  onClickThroughChanged: (cb: (enabled: boolean) => void) => () => void;
  getHotkeys: () => Promise<{ toggleHotkey: string; clickThroughHotkey: string }>;
  openMapsDir?: () => Promise<{ ok: boolean; path: string; error?: string }>;
}

declare global {
  interface Window {
    efbDesktop?: DesktopBridge;
  }
}

export {};
