import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { networkInterfaces } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { WebSocket, WebSocketServer } from 'ws';
import type { NetworkInfo } from '@dcs-efb/shared';
import { loadConfig } from './config.js';
import { startSimulator } from './f16-simulator.js';
import { decode, HttpError, json, localFile, object, readJson, safeName, sendFile } from './http-files.js';
import { LibraryService } from './library-service.js';
import { MapPackService } from './map-pack-service.js';
import { StateHub } from './state-hub.js';
import { loadTheaters } from './theaters.js';
import { TileProxy } from './tile-proxy.js';
import { receiveUdp } from './udp-receiver.js';

const root = fileURLToPath(new URL('../../../', import.meta.url));

function networkInfo(port: number): NetworkInfo {
  const urls = [...new Set(Object.values(networkInterfaces()).flatMap(group => (group ?? [])
    .filter(info => info.family === 'IPv4' && !info.internal && !info.address.startsWith('169.254.'))
    .map(info => `http://${info.address}:${port}`)))];
  return { port, urls, primaryUrl: urls[0] ?? `http://127.0.0.1:${port}` };
}

async function serveStatic(request: IncomingMessage, response: ServerResponse, webDir: string, pathname: string) {
  const parts = pathname.split('/').slice(1);
  if (parts.at(-1) === '') parts.pop();
  if (!parts.every(safeName)) throw new HttpError(400, 'INVALID_PATH');
  const file = (parts.length ? await localFile(webDir, path.join(webDir, ...parts)) : null)
    ?? (!path.extname(pathname) ? await localFile(webDir, path.join(webDir, 'index.html')) : null);
  if (!file) throw new HttpError(404, 'NOT_FOUND');
  await sendFile(request, response, file);
}

export interface ServerOptions {
  sim?: boolean;
  theater?: string;
  dataDir?: string;
  webDir?: string;
  host?: string;
  port?: number;
  udpPort?: number;
  fetchTile?: typeof fetch;
}

export async function startServer(options: ServerOptions = {}) {
  const dataDir = options.dataDir ?? path.join(root, 'data');
  const webDir = options.webDir ?? path.join(root, 'packages', 'web', 'dist');
  const config = await loadConfig(dataDir);
  const { server: bindings, flight } = config.get();
  const hub = new StateHub({ ...flight, defaultTheater: options.theater ?? flight.defaultTheater }, options.sim);
  const library = new LibraryService(dataDir, () => config.get().library);
  const packs = new MapPackService(dataDir, () => config.get().maps);
  const tiles = new TileProxy(dataDir, hub, () => config.get().tiles, options.fetchTile,
    () => config.get().maps.offlinePackOnly);
  const sockets = new WebSocketServer({ noServer: true, maxPayload: 16 * 1024 });
  let port = options.port ?? bindings.port;

  async function patchConfig(patch: unknown) {
    const saved = await config.patch(patch);
    if (saved.maps.offlinePackOnly) tiles.stopNetwork('OFFLINE_PACK_ONLY');
    return saved;
  }

  function clearPackSelections(filename: string) {
    return config.update(({ maps }) => {
      const normalize = process.platform === 'win32' ? (name: string) => name.toLowerCase() : (name: string) => name;
      const deleted = normalize(filename);
      const selectedPacks: typeof maps.selectedPacks = {};
      const selectedOverlays: typeof maps.selectedOverlays = {};
      let changed = false;
      for (const [theater, layers] of Object.entries(maps.selectedPacks)) {
        const selections = Object.entries(layers);
        const kept = selections.filter(([, name]) => normalize(name) !== deleted);
        if (kept.length < selections.length) changed = true;
        if (kept.length || !selections.length) selectedPacks[theater] = Object.fromEntries(kept);
      }
      for (const [theater, layers] of Object.entries(maps.selectedOverlays)) {
        selectedOverlays[theater] = Object.fromEntries(Object.entries(layers).map(([layer, names]) => {
          const kept = names.filter(name => normalize(name) !== deleted);
          if (kept.length < names.length) changed = true;
          return [layer, kept];
        }));
      }
      return changed ? { maps: { selectedPacks, selectedOverlays } } : undefined;
    });
  }

  const handle = async (request: IncomingMessage, response: ServerResponse) => {
    response.setHeader('X-Content-Type-Options', 'nosniff');
    const [rawPath, query = ''] = (request.url ?? '/').split(/\?(.*)/s, 2);
    const pathname = decode(rawPath);
    const read = request.method === 'GET' || request.method === 'HEAD';
    if (!read && request.headers['sec-fetch-site'] === 'cross-site') throw new HttpError(403, 'CROSS_SITE_REQUEST');
    if (read) {
      switch (pathname) {
        case '/api/health':
          return json(response, 200, { ok: true, mode: options.sim ? 'sim' : 'dcs', version: '0.1.0' });
        case '/api/snapshot': return json(response, 200, hub.snapshot);
        case '/api/network-info': return json(response, 200, networkInfo(port));
        case '/api/config': return json(response, 200, config.get());
        case '/api/cache/coverage': return json(response, 200, await tiles.coverage());
        case '/api/pmtiles': return json(response, 200, { files: await tiles.pmtiles() });
        case '/api/map-packs': return json(response, 200, await packs.catalog());
        case '/api/theaters': return json(response, 200, await loadTheaters(dataDir));
        case '/api/library': return json(response, 200, await library.catalog());
        case '/api/library/file': return library.serve(request, response, new URLSearchParams(query).get('id'));
      }
      const tile = /^\/api\/tiles\/([^/]+)\/([^/]+)\/([^/]+)\/([^/]+)$/.exec(pathname);
      if (tile) return tiles.serveTile(request, response, tile.slice(1));
      if (pathname.startsWith('/api/pmtiles/')) return tiles.servePmtiles(request, response, pathname.slice(13));
      if (pathname.startsWith('/api/library/checklists/')) {
        return json(response, 200, await library.checklist(pathname.slice(24)));
      }
      if (!pathname.startsWith('/api/') && pathname !== '/api' && pathname !== '/ws') {
        return serveStatic(request, response, webDir, pathname);
      }
    } else if (request.method === 'PATCH' && pathname === '/api/config') {
      return json(response, 200, await patchConfig(await readJson(request)));
    } else if (request.method === 'PATCH' && pathname === '/api/map-packs/config') {
      await patchConfig({ maps: await readJson(request) });
      return json(response, 200, await packs.catalog());
    } else if (request.method === 'DELETE' && pathname.startsWith('/api/map-packs/')) {
      await packs.deletePack(pathname.slice('/api/map-packs/'.length), clearPackSelections);
      return json(response, 200, await packs.catalog());
    } else if (request.method === 'POST') {
      if (pathname === '/api/map-packs/rescan') {
        return json(response, 200, await packs.rescan());
      }
      if (pathname === '/api/cache/prefetch') {
        tiles.assertNetworkAllowed();
        return json(response, 202, tiles.start(await readJson(request)));
      }
      if (pathname === '/api/cache/prefetch/cancel') {
        tiles.cancel();
        return json(response, 200, { cancelled: true });
      }
      if (pathname === '/api/offline-lock') {
        const body = await readJson(request);
        if (!object(body) || typeof body.manualLocked !== 'boolean') throw new HttpError(400, 'INVALID_OFFLINE_LOCK');
        return json(response, 200, hub.setManualLock(body.manualLocked));
      }
    }
    throw new HttpError(404, 'NOT_FOUND');
  };

  const server = createServer((request, response) => {
    void handle(request, response).catch(error => {
      if (response.headersSent || response.destroyed) {
        response.destroy();
      } else if (error instanceof HttpError) {
        json(response, error.status, { error: error.message });
      } else {
        console.error('EFB request:', error);
        json(response, 500, { error: 'INTERNAL_ERROR' });
      }
    });
  });
  server.on('upgrade', (request, socket, head) => {
    if (request.url?.split('?')[0] !== '/ws') {
      socket.end('HTTP/1.1 404 Not Found\r\n\r\n');
      return;
    }
    if (request.headers.origin && request.headers.origin !== `http://${request.headers.host}`
      && request.headers.origin !== `https://${request.headers.host}`) {
      socket.end('HTTP/1.1 403 Forbidden\r\n\r\n');
      return;
    }
    sockets.handleUpgrade(request, socket, head, ws => sockets.emit('connection', ws));
  });
  sockets.on('connection', ws => {
    ws.on('error', () => ws.terminate());
    ws.send(JSON.stringify({ type: 'snapshot', payload: hub.snapshot }));
    ws.on('message', (data, isBinary) => {
      if (isBinary) return;
      try {
        hub.command(JSON.parse(data.toString()));
      } catch {
        // Discard malformed client messages.
      }
    });
  });
  const unsubscribe = hub.subscribe(message => {
    if (!sockets.clients.size) return;
    const encoded = JSON.stringify(message);
    for (const ws of sockets.clients) {
      if (ws.bufferedAmount > 1024 * 1024) ws.terminate();
      else if (ws.readyState === WebSocket.OPEN) ws.send(encoded);
    }
  });

  let udp: Awaited<ReturnType<typeof receiveUdp>> | undefined;
  try {
    udp = await receiveUdp(options.udpPort ?? bindings.udpPort, packet => {
      if (!options.sim) hub.receive(packet);
    });
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject);
      server.listen(port, options.host ?? bindings.host, () => {
        server.removeListener('error', reject);
        resolve();
      });
    });
  } catch (error) {
    udp?.close();
    sockets.close();
    await tiles.close();
    throw error;
  }
  const address = server.address();
  if (address && typeof address !== 'string') port = address.port;
  const timeout = setInterval(() => hub.checkTimeout(), 100);
  const stopSim = options.sim ? startSimulator(options.theater ?? flight.defaultTheater, packet => hub.receive(packet)) : undefined;
  let closing: Promise<void> | undefined;
  return { port, udpPort: udp.address().port, hub, close: () => {
    closing ??= (async () => {
      clearInterval(timeout);
      stopSim?.();
      unsubscribe();
      for (const ws of sockets.clients) ws.terminate();
      sockets.close();
      udp.close();
      const stopped = new Promise<void>(resolve => server.close(() => resolve()));
      server.closeAllConnections();
      await Promise.all([stopped, tiles.close()]);
    })();
    return closing;
  } };
}

async function main() {
  const args = process.argv.slice(2);
  const theater = args.find(arg => arg.startsWith('--theater='))?.slice('--theater='.length);
  if (theater !== undefined && theater !== 'Caucasus' && theater !== 'Sinai') {
    throw new Error('--theater must be Caucasus or Sinai');
  }
  const sim = args.includes('--sim');
  const app = await startServer({ sim, theater });
  console.log(`DCS EFB (${sim ? 'sim' : 'dcs'}) on port ${app.port} | UDP 127.0.0.1:${app.udpPort}`);
  for (const signal of ['SIGINT', 'SIGTERM'] as const) process.once(signal, () => void app.close());
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
  void main().catch(error => {
    console.error(error);
    process.exitCode = 1;
  });
}
