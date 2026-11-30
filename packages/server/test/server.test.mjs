import assert from 'node:assert/strict';
import { createSocket } from 'node:dgram';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { test } from 'node:test';
import { WebSocket } from 'ws';
import { startServer } from '../dist/index.js';
import { StateHub } from '../dist/state-hub.js';
import { parsePacket } from '../dist/udp-receiver.js';

const flight = { defaultTheater: 'Caucasus', defaultBingoLbs: 2500,
  autoAirborneLock: true, airborneAglMeters: 15, airborneTasMetersPerSec: 41 };
const sample = { kind: 'telemetry', timestamp: 0, aircraftType: 'F-16C_50', lat: 41.93, lon: 41.86,
  altMslMeters: 100, altAglMeters: 50, headingTrueDeg: 45, headingMagDeg: 38.5, pitchDeg: 8,
  bankDeg: 0, iasMetersPerSec: 67, tasMetersPerSec: 75, mach: 0.25 };
const stores = { kind: 'stores', timestamp: 0, currentStation: 3, cannonShells: 510,
  fuelInternalKg: 3000, fuelExternalKg: 1000, fuelFlowKgPerSec: 0.85, chaff: 60, flare: 60,
  stations: [{ stationIndex: 11, weaponName: 'HTS', count: 1 }, { stationIndex: 10, weaponName: 'AAQ-28', count: 1 }] };
const route = { kind: 'route', waypoints: [{ index: 1, lat: 42, lon: 42, altMeters: 3000, isActive: true }] };
const status = { kind: 'status', ownshipAllowed: false, missionRunning: true, theater: 'Sinai' };
const post = data => ({ method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) });

async function eventually(check, timeout = 2000) {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    const value = await check();
    if (value) return value;
    await delay(20);
  }
  assert.fail('Timed out waiting for state update');
}

async function fixture(t, options = {}) {
  const dataDir = await mkdtemp(path.join(tmpdir(), 'dcs-efb-test-'));
  let server;
  t.after(async () => {
    await server?.close();
    await rm(dataDir, { force: true, recursive: true });
  });
  const put = async (name, content) => {
    const file = path.join(dataDir, name);
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, content);
    return file;
  };
  server = await startServer({ host: '127.0.0.1', port: 0, udpPort: 0,
    dataDir, webDir: path.join(dataDir, 'web'), ...options });
  const get = (url, init) => fetch('http://127.0.0.1:' + server.port + url, init);
  return { server, get, put, dataDir };
}

function connect(server) {
  const ws = new WebSocket('ws://127.0.0.1:' + server.port + '/ws');
  const messages = [];
  ws.on('message', data => messages.push(JSON.parse(data.toString())));
  return { ws, messages, wait: (predicate, ms) => eventually(() => messages.find(predicate), ms) };
}

test('parses all four UDP kinds and rejects malformed packets', () => {
  for (const packet of [sample, stores, route, status]) {
    assert.deepEqual(parsePacket(Buffer.from(JSON.stringify(packet))), packet);
  }
  for (const packet of ['{', '[]', 'null', '{"kind":"alien"}', '{"kind":"telemetry","lat":1}',
    '{"kind":"stores","stations":[null]}', '{"kind":"route","waypoints":[null]}',
    '{"kind":"status","ownshipAllowed":"false"}']) {
    assert.equal(parsePacket(Buffer.from(packet)), null);
  }
  assert.equal(parsePacket(Buffer.from([0xc3, 0x28])), null);
});

test('UDP recovers after invalid datagrams and publishes normalized F-16 data and restriction', async t => {
  const { server } = await fixture(t);
  const client = createSocket('udp4');
  t.after(() => client.close());
  const send = packet => new Promise((resolve, reject) => {
    client.send(typeof packet === 'string' ? packet : JSON.stringify(packet), server.udpPort, '127.0.0.1',
      error => error ? reject(error) : resolve());
  });
  await send('{');
  await send(sample);
  await send(stores);
  await send(route);
  await eventually(() => server.hub.snapshot.route.length === 1);
  const state = server.hub.snapshot;
  assert.equal(state.connection.status, 'CONNECTED');
  assert.equal(state.stores.stations.length, 11);
  assert.equal(state.stores.stations[9].shortLabel, 'HTS POD');
  assert.equal(state.stores.stations[10].shortLabel, 'TGP LTN');
  await send(status);
  await eventually(() => server.hub.snapshot.connection.status === 'MP_RESTRICTED');
  assert.equal(server.hub.snapshot.ownship, null);
  assert.deepEqual(server.hub.snapshot.route, []);
});

test('requires continuous samples at strict thresholds, honors manual lock and retains an airborne lock through timeout', () => {
  let now = 0;
  const hub = new StateHub(flight, false, () => now);
  const send = (time, altAglMeters, tasMetersPerSec) => {
    now = time;
    hub.receive({ ...sample, altAglMeters, tasMetersPerSec, timestamp: 0 });
  };
  send(0, 16, 42);
  send(1000, 15, 42);
  send(2000, 16, 42);
  send(3999, 16, 42);
  assert.equal(hub.offlineLock.locked, false);
  send(4000, 16, 42);
  assert.equal(hub.offlineLock.reason, 'AIRBORNE_AUTO_LOCK');
  hub.setManualLock(true);
  assert.equal(hub.offlineLock.reason, 'MANUAL_LOCK');
  hub.setManualLock(false);
  assert.equal(hub.offlineLock.reason, 'AIRBORNE_AUTO_LOCK');
  now = 7001;
  hub.checkTimeout();
  assert.equal(hub.snapshot.connection.status, 'DISCONNECTED');
  assert.equal(hub.offlineLock.locked, true);
  hub.setManualLock(true);
  send(7100, 5, 14);
  send(8000, 5, 15);
  send(8100, 5, 14);
  send(10_500, 5, 14);
  send(13_099, 5, 14);
  assert.equal(hub.offlineLock.isAirborne, true);
  send(13_100, 5, 14);
  assert.equal(hub.offlineLock.isAirborne, false);
  assert.equal(hub.offlineLock.reason, 'MANUAL_LOCK');
  hub.setManualLock(false);
  assert.equal(hub.offlineLock.reason, 'GROUND_ONLINE');
});

test('locked misses and prefetch cause zero outbound fetches while existing cached tiles still stream', async t => {
  let outbound = 0;
  const { get, put } = await fixture(t, { fetchTile: async () => {
    outbound++;
    return new Response('tile', { headers: { 'Content-Type': 'image/jpeg' } });
  } });
  await put('tile-cache/satellite/2/1/1.jpg', 'cached');
  assert.equal((await get('/api/offline-lock', post({ manualLocked: true }))).status, 200);
  const miss = await get('/api/tiles/satellite/2/2/2');
  assert.equal(miss.status, 204);
  assert.equal(miss.headers.get('X-EFB-Cache'), 'OFFLINE-MISS');
  assert.equal(await miss.text(), '');
  const hit = await get('/api/tiles/satellite/2/1/1');
  assert.equal(hit.status, 200);
  assert.equal(hit.headers.get('X-EFB-Cache'), 'HIT');
  assert.equal(await hit.text(), 'cached');
  const prefetch = await get('/api/cache/prefetch', post({}));
  assert.equal(prefetch.status, 409);
  assert.deepEqual(await prefetch.json(), { error: 'OFFLINE_LOCK_ACTIVE' });
  assert.equal(outbound, 0);
  await get('/api/offline-lock', post({ manualLocked: false }));
  const fetched = await get('/api/tiles/satellite/2/2/2');
  assert.equal(fetched.headers.get('X-EFB-Cache'), 'FETCHED');
  assert.equal(await fetched.text(), 'tile');
  assert.equal((await get('/api/tiles/satellite/2/2/2')).headers.get('X-EFB-Cache'), 'HIT');
  const coverage = await (await get('/api/cache/coverage')).json();
  assert.equal(coverage.totalTiles, 2);
  assert.equal(coverage.totalBytes, 10);
  assert.equal(coverage.theaterReadiness.length, 6);
  assert.equal(outbound, 1);
});

test('fetches and caches dark vector tiles, then serves them without upstream access while locked', async t => {
  // MVT v2 tile with one polygon in the water layer.
  const tile = Buffer.from('1a200a05776174657212121803220e0900001a804000008040ff3f000f2880207802', 'hex');
  const vectorMime = 'application/vnd.mapbox-vector-tile';
  let outbound = 0;
  const { get } = await fixture(t, { fetchTile: async () => {
    outbound++;
    return new Response(tile, { headers: { 'Content-Type': 'application/x-protobuf' } });
  } });

  async function assertTile(cacheStatus) {
    const response = await get('/api/tiles/dark/2/1/1');
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('X-EFB-Cache'), cacheStatus);
    assert.equal(response.headers.get('Content-Type'), vectorMime);
    assert.deepEqual(Buffer.from(await response.arrayBuffer()), tile);
    assert.equal(outbound, 1);
  }

  await assertTile('FETCHED');
  await assertTile('HIT');

  const lock = await get('/api/offline-lock', post({ manualLocked: true }));
  assert.equal(lock.status, 200);
  assert.equal((await lock.json()).reason, 'MANUAL_LOCK');
  await assertTile('HIT');

  const miss = await get('/api/tiles/dark/2/2/2');
  assert.equal(miss.status, 204);
  assert.equal(miss.headers.get('X-EFB-Cache'), 'OFFLINE-MISS');
  assert.equal((await miss.arrayBuffer()).byteLength, 0);
  assert.equal(outbound, 1);
});

test('engaging the lock cancels queued prefetch and aborts an in-flight fetch', async t => {
  const signals = [];
  const { server, get } = await fixture(t, { fetchTile: async (_url, { signal }) => {
    signals.push(signal);
    return new Promise((_resolve, reject) => {
      signal.addEventListener('abort', () => reject(signal.reason), { once: true });
    });
  } });
  const { wait } = connect(server);
  await wait(message => message.type === 'snapshot');
  const accepted = await get('/api/cache/prefetch', post({
    source: 'topo', bbox: { west: -180, east: 180, south: -80, north: 80 }, minZoom: 2, maxZoom: 2
  }));
  assert.equal(accepted.status, 202);
  const { jobId, totalTiles } = await accepted.json();
  assert.equal(totalTiles, 16);
  await eventually(() => signals.length > 0);
  await get('/api/offline-lock', post({ manualLocked: true }));
  const calls = signals.length;
  const cancelled = await wait(message => message.type === 'prefetch_progress' && message.payload.status === 'cancelled');
  assert.equal(cancelled.payload.jobId, jobId);
  assert.ok(signals.every(signal => signal.aborted));
  await delay(300);
  assert.equal(signals.length, calls);
});

test('serves PDF and PMTiles byte ranges and rejects direct and encoded traversal', async t => {
  const { get, put } = await fixture(t);
  await put('library/manuals/test manual.pdf', '%PDF-123456789');
  await put('library/checklists/start.json', JSON.stringify({
    id: 'start', aircraft: 'F-16C_50', title: 'Start', version: '1', sections: []
  }));
  await put('maps/Sinai sample.pmtiles', 'PMTiles123456789');
  const catalog = await (await get('/api/library')).json();
  assert.equal(catalog.manuals.length, 1);
  assert.equal(catalog.checklists[0].id, 'start');
  assert.equal((await get('/api/library/checklists/start')).status, 200);
  const manualUrl = '/api/library/file?id=' + encodeURIComponent(catalog.manuals[0].id);
  const { files: [map] } = await (await get('/api/pmtiles')).json();
  assert.equal(map.name, 'Sinai sample.pmtiles');
  for (const [url, text, size] of [[manualUrl, 'PDF', 14], [map.url, 'MTi', 16]]) {
    const piece = await get(url, { headers: { Range: 'bytes=1-3' } });
    assert.equal(piece.status, 206);
    assert.equal(piece.headers.get('content-range'), 'bytes 1-3/' + size);
    assert.equal(piece.headers.get('accept-ranges'), 'bytes');
    assert.equal(await piece.text(), text);
    assert.equal(await (await get(url, { headers: { Range: 'bytes=-3' } })).text(), '789');
    const invalid = await get(url, { headers: { Range: 'bytes=999-' } });
    assert.equal(invalid.status, 416);
    assert.equal(invalid.headers.get('content-range'), 'bytes */' + size);
  }
  for (const url of [
    '/api/library/file?id=..%2Fsecret.pdf',
    '/api/library/file?id=manuals-' + Buffer.from('../secret.pdf').toString('base64url'),
    '/api/library/checklists/..%2Fsecret',
    '/api/pmtiles/..%5Csecret.pmtiles'
  ]) assert.ok([400, 403].includes((await get(url)).status));
});

test('persists nested config patches and serves local kneeboard and theater overlays', async t => {
  const { get, put, dataDir } = await fixture(t);
  const item = await put('dcs/Kneeboard/F-16C_50/sub/chart.png', 'local chart');
  await put('theaters/Sinai.json', JSON.stringify({ id: 'Sinai', beacons: [{ id: 'sample' }] }));
  await put('web/index.html', '<!doctype html><title>Test</title>');
  await put('web/assets/pdf.worker.mjs', 'export {};');
  const [patched, second] = await Promise.all([
    get('/api/config', { ...post({ library: { dcsSavedGamesPath: path.join(dataDir, 'dcs') } }), method: 'PATCH' }),
    get('/api/config', { ...post({ tiles: { sources: { topo: 'http://localhost/{z}/{x}/{y}.png' } } }), method: 'PATCH' })
  ]);
  assert.equal(patched.status, 200);
  assert.equal(second.status, 200);
  const config = JSON.parse(await readFile(path.join(dataDir, 'config.json'), 'utf8'));
  assert.equal(config.tiles.sources.topo, 'http://localhost/{z}/{x}/{y}.png');
  assert.ok(config.tiles.sources.satellite.startsWith('https:'));
  assert.equal(config.library.dcsSavedGamesPath, path.join(dataDir, 'dcs'));
  const { charts, kneeboardPath } = await (await get('/api/library')).json();
  assert.equal(kneeboardPath, path.dirname(path.dirname(item)));
  assert.equal(charts[0].source, 'dcs-kneeboard');
  assert.equal(await (await get('/api/library/file?id=' + charts[0].id)).text(), 'local chart');
  const theaters = await (await get('/api/theaters')).json();
  assert.deepEqual(theaters.map(theater => theater.id), ['Caucasus', 'Sinai']);
  const sinai = theaters.find(theater => theater.id === 'Sinai');
  assert.ok(sinai.airfields.length);
  assert.deepEqual(sinai.beacons, [{ id: 'sample' }]);
  assert.match(await (await get('/route/history')).text(), /<title>Test/);
  assert.match((await get('/assets/pdf.worker.mjs')).headers.get('content-type'), /^text\/javascript/);
  assert.equal((await get('/missing.js')).status, 404);
});

test('sim endpoints and two WebSockets follow ground taxi, client commands and airborne lock', { timeout: 25_000 }, async t => {
  const { server, get } = await fixture(t, { sim: true, theater: 'Sinai' });
  assert.deepEqual(await (await get('/api/health')).json(), { ok: true, mode: 'sim', version: '0.1.0' });
  const network = await (await get('/api/network-info')).json();
  assert.equal(network.port, server.port);
  assert.match(network.primaryUrl, new RegExp('^http://[\\d.]+:' + server.port + '$'));
  const snapshot = await (await get('/api/snapshot')).json();
  assert.equal(snapshot.connection.status, 'SIM_MODE');
  assert.equal(snapshot.connection.theater, 'Sinai');
  assert.equal(snapshot.offlineLock.reason, 'GROUND_ONLINE');
  assert.equal(snapshot.stores.stations.length, 11);
  assert.equal(snapshot.route.length, 4);
  const a = connect(server);
  const b = connect(server);
  await Promise.all([a.wait(message => message.type === 'snapshot'), b.wait(message => message.type === 'snapshot')]);
  assert.equal(a.messages[0].type, 'snapshot');
  assert.equal(b.messages[0].type, 'snapshot');
  a.ws.send(JSON.stringify({ type: 'set_bingo_lbs', bingoLbs: 3210 }));
  a.ws.send(JSON.stringify({ type: 'set_bullseye', lat: 31, lon: 32 }));
  a.ws.send(JSON.stringify({ type: 'add_marker',
    marker: { source: 'manual', affiliation: 'mark', label: 'Test', lat: 31, lon: 32 } }));
  const added = await b.wait(message => message.type === 'markers' && message.payload.length);
  a.ws.send(JSON.stringify({ type: 'remove_marker', id: added.payload[0].id }));
  await b.wait(message => message.type === 'markers' && message.payload.length === 0);
  const edited = await b.wait(message => message.type === 'snapshot' && message.payload.bullseye?.lat === 31);
  assert.equal(edited.payload.bingoLbs, 3210);
  await b.wait(message => message.type === 'telemetry' && message.payload.altAglMeters === 0);
  await b.wait(message => message.type === 'stores' && message.payload.fuelExternalKg < snapshot.stores.fuelExternalKg);
  await b.wait(message => message.type === 'offline_lock' && message.payload.reason === 'AIRBORNE_AUTO_LOCK', 21_000);
  const airborne = await (await get('/api/snapshot')).json();
  assert.equal(airborne.offlineLock.locked, true);
  assert.equal(airborne.ownship.isAirborne, true);
});
