import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, statSync } from 'node:fs';
import { lstat, realpath, unlink } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

const root = fileURLToPath(new URL('../', import.meta.url));
const serverDist = new URL('../packages/server/dist/', import.meta.url);

function ensureBuild() {
  let rebuilt = false;
  for (const workspace of ['shared', 'server']) {
    const directory = path.join(root, 'packages', workspace);
    const source = path.join(directory, 'src');
    const stale = readdirSync(source).filter(name => name.endsWith('.ts')).some(name => {
      const output = path.join(directory, 'dist', name.replace(/\.ts$/, '.js'));
      return !existsSync(output) || statSync(path.join(source, name)).mtimeMs > statSync(output).mtimeMs;
    });
    if (rebuilt || stale) {
      const tsc = createRequire(import.meta.url).resolve('typescript/bin/tsc');
      execFileSync(process.execPath, [tsc, '-p', path.join(directory, 'tsconfig.json')], {
        cwd: root, stdio: 'inherit'
      });
      rebuilt = true;
    }
  }
}

function integer(value, fallback, min, max, flag) {
  if (value === undefined) return fallback;
  const parsed = Number(value);
  if (!/^\d+$/.test(value) || !Number.isSafeInteger(parsed) || parsed < min || parsed > max) {
    throw new Error(flag + ' must be an integer from ' + min + ' to ' + max + '.');
  }
  return parsed;
}

function* rectangleTiles(bbox, minZoom, maxZoom, latLonToTile) {
  for (let z = minZoom; z <= maxZoom; z++) {
    const nw = latLonToTile(bbox.north, bbox.west, z);
    const se = latLonToTile(bbox.south, bbox.east, z);
    for (let x = nw.x; x <= se.x; x++) {
      for (let y = nw.y; y <= se.y; y++) yield { z, x, y };
    }
  }
}

function requestPacer(rate) {
  let queue = Promise.resolve();
  let nextAt = 0;
  return signal => {
    const ready = queue.then(async () => {
      const wait = Math.ceil(nextAt - performance.now());
      if (wait > 0) await delay(wait, undefined, { signal });
      signal.throwIfAborted();
      nextAt = performance.now() + rate;
    });
    queue = ready.catch(() => undefined);
    return ready;
  };
}

async function fetchTileWithRetry(proxy, source, coordinate, pace) {
  for (let attempt = 0; ; attempt++) {
    try {
      return await proxy.getPackTile(source, coordinate, pace);
    } catch (error) {
      const status = error.upstreamStatus;
      const retryable = status === 408 || status === 429 || status >= 500
        || error.name === 'TimeoutError' || error instanceof TypeError;
      if (!retryable || attempt === 3) throw error;
      await delay(250 * 2 ** attempt);
    }
  }
}

async function downloadTiles(dataDir, source, coordinates, total, { concurrency, rate, allowPartial, cleanCache }) {
  const [{ loadConfig }, { StateHub }, { TileProxy }] = await Promise.all([
    import(new URL('config.js', serverDist)), import(new URL('state-hub.js', serverDist)),
    import(new URL('tile-proxy.js', serverDist))
  ]);
  const config = (await loadConfig(dataDir)).get();
  const hub = new StateHub(config.flight);
  const proxy = new TileProxy(dataDir, hub, () => config.tiles, fetch, () => false);
  const pace = requestPacer(rate);
  const iterator = coordinates[Symbol.iterator]();
  const downloaded = new Map();
  let fetched = 0;
  let cached = 0;
  let failed = 0;
  let firstFailure;
  let lastReport = 0;
  const report = () => console.log('Tiles: ' + fetched + ' downloaded, ' + cached + ' cached, '
    + failed + ' failed / ' + total);
  const worker = async () => {
    for (let next = iterator.next(); !next.done; next = iterator.next()) {
      const { z, x, y } = next.value;
      try {
        const tile = await fetchTileWithRetry(proxy, source, next.value, pace);
        if (tile.fromCache) cached++;
        else {
          fetched++;
          if (cleanCache) {
            const info = await lstat(tile.file.path, { bigint: true }).catch(() => null);
            if (info?.isFile()) downloaded.set(tile.file.path, info);
          }
        }
      } catch (error) {
        failed++;
        firstFailure ??= z + '/' + x + '/' + y + ' (' + (error.upstreamStatus ?? error.message) + ')';
      }
      if (Date.now() - lastReport >= 1000) {
        lastReport = Date.now();
        report();
      }
    }
  };
  try {
    await Promise.all(Array.from({ length: Math.min(total, concurrency) }, worker));
  } finally {
    await proxy.close();
  }
  report();
  if (failed > 0 && (!allowPartial || fetched + cached === 0)) {
    throw new Error(failed + ' tiles missing; first failure: ' + firstFailure + '. Downloaded tiles remain in the cache.');
  }
  if (failed > 0) console.warn('Packing with ' + failed + ' missing tiles; first failure: ' + firstFailure);
  return { downloaded, available: fetched + cached };
}

async function cleanDownloadedTiles(dataDir, downloaded) {
  if (!downloaded.size) return;
  const cacheDir = await realpath(path.join(dataDir, 'tile-cache'));
  let removed = 0;
  for (const [file, saved] of downloaded) {
    try {
      const current = await lstat(file, { bigint: true });
      if (!current.isFile() || current.dev !== saved.dev || current.ino !== saved.ino
        || current.size !== saved.size || current.mtimeNs !== saved.mtimeNs) continue;
      const relative = path.relative(cacheDir, await realpath(file));
      if (!relative || path.isAbsolute(relative) || relative === '..' || relative.startsWith('..' + path.sep)) continue;
      await unlink(file);
      removed++;
    } catch (error) {
      if (error.code !== 'ENOENT') console.warn('Could not remove downloaded cache tile:', file, error.message);
    }
  }
  console.log('Removed ' + removed + ' newly downloaded cache tiles.');
}

async function main() {
  const { values: args } = parseArgs({
    options: {
      theater: { type: 'string' }, source: { type: 'string', default: 'dark' },
      minZoom: { type: 'string' }, maxZoom: { type: 'string' },
      preset: { type: 'string' }, bbox: { type: 'string' }, role: { type: 'string' },
      concurrency: { type: 'string' }, rate: { type: 'string' },
      'allow-partial': { type: 'boolean' }, 'clean-cache': { type: 'boolean' },
      'from-cache': { type: 'boolean' }, out: { type: 'string' }, help: { type: 'boolean' }
    }
  });
  if (args.help) {
    console.log('npm run pack-map -- [--theater=Caucasus|Sinai] [--source=dark|satellite|topo]');
    console.log('  --preset=airfields-hd          Airport rings Z12–Z15; requires --theater');
    console.log('  --bbox=west,south,east,north   Target area Z12–Z15 by default');
    console.log('  --role=base|overlay            Defaults to base for theater maps, overlay for target areas and airport rings');
    console.log('  --minZoom=N --maxZoom=N        Defaults to Z6–Z10 for theater base maps');
    console.log('  --from-cache                   Use local tiles; without an area or zoom range, pack every cached zoom');
    console.log('  --concurrency=N --rate=MS      Download workers (1–12, default 6), request interval (minimum 50, default 100 ms)');
    console.log('  --allow-partial                Pack available tiles after download failures');
    console.log('  --clean-cache                  Remove only tiles downloaded by this run after packaging succeeds');
    console.log('  --out=data/maps/name.pmtiles   Override the default output path');
    return;
  }
  if (!['dark', 'satellite', 'topo'].includes(args.source)) throw new Error('Unknown tile source: ' + args.source);
  if (args.preset !== undefined && args.preset !== 'airfields-hd') throw new Error('Unknown preset: ' + args.preset);
  if (args.preset && (!args.theater || args.bbox !== undefined || args.role === 'base')) {
    throw new Error('airfields-hd requires --theater and produces an overlay without --bbox.');
  }
  if (!args.theater && args.bbox === undefined && !args['from-cache']) {
    throw new Error('Choose a theater or target area for a download, or use --from-cache.');
  }
  const role = args.role ?? (args.preset || args.bbox !== undefined ? 'overlay' : 'base');
  if (role !== 'base' && role !== 'overlay') throw new Error('Role must be base or overlay.');
  const targetArea = args.bbox !== undefined;
  const hd = Boolean(args.preset || targetArea);
  const minZoom = integer(args.minZoom, hd ? 12 : args.theater ? 6 : 0, 0, 22, 'minZoom');
  const maxZoom = integer(args.maxZoom, hd ? 15 : args.theater ? 10 : 22, 0, 22, 'maxZoom');
  if (minZoom > maxZoom) throw new Error('minZoom cannot exceed maxZoom.');
  const concurrency = integer(args.concurrency, 6, 1, 12, 'concurrency');
  const rate = integer(args.rate, 100, 50, 2_147_483_647, 'rate');
  const dataDir = path.resolve('data');
  const areaName = args.theater?.toLowerCase() ?? (targetArea ? 'target' : 'cache');
  const suffix = args.preset ? '-airfields-hd' : targetArea && args.theater ? '-target' : '';
  const defaultName = areaName + '-' + args.source + suffix + '.pmtiles';
  const output = path.resolve(args.out ?? path.join(dataDir, 'maps', defaultName));
  if (!/\.pmtiles$/i.test(output)) throw new Error('Output must end in .pmtiles.');

  ensureBuild();
  const {
    BUILTIN_THEATERS, DEFAULT_AIRFIELD_HD_RINGS, enumerateAirfieldHdTiles,
    estimateTileCount, isValidBoundingBox, latLonToTile
  } = await import('@dcs-efb/shared');
  const theater = BUILTIN_THEATERS.find(item => item.id.toLowerCase() === args.theater?.toLowerCase());
  if (args.theater && !theater) throw new Error('Unknown theater: ' + args.theater);
  let bbox;
  if (targetArea) {
    const values = args.bbox.split(',');
    const [west, south, east, north] = values.map(Number);
    bbox = { west, south, east, north };
    if (values.length !== 4 || values.some(value => !value.trim()) || !isValidBoundingBox(bbox)) {
      throw new Error('bbox must contain west,south,east,north with valid longitude and latitude bounds.');
    }
  }
  let tiles;
  if (args.preset) {
    const rings = DEFAULT_AIRFIELD_HD_RINGS.map(ring => ({
      ...ring, minZoom: Math.max(ring.minZoom, minZoom), maxZoom: Math.min(ring.maxZoom, maxZoom)
    })).filter(ring => ring.minZoom <= ring.maxZoom);
    tiles = enumerateAirfieldHdTiles(theater.airfields, rings);
    if (!tiles.length) throw new Error('The requested zoom range has no airport ring tiles.');
  }
  let download;
  if (!args['from-cache']) {
    const area = bbox ?? theater.bbox;
    const coordinates = tiles ?? rectangleTiles(area, minZoom, maxZoom, latLonToTile);
    const total = tiles?.length ?? estimateTileCount(area, minZoom, maxZoom);
    download = await downloadTiles(dataDir, args.source, coordinates, total, {
      concurrency, rate, allowPartial: args['allow-partial'], cleanCache: args['clean-cache']
    });
  }

  console.log('Packing ' + args.source + ' cache at zooms ' + minZoom + '–' + maxZoom);
  const { writeMapPack } = await import(new URL('map-pack-writer.js', serverDist));
  const pack = await writeMapPack({
    dataDir, output, source: args.source, minZoom, maxZoom, theater, bbox, role, tiles,
    expectedTileCount: download?.available
  });
  console.log('Wrote ' + pack.tileCount + ' tiles (' + pack.size + ' bytes) to ' + output);
  if (args['clean-cache'] && download) await cleanDownloadedTiles(dataDir, download.downloaded);
}

main().catch(error => {
  console.error('pack-map: ' + error.message);
  process.exitCode = 1;
});
