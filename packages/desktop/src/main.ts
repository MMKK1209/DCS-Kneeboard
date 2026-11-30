import fs from 'node:fs';
import path from 'node:path';
import { app, BrowserWindow, globalShortcut, ipcMain, Menu, nativeImage, protocol, screen, shell, Tray } from 'electron';

const APP_SCHEME = 'app';
const APP_HOST = 'efb';
const APP_ENTRY_URL = `${APP_SCHEME}://${APP_HOST}/`;
const REPO_ROOT = path.resolve(__dirname, '..', '..', '..');
const WEB_DIST_DIR = path.resolve(__dirname, '..', '..', 'web', 'dist');
const MAPS_DIR = path.join(REPO_ROOT, 'data', 'maps');

const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon',
  '.wasm': 'application/wasm',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.map': 'application/json; charset=utf-8'
};

// Must be called before app.whenReady() so app:// behaves as a standard secure origin
protocol.registerSchemesAsPrivileged([
  {
    scheme: APP_SCHEME,
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      corsEnabled: true,
      stream: true
    }
  }
]);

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
    defaultWidth: 488,
    defaultHeight: 712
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
  compact: [404, 588],
  standard: [488, 712],
  wide: [828, 648]
};

let mainWindow: BrowserWindow | null = null;
let tray: Tray | null = null;
let clickThroughEnabled = false;
let backendWatchTimer: NodeJS.Timeout | null = null;
let backendProbeInFlight = false;
let isOfflineMode = false;
const config = loadConfig();

function getBackendBaseUrl(): string {
  return `http://127.0.0.1:${config.server.port}`;
}

function resolveFileWithinDist(distRootReal: string, candidatePath: string): { path: string; size: number } | null {
  try {
    const resolvedReal = fs.realpathSync(candidatePath);
    const rel = path.relative(distRootReal, resolvedReal);
    if (!rel || path.isAbsolute(rel) || rel === '..' || rel.startsWith(`..${path.sep}`)) {
      return null;
    }
    const stat = fs.statSync(resolvedReal);
    return stat.isFile() ? { path: resolvedReal, size: stat.size } : null;
  } catch {
    return null;
  }
}

function resolveDistAsset(pathname: string): { path: string; size: number } | null {
  let distRootReal: string;
  try {
    distRootReal = fs.realpathSync(WEB_DIST_DIR);
  } catch {
    return null;
  }

  let decoded: string;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    return null;
  }

  if (decoded.includes('\0') || decoded.includes('\\')) {
    return null;
  }

  const trimmed = decoded.replace(/^\/+/, '');
  if (!trimmed) {
    return resolveFileWithinDist(distRootReal, path.join(distRootReal, 'index.html'));
  }

  const segments = trimmed.split('/').filter((s) => s.length > 0);
  if (segments.some((s) => s === '.' || s === '..')) {
    return null;
  }

  const direct = resolveFileWithinDist(distRootReal, path.join(distRootReal, ...segments));
  if (direct) return direct;

  // SPA history fallback only for extensionless routes; missing static assets return 404
  if (!path.extname(trimmed)) {
    return resolveFileWithinDist(distRootReal, path.join(distRootReal, 'index.html'));
  }
  return null;
}

function registerAppProtocol() {
  protocol.handle(APP_SCHEME, async (request) => {
    const method = request.method.toUpperCase();
    if (method !== 'GET' && method !== 'HEAD') {
      return new Response('Method Not Allowed', { status: 405 });
    }

    let parsed: URL;
    try {
      parsed = new URL(request.url);
    } catch {
      return new Response('Bad Request', { status: 400 });
    }

    if (parsed.hostname.toLowerCase() !== APP_HOST) {
      return new Response('Not Found', { status: 404 });
    }

    // Never fall back backend API routes to index.html in offline demo mode
    if (parsed.pathname.startsWith('/api/tiles/')) {
      return new Response(null, {
        status: 204,
        headers: {
          'X-EFB-Cache': 'OFFLINE-MISS',
          'Cache-Control': 'no-store'
        }
      });
    }
    if (parsed.pathname === '/api' || parsed.pathname.startsWith('/api/') || parsed.pathname === '/ws') {
      return new Response(JSON.stringify({ error: 'BACKEND_OFFLINE' }), {
        status: 503,
        headers: {
          'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': 'no-store'
        }
      });
    }

    const file = resolveDistAsset(parsed.pathname);
    if (!file) {
      return new Response('Not Found', { status: 404 });
    }

    const ext = path.extname(file.path).toLowerCase();
    const contentType = MIME_TYPES[ext] ?? 'application/octet-stream';
    const headers: Record<string, string> = {
      'Content-Type': contentType,
      'Content-Length': String(file.size),
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'no-cache'
    };

    if (method === 'HEAD') {
      return new Response(null, { status: 200, headers });
    }

    const buffer = await fs.promises.readFile(file.path);
    return new Response(buffer, { status: 200, headers });
  });
}

async function probeBackendOnline(timeoutMs = 600): Promise<boolean> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`${getBackendBaseUrl()}/api/health`, {
      signal: controller.signal,
      cache: 'no-store'
    });
    if (!res.ok) return false;
    const body = (await res.json().catch(() => null)) as { ok?: unknown } | null;
    return body?.ok === true;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

async function probeUrlOk(url: string, timeoutMs = 600): Promise<boolean> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: controller.signal, cache: 'no-store' });
    return res.ok;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

function stopOfflineBackendWatcher() {
  if (backendWatchTimer) {
    clearInterval(backendWatchTimer);
    backendWatchTimer = null;
  }
}

function startOfflineBackendWatcher() {
  if (backendWatchTimer || process.env.EFB_URL) return;
  backendWatchTimer = setInterval(() => {
    if (backendProbeInFlight || !isOfflineMode || !mainWindow || mainWindow.isDestroyed()) return;
    backendProbeInFlight = true;
    void probeBackendOnline(600)
      .then(async (online) => {
        if (!online || !isOfflineMode || !mainWindow || mainWindow.isDestroyed()) return;
        stopOfflineBackendWatcher();
        isOfflineMode = false;
        await mainWindow.loadURL(getBackendBaseUrl());
      })
      .catch(() => {
        // Retry on next interval if transition failed
        if (mainWindow && !mainWindow.isDestroyed()) {
          isOfflineMode = true;
          startOfflineBackendWatcher();
        }
      })
      .finally(() => {
        backendProbeInFlight = false;
      });
  }, 2500);
}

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

async function resolveTargetUrl(): Promise<{ mode: 'online' | 'offline'; url: string }> {
  if (process.env.EFB_URL) {
    return { mode: 'online', url: process.env.EFB_URL };
  }

  if (await probeBackendOnline(600)) {
    return { mode: 'online', url: getBackendBaseUrl() };
  }

  if (await probeUrlOk('http://127.0.0.1:5173', 600)) {
    return { mode: 'online', url: 'http://127.0.0.1:5173' };
  }

  return { mode: 'offline', url: APP_ENTRY_URL };
}

function resetWindowPosition() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  const display = screen.getPrimaryDisplay();
  const { width: workW, height: workH } = display.workAreaSize;
  const [winW, winH] = mainWindow.getSize();
  mainWindow.setPosition(Math.max(16, workW - winW - 20), Math.max(16, workH - winH - 20));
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
    { label: '紧凑尺寸 (404×588)', click: () => mainWindow?.setSize(...SIZE_PRESETS.compact) },
    { label: '标准平板 (488×712)', click: () => mainWindow?.setSize(...SIZE_PRESETS.standard) },
    { label: '宽屏横置 (828×648)', click: () => mainWindow?.setSize(...SIZE_PRESETS.wide) },
    { label: '归位到右下角', click: resetWindowPosition },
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

  mainWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));

  mainWindow.webContents.on('did-fail-load', (_event, errorCode, _errorDescription, validatedURL, isMainFrame) => {
    // Ignore aborted navigations (-3); fall back to offline app:// bundle if an online entry fails
    if (!isMainFrame || errorCode === -3 || !mainWindow || mainWindow.isDestroyed()) return;
    if (!validatedURL.startsWith(`${APP_SCHEME}://`)) {
      isOfflineMode = true;
      startOfflineBackendWatcher();
      void mainWindow.loadURL(APP_ENTRY_URL);
    }
  });

  mainWindow.on('closed', () => {
    stopOfflineBackendWatcher();
    mainWindow = null;
  });

  const resolved = await resolveTargetUrl();
  isOfflineMode = resolved.mode === 'offline';
  await mainWindow.loadURL(resolved.url);
  if (isOfflineMode) {
    startOfflineBackendWatcher();
  }
}

app.whenReady().then(async () => {
  registerAppProtocol();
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
  ipcMain.handle('efb:open-maps-dir', async () => {
    try {
      await fs.promises.mkdir(MAPS_DIR, { recursive: true });
      const err = await shell.openPath(MAPS_DIR);
      return { ok: !err, path: MAPS_DIR, error: err || undefined };
    } catch (error) {
      return {
        ok: false,
        path: MAPS_DIR,
        error: error instanceof Error ? error.message : '无法打开离线地图包目录'
      };
    }
  });

  globalShortcut.register(config.desktop.toggleHotkey, toggleWindowVisibility);
  globalShortcut.register(config.desktop.clickThroughHotkey, () => applyClickThrough(!clickThroughEnabled));
});

app.on('will-quit', () => {
  stopOfflineBackendWatcher();
  globalShortcut.unregisterAll();
});

app.on('window-all-closed', () => {
  app.quit();
});
