import { readFile } from 'node:fs/promises';
import path from 'node:path';
import type { EfbConfig } from '@dcs-efb/shared';
import { atomicWrite, HttpError, object } from './http-files.js';

const defaults: EfbConfig = {
  server: { host: '0.0.0.0', port: 8420, udpPort: 42069 },
  desktop: {
    toggleHotkey: 'Alt+K', clickThroughHotkey: 'Alt+L', ghostOpacity: 0.55,
    defaultWidth: 460, defaultHeight: 680
  },
  flight: { defaultTheater: 'Caucasus', defaultBingoLbs: 2500, autoAirborneLock: true,
    airborneAglMeters: 15, airborneTasMetersPerSec: 41 },
  tiles: {
    httpProxy: '',
    sources: {
      satellite: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
      topo: 'https://a.tile.opentopomap.org/{z}/{x}/{y}.png',
      dark: 'https://tiles.openfreemap.org/planet/latest/{z}/{x}/{y}.pbf'
    }
  },
  library: { syncDcsKneeboard: true, dcsSavedGamesPath: '' }
};

function merge(base: unknown, patch: unknown): unknown {
  if (object(base)) {
    if (!object(patch)) throw new HttpError(400, 'INVALID_CONFIG');
    const result = { ...base };
    for (const [key, value] of Object.entries(patch)) {
      if (!Object.hasOwn(base, key)) throw new HttpError(400, 'INVALID_CONFIG');
      result[key] = merge(base[key], value);
    }
    return result;
  }
  if (typeof patch !== typeof base || (typeof patch === 'number' && !Number.isFinite(patch))) {
    throw new HttpError(400, 'INVALID_CONFIG');
  }
  return patch;
}

function validate(config: EfbConfig): EfbConfig {
  const port = (value: number) => Number.isInteger(value) && value >= 1 && value <= 65535;
  const template = (value: string) => /^(https?):$/.test(new URL(value).protocol);
  try {
    if (!config.server.host.trim() || !port(config.server.port) || !port(config.server.udpPort)
      || config.flight.defaultBingoLbs < 0
      || (config.tiles.httpProxy && !template(config.tiles.httpProxy))
      || Object.values(config.tiles.sources).some(url => !template(url)
        || !['{z}', '{x}', '{y}'].every(token => url.includes(token)))) {
      throw new Error();
    }
  } catch {
    throw new HttpError(400, 'INVALID_CONFIG');
  }
  return config;
}

async function readOptional(file: string): Promise<unknown> {
  try {
    return JSON.parse((await readFile(file, 'utf8')).replace(/^\uFEFF/, ''));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return {};
    throw error;
  }
}

export async function loadConfig(dataDir: string) {
  const file = path.join(dataDir, 'config.json');
  const example = await readOptional(path.join(dataDir, 'config.example.json'));
  let current = validate(merge(merge(defaults, example), await readOptional(file)) as EfbConfig);
  let queue = Promise.resolve();
  return {
    get: () => current,
    patch(value: unknown) {
      const saved = queue.then(async () => {
        const next = validate(merge(current, value) as EfbConfig);
        await atomicWrite(file, JSON.stringify(next, null, 2) + '\n');
        current = next;
        return next;
      });
      queue = saved.then(() => undefined, () => undefined);
      return saved;
    }
  };
}
