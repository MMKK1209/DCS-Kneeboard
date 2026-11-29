import fs from 'node:fs';
import path from 'node:path';
import { app, BrowserWindow, globalShortcut, ipcMain, Menu, nativeImage, screen, Tray } from 'electron';

interface DesktopConfig {
  server: { port: number };
  desktop: {
    toggleHotkey: string;
    clickThroughHotkey: string;
    ghostOpacity: number;
    defaultWidth: number;
    defaultHeight: number;
  };
}

const DEFAULT_CONFIG: DesktopConfig = {
  server: { port: 8420 },
  desktop: {
    toggleHotkey: 'Alt+K',
    clickThroughHotkey: 'Alt+L',
    ghostOpacity: 0.55,
    defaultWidth: 460,
    defaultHeight: 680
  }
};

function loadConfig(): DesktopConfig {
  const repoRoot = path.resolve(__dirname, '..', '..', '..');
  const candidates = [
    path.join(repoRoot, 'data', 'config.json'),
    path.join(repoRoot, 'data', 'config.example.json')
  ];
  for (const file of candidates) {
    if (fs.existsSync(file)) {
      try {
        const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
        return {
          server: { ...DEFAULT_CONFIG.server, ...(parsed.server ?? {}) },
          desktop: { ...DEFAULT_CONFIG.desktop, ...(parsed.desktop ?? {}) }
        };
      } catch {
        // fallback to defaults
      }
    }
  }
  return DEFAULT_CONFIG;
}

const SIZE_PRESETS: Record<'compact' | 'standard' | 'wide', [number, number]> = {
  compact: [390, 560],
  standard: [460, 680],
  wide: [780, 620]
};

let mainWindow: BrowserWindow | null = null;
let tray: Tray | null = null;
let clickThroughEnabled = false;
const config = loadConfig();

function applyClickThrough(enabled: boolean) {
  clickThroughEnabled = enabled;
  if (!mainWindow || mainWindow.isDestroyed()) return;
  mainWindow.setIgnoreMouseEvents(enabled, { forward: true });
  mainWindow.setOpacity(enabled ? config.desktop.ghostOpacity : 1.0);
  mainWindow.webContents.send('efb:click-through-changed', enabled);
}

function toggleWindowVisibility() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  if (mainWindow.isVisible()) {
    mainWindow.hide();
  } else {
    mainWindow.show();
    mainWindow.setAlwaysOnTop(true, 'screen-saver');
  }
}

async function resolveTargetUrl(): Promise<{ type: 'url' | 'file'; target: string }> {
  if (process.env.EFB_URL) {
    return { type: 'url', target: process.env.EFB_URL };
  }

  const probeUrls = [
    `http://127.0.0.1:${config.server.port}/api/health`,
    'http://127.0.0.1:5173'
  ];

  for (const probe of probeUrls) {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 600);
      const res = await fetch(probe, { signal: controller.signal });
      clearTimeout(timer);
      if (res.ok) {
        const base = probe.replace(/\/api\/health$/, '');
        return { type: 'url', target: base };
      }
    } catch {
      // Try next candidate
    }
  }

  const localIndex = path.resolve(__dirname, '..', '..', 'web', 'dist', 'index.html');
  return { type: 'file', target: localIndex };
}

function createTray() {
  // Simple 16x16 aviation slate icon embedded via data URL (zero external files)
  const svgIcon =
    'data:image/svg+xml;base64,' +
    Buffer.from(
      '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16"><rect width="16" height="16" rx="4" fill="#14171c"/><path d="M8 2L10 7L14 10L10 9.5L9.5 14L8 13L6.5 14L6 9.5L2 10L6 7Z" fill="#38bdf8"/></svg>'
    ).toString('base64');
  tray = new Tray(nativeImage.createFromDataURL(svgIcon));
  tray.setToolTip(`Viper EFB (${config.desktop.toggleHotkey} 显隐 / ${config.desktop.clickThroughHotkey} 穿透)`);

  const menu = Menu.buildFromTemplate([
    { label: `显示/隐藏平板 (${config.desktop.toggleHotkey})`, click: toggleWindowVisibility },
    {
      label: `切换鼠标穿透 (${config.desktop.clickThroughHotkey})`,
      click: () => applyClickThrough(!clickThroughEnabled)
    },
    { type: 'separator' },
    { label: '紧凑尺寸 (390×560)', click: () => mainWindow?.setSize(...SIZE_PRESETS.compact) },
    { label: '标准平板 (460×680)', click: () => mainWindow?.setSize(...SIZE_PRESETS.standard) },
    { label: '宽屏分栏 (780×620)', click: () => mainWindow?.setSize(...SIZE_PRESETS.wide) },
    { type: 'separator' },
    { label: '退出 Viper EFB', click: () => app.quit() }
  ]);
  tray.setContextMenu(menu);
  tray.on('click', toggleWindowVisibility);
}

async function createWindow() {
  const display = screen.getPrimaryDisplay();
  const { width: workW, height: workH } = display.workAreaSize;
  const winW = config.desktop.defaultWidth;
  const winH = config.desktop.defaultHeight;

  mainWindow = new BrowserWindow({
    width: winW,
    height: winH,
    x: Math.max(20, workW - winW - 24),
    y: Math.max(20, workH - winH - 24),
    minWidth: 340,
    minHeight: 460,
    frame: false,
    transparent: true,
    hasShadow: false,
    resizable: true,
    alwaysOnTop: true,
    skipTaskbar: false,
    backgroundColor: '#00000000',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false
    }
  });

  mainWindow.setAlwaysOnTop(true, 'screen-saver');

  const resolved = await resolveTargetUrl();
  if (resolved.type === 'url') {
    await mainWindow.loadURL(resolved.target);
  } else {
    await mainWindow.loadFile(resolved.target);
  }
}

app.whenReady().then(async () => {
  await createWindow();
  createTray();

  ipcMain.on('efb:hide', () => mainWindow?.hide());
  ipcMain.on('efb:toggle-click-through', () => applyClickThrough(!clickThroughEnabled));
  ipcMain.on('efb:set-size', (_ev, preset: 'compact' | 'standard' | 'wide') => {
    const dims = SIZE_PRESETS[preset];
    if (dims) mainWindow?.setSize(dims[0], dims[1]);
  });
  ipcMain.handle('efb:get-hotkeys', () => ({
    toggleHotkey: config.desktop.toggleHotkey,
    clickThroughHotkey: config.desktop.clickThroughHotkey
  }));

  globalShortcut.register(config.desktop.toggleHotkey, toggleWindowVisibility);
  globalShortcut.register(config.desktop.clickThroughHotkey, () => applyClickThrough(!clickThroughEnabled));
});

app.on('will-quit', () => {
  globalShortcut.unregisterAll();
});

app.on('window-all-closed', () => {
  app.quit();
});
