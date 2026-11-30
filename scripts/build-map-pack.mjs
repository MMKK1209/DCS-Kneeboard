import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

const root = fileURLToPath(new URL('../', import.meta.url));
const serverDist = new URL('../packages/server/dist/', import.meta.url);

function ensureBuild() {
  if (existsSync(new URL('map-pack-writer.js', serverDist))
    && existsSync(new URL('../packages/shared/dist/index.js', import.meta.url))) return;
  const tsc = createRequire(import.meta.url).resolve('typescript/bin/tsc');
  for (const workspace of ['shared', 'server']) {
    execFileSync(process.execPath, [tsc, '-p', path.join(root, 'packages', workspace, 'tsconfig.json')], {
      cwd: root, stdio: 'inherit'
    });
  }
}

function zoom(value, fallback) {
  if (value === undefined) return fallback;
  if (!/^\d+$/.test(value) || Number(value) > 22) throw new Error('Zooms must be integers from 0 to 22.');
  return Number(value);
}

async function downloadTiles(dataDir, source, theater, minZoom, maxZoom) {
  const [{ loadConfig }, { StateHub }, { TileProxy }] = await Promise.all([
    import(new URL('config.js', serverDist)), import(new URL('state-hub.js', serverDist)),
    import(new URL('tile-proxy.js', serverDist))
  ]);
  const config = (await loadConfig(dataDir)).get();
  const hub = new StateHub(config.flight);
  const proxy = new TileProxy(dataDir, hub, () => config.tiles, fetch, () => config.maps.offlinePackOnly);
  let unsubscribe;
  try {
    await new Promise((resolve, reject) => {
      let lastReport = 0;
      unsubscribe = hub.subscribe(message => {
        if (message.type !== 'prefetch_progress' || !message.payload) return;
        const progress = message.payload;
        if (progress.status !== 'running' || Date.now() - lastReport >= 1000) {
          lastReport = Date.now();
          console.log(
            'Tiles: ' + progress.completedTiles + ' downloaded, ' + progress.skippedCachedTiles + ' cached, '
            + progress.failedTiles + ' failed / ' + progress.totalTiles
          );
        }
        if (progress.status === 'completed') resolve();
        else if (progress.status !== 'running') {
          reject(new Error('Tile download did not complete. Successfully downloaded tiles remain in the cache.'));
        }
      });
      proxy.start({ source, bbox: theater.bbox, minZoom, maxZoom, presetName: theater.name });
    });
  } finally {
    unsubscribe?.();
    await proxy.close();
  }
}

async function main() {
  const { values: args } = parseArgs({
    options: {
      theater: { type: 'string' }, source: { type: 'string', default: 'dark' },
      minZoom: { type: 'string' }, maxZoom: { type: 'string' },
      'from-cache': { type: 'boolean' }, out: { type: 'string' }, help: { type: 'boolean' }
    }
  });
  if (args.help) {
    console.log('npm run pack-map -- --theater=Caucasus|Sinai [--source=dark|satellite|topo] '
      + '[--minZoom=6] [--maxZoom=10] [--from-cache] [--out=data/maps/name.pmtiles]');
    console.log('With --from-cache and no theater, all cached zooms are included unless a zoom range is supplied.');
    return;
  }
  if (!['dark', 'satellite', 'topo'].includes(args.source)) throw new Error('Unknown tile source: ' + args.source);
  if (!args.theater && !args['from-cache']) throw new Error('Choose a theater for a download, or use --from-cache.');
  const minZoom = zoom(args.minZoom, args.theater ? 6 : 0);
  const maxZoom = zoom(args.maxZoom, args.theater ? 10 : 22);
  if (minZoom > maxZoom) throw new Error('minZoom cannot exceed maxZoom.');
  const dataDir = path.resolve('data');
  const defaultName = (args.theater?.toLowerCase() ?? 'cache') + '-' + args.source + '.pmtiles';
  const output = path.resolve(args.out ?? path.join(dataDir, 'maps', defaultName));
  if (!/\.pmtiles$/i.test(output)) throw new Error('Output must end in .pmtiles.');

  ensureBuild();
  const { BUILTIN_THEATERS } = await import('@dcs-efb/shared');
  const theater = BUILTIN_THEATERS.find(item => item.id.toLowerCase() === args.theater?.toLowerCase());
  if (args.theater && !theater) throw new Error('Unknown theater: ' + args.theater);
  if (!args['from-cache']) await downloadTiles(dataDir, args.source, theater, minZoom, maxZoom);

  console.log('Packing ' + args.source + ' cache at zooms ' + minZoom + '–' + maxZoom);
  const { writeMapPack } = await import(new URL('map-pack-writer.js', serverDist));
  const pack = await writeMapPack({ dataDir, output, source: args.source, minZoom, maxZoom, theater });
  console.log('Wrote ' + pack.tileCount + ' tiles (' + pack.size + ' bytes) to ' + output);
}

main().catch(error => {
  console.error('pack-map: ' + error.message);
  process.exitCode = 1;
});
