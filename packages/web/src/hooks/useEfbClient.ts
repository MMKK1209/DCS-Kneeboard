import { useCallback, useEffect, useRef, useState } from 'react';
import {
  BUILTIN_THEATERS,
  buildTheaterPackSummaries,
  fallbackPacksFromPmtilesList,
  resolveActiveOverlaysForLayer,
  type CacheCoverageReport,
  type ChecklistDocument,
  type ClientWsMessage,
  type EfbSnapshot,
  type LibraryCatalog,
  type MapPackCatalog,
  type NetworkInfo,
  type PrefetchRequest,
  type ServerWsMessage,
  type TacticalEntityMarker,
  type TheaterInfo,
  type TileSourceId
} from '@dcs-efb/shared';
import {
  BUILTIN_F16_CHECKLIST,
  createDemoOwnship,
  createDemoRoute,
  createDemoStores,
  createInitialDemoSnapshot,
  DEMO_COVERAGE,
  DEMO_LIBRARY,
  DEMO_NETWORK_INFO,
  EMPTY_WORLD_OBJECTS
} from '../data/demoFlight';

export interface EfbClientApi {
  snapshot: EfbSnapshot;
  backendOnline: boolean;
  theaters: TheaterInfo[];
  activeTheaterId: string;
  setActiveTheaterId: (id: string) => void;
  library: LibraryCatalog;
  coverage: CacheCoverageReport;
  mapPackCatalog: MapPackCatalog;
  mapPacksApiSupported: boolean;
  networkInfo: NetworkInfo;
  demoAirborne: boolean;
  toggleDemoAirborne: () => void;
  setManualOfflineLock: (locked: boolean) => Promise<void>;
  addMarker: (marker: Omit<TacticalEntityMarker, 'id' | 'updatedAt'>) => void;
  removeMarker: (id: string) => void;
  setBingoLbs: (bingoLbs: number) => void;
  setBullseye: (lat: number, lon: number) => void;
  startPrefetch: (req: PrefetchRequest) => Promise<{ ok: boolean; error?: string }>;
  cancelPrefetch: () => Promise<void>;
  refreshLibrary: () => Promise<void>;
  refreshCoverage: () => Promise<void>;
  rescanMapPacks: () => Promise<{ ok: boolean; error?: string }>;
  setOfflinePackOnly: (enabled: boolean) => Promise<{ ok: boolean; error?: string }>;
  selectMapPack: (theaterId: string, layer: TileSourceId, packId: string | null) => Promise<{ ok: boolean; error?: string }>;
  toggleOverlayPack: (
    theaterId: string,
    layer: TileSourceId,
    packId: string,
    enabled: boolean
  ) => Promise<{ ok: boolean; error?: string }>;
  deleteMapPack: (filename: string) => Promise<{ ok: boolean; error?: string }>;
  fetchChecklist: (id: string) => Promise<ChecklistDocument | null>;
}

export function useEfbClient(): EfbClientApi {
  const [backendOnline, setBackendOnline] = useState(false);
  const [theaters, setTheaters] = useState<TheaterInfo[]>(BUILTIN_THEATERS);
  const [activeTheaterId, setActiveTheaterIdState] = useState<string>('Caucasus');
  const [demoAirborne, setDemoAirborne] = useState(false);
  const [snapshot, setSnapshot] = useState<EfbSnapshot>(() => createInitialDemoSnapshot('Caucasus', false));
  const [library, setLibrary] = useState<LibraryCatalog>(DEMO_LIBRARY);
  const [coverage, setCoverage] = useState<CacheCoverageReport>(DEMO_COVERAGE);
  const [mapPacksApiSupported, setMapPacksApiSupported] = useState(false);
  const [mapPackCatalog, setMapPackCatalog] = useState<MapPackCatalog>(() => ({
    packs: [],
    offlinePackOnly: false,
    selectedPacks: {},
    selectedOverlays: {},
    byTheater: buildTheaterPackSummaries([], BUILTIN_THEATERS),
    mapsDirHint: 'data/maps'
  }));
  const [networkInfo, setNetworkInfo] = useState<NetworkInfo>(DEMO_NETWORK_INFO);

  const wsRef = useRef<WebSocket | null>(null);
  const demoAngleRef = useRef(0.4);
  const demoFuelBurnRef = useRef(0);
  const backendOnlineRef = useRef(false);
  const theatersRef = useRef<TheaterInfo[]>(BUILTIN_THEATERS);
  theatersRef.current = theaters;
  const mapPackCatalogRef = useRef<MapPackCatalog>(mapPackCatalog);
  mapPackCatalogRef.current = mapPackCatalog;

  const isHttpOrigin =
    window.location.protocol === 'http:' || window.location.protocol === 'https:';

  const sendWs = useCallback((msg: ClientWsMessage) => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(msg));
    }
  }, []);

  const refreshLibrary = useCallback(async () => {
    if (!isHttpOrigin) return;
    try {
      const res = await fetch('/api/library');
      if (res.ok) {
        const data = (await res.json()) as LibraryCatalog;
        setLibrary(data);
      }
    } catch {
      // Backend offline; retain fallback library
    }
  }, [isHttpOrigin]);

  const refreshCoverage = useCallback(async () => {
    if (!isHttpOrigin) return;
    try {
      const res = await fetch('/api/cache/coverage');
      if (res.ok) {
        const data = (await res.json()) as CacheCoverageReport;
        setCoverage(data);
      }
    } catch {
      // Backend offline; retain fallback coverage
    }
  }, [isHttpOrigin]);

  const refreshMapPacks = useCallback(
    async (rescan = false): Promise<{ ok: boolean; error?: string }> => {
      if (!isHttpOrigin) {
        return { ok: false, error: '当前处于离线演示模式，尚未连接本地后端服务。' };
      }
      try {
        const res = await fetch(rescan ? '/api/map-packs/rescan' : '/api/map-packs', {
          method: rescan ? 'POST' : 'GET'
        });
        if (res.ok) {
          const catalog = (await res.json()) as MapPackCatalog;
          setMapPacksApiSupported(true);
          setMapPackCatalog(catalog);
          return { ok: true };
        }
        if (res.status === 404) {
          setMapPacksApiSupported(false);
          // Graceful backward compatibility with servers that only expose /api/pmtiles
          const legacyRes = await fetch('/api/pmtiles');
          if (legacyRes.ok) {
            const legacy = (await legacyRes.json()) as { files?: Array<{ name: string; sizeBytes: number; url: string }> };
            const packs = fallbackPacksFromPmtilesList(legacy.files ?? [], theatersRef.current);
            setMapPackCatalog((prev) => ({
              ...prev,
              packs,
              byTheater: buildTheaterPackSummaries(packs, theatersRef.current, prev.selectedPacks)
            }));
            return { ok: true };
          }
        }
        return { ok: false, error: `扫描离线地图包失败 (${res.status})` };
      } catch (err) {
        return { ok: false, error: err instanceof Error ? err.message : '无法连接本地后端服务' };
      }
    },
    [isHttpOrigin]
  );

  const loadStaticApis = useCallback(async () => {
    if (!isHttpOrigin) return;
    try {
      const [theatersRes, netRes] = await Promise.all([
        fetch('/api/theaters'),
        fetch('/api/network-info')
      ]);
      if (theatersRes.ok) {
        const list = (await theatersRes.json()) as TheaterInfo[];
        if (Array.isArray(list) && list.length > 0) setTheaters(list);
      }
      if (netRes.ok) {
        const info = (await netRes.json()) as NetworkInfo;
        setNetworkInfo(info);
      }
      await Promise.all([refreshLibrary(), refreshCoverage(), refreshMapPacks(false)]);
    } catch {
      // Backend offline; keep defaults
    }
  }, [isHttpOrigin, refreshCoverage, refreshLibrary, refreshMapPacks]);

  // WebSocket live connection with automatic reconnect (only on HTTP/HTTPS origins; app:// runs standalone demo)
  useEffect(() => {
    if (!isHttpOrigin) {
      backendOnlineRef.current = false;
      setBackendOnline(false);
      return;
    }

    let disposed = false;
    let reconnectTimer: number | null = null;

    const connect = () => {
      if (disposed) return;
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const wsUrl = `${protocol}//${window.location.host}/ws`;
      const ws = new WebSocket(wsUrl);
      wsRef.current = ws;

      ws.onopen = () => {
        if (disposed) return;
        backendOnlineRef.current = true;
        setBackendOnline(true);
        void loadStaticApis();
      };

      ws.onmessage = (event) => {
        if (disposed || wsRef.current !== ws) return;
        try {
          const msg = JSON.parse(String(event.data)) as ServerWsMessage;
          setSnapshot((prev) => {
            switch (msg.type) {
              case 'snapshot':
                if (msg.payload.connection.theater) {
                  setActiveTheaterIdState(msg.payload.connection.theater);
                }
                return { ...msg.payload, worldObjects: msg.payload.worldObjects ?? EMPTY_WORLD_OBJECTS };
              case 'telemetry':
                return { ...prev, ownship: msg.payload };
              case 'stores':
                return { ...prev, stores: msg.payload };
              case 'route':
                return { ...prev, route: msg.payload };
              case 'offline_lock':
                return { ...prev, offlineLock: msg.payload };
              case 'prefetch_progress':
                if (msg.payload.status === 'completed') {
                  void refreshCoverage();
                }
                return { ...prev, prefetch: msg.payload };
              case 'markers':
                return { ...prev, markers: msg.payload };
              case 'world_objects':
                return { ...prev, worldObjects: msg.payload };
              case 'connection_status':
                if (msg.payload.theater) {
                  setActiveTheaterIdState(msg.payload.theater);
                }
                return { ...prev, connection: msg.payload };
              default:
                return prev;
            }
          });
        } catch {
          // Ignore malformed frame
        }
      };

      ws.onclose = () => {
        if (disposed || wsRef.current !== ws) return;
        wsRef.current = null;
        if (backendOnlineRef.current) {
          backendOnlineRef.current = false;
          setBackendOnline(false);
        }
        setSnapshot(prev => ({ ...prev, worldObjects: EMPTY_WORLD_OBJECTS }));
        reconnectTimer = window.setTimeout(connect, 4000);
      };

      ws.onerror = () => {
        ws.close();
      };
    };

    connect();
    return () => {
      disposed = true;
      if (reconnectTimer !== null) window.clearTimeout(reconnectTimer);
      wsRef.current?.close();
    };
  }, [isHttpOrigin, loadStaticApis, refreshCoverage]);

  // Built-in standalone frontend F-16C preview loop when backend isn't running yet
  useEffect(() => {
    if (backendOnline) return;
    const timer = window.setInterval(() => {
      if (demoAirborne) {
        demoAngleRef.current += 0.0045;
        demoFuelBurnRef.current += 0.14;
      }
      setSnapshot((prev) => {
        const nextOwnship = createDemoOwnship(activeTheaterId, demoAngleRef.current, demoAirborne);
        const locked = demoAirborne || prev.offlineLock.manualLocked;
        return {
          ...prev,
          ownship: nextOwnship,
          stores: createDemoStores(demoFuelBurnRef.current),
          offlineLock: {
            ...prev.offlineLock,
            isAirborne: demoAirborne,
            locked,
            reason: demoAirborne
              ? 'AIRBORNE_AUTO_LOCK'
              : prev.offlineLock.manualLocked
                ? 'MANUAL_LOCK'
                : 'GROUND_ONLINE',
            updatedAt: Date.now()
          }
        };
      });
    }, 250);
    return () => window.clearInterval(timer);
  }, [activeTheaterId, backendOnline, demoAirborne]);

  const setActiveTheaterId = useCallback(
    (id: string) => {
      setActiveTheaterIdState(id);
      if (!backendOnline) {
        const nextSnap = createInitialDemoSnapshot(id, demoAirborne);
        setSnapshot((prev) => ({
          ...nextSnap,
          bingoLbs: prev.bingoLbs,
          offlineLock: prev.offlineLock,
          route: createDemoRoute(id)
        }));
      }
    },
    [backendOnline, demoAirborne]
  );

  const toggleDemoAirborne = useCallback(() => {
    setDemoAirborne((v) => !v);
  }, []);

  const setManualOfflineLock = useCallback(
    async (locked: boolean) => {
      if (backendOnline) {
        sendWs({ type: 'set_manual_offline_lock', locked });
        try {
          const res = await fetch('/api/offline-lock', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ manualLocked: locked })
          });
          if (res.ok) {
            const state = await res.json();
            setSnapshot((prev) => ({ ...prev, offlineLock: state }));
          }
        } catch {
          // Ignore if transient error
        }
      } else {
        setSnapshot((prev) => {
          const effectiveLocked = prev.offlineLock.isAirborne || locked;
          return {
            ...prev,
            offlineLock: {
              ...prev.offlineLock,
              manualLocked: locked,
              locked: effectiveLocked,
              reason: prev.offlineLock.isAirborne
                ? 'AIRBORNE_AUTO_LOCK'
                : locked
                  ? 'MANUAL_LOCK'
                  : 'GROUND_ONLINE',
              updatedAt: Date.now()
            }
          };
        });
      }
    },
    [backendOnline, sendWs]
  );

  const addMarker = useCallback(
    (marker: Omit<TacticalEntityMarker, 'id' | 'updatedAt'>) => {
      if (backendOnline) {
        sendWs({ type: 'add_marker', marker });
      } else {
        const item: TacticalEntityMarker = {
          ...marker,
          id: `mark-${Date.now()}`,
          updatedAt: Date.now()
        };
        setSnapshot((prev) => ({ ...prev, markers: [...prev.markers, item] }));
      }
    },
    [backendOnline, sendWs]
  );

  const removeMarker = useCallback(
    (id: string) => {
      if (backendOnline) {
        sendWs({ type: 'remove_marker', id });
      } else {
        setSnapshot((prev) => ({
          ...prev,
          markers: prev.markers.filter((m) => m.id !== id)
        }));
      }
    },
    [backendOnline, sendWs]
  );

  const setBingoLbs = useCallback(
    (bingoLbs: number) => {
      const clamped = Math.max(500, Math.min(12000, Math.round(bingoLbs)));
      setSnapshot((prev) => ({ ...prev, bingoLbs: clamped }));
      if (backendOnline) {
        sendWs({ type: 'set_bingo_lbs', bingoLbs: clamped });
      }
    },
    [backendOnline, sendWs]
  );

  const setBullseye = useCallback(
    (lat: number, lon: number) => {
      setSnapshot((prev) => ({ ...prev, bullseye: { lat, lon, label: 'BULLS' } }));
      if (backendOnline) {
        sendWs({ type: 'set_bullseye', lat, lon });
      }
    },
    [backendOnline, sendWs]
  );

  // Keep legacy fallback packs synced when running against a backend without /api/map-packs
  useEffect(() => {
    if (mapPacksApiSupported) return;
    const packs =
      coverage.mapPacks && coverage.mapPacks.length > 0
        ? coverage.mapPacks
        : fallbackPacksFromPmtilesList(coverage.pmtilesFiles, theaters);
    setMapPackCatalog((prev) => ({
      ...prev,
      packs,
      byTheater: buildTheaterPackSummaries(packs, theaters, prev.selectedPacks)
    }));
  }, [coverage.mapPacks, coverage.pmtilesFiles, mapPacksApiSupported, theaters]);

  const rescanMapPacks = useCallback(async () => {
    const result = await refreshMapPacks(true);
    if (result.ok) {
      await refreshCoverage();
    }
    return result;
  }, [refreshCoverage, refreshMapPacks]);

  const setOfflinePackOnly = useCallback(
    async (enabled: boolean): Promise<{ ok: boolean; error?: string }> => {
      setMapPackCatalog((prev) => ({ ...prev, offlinePackOnly: enabled }));
      if (!backendOnline || !isHttpOrigin) {
        return { ok: true };
      }
      try {
        const res = await fetch('/api/map-packs/config', {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ offlinePackOnly: enabled })
        });
        if (res.ok) {
          const catalog = (await res.json()) as MapPackCatalog;
          setMapPacksApiSupported(true);
          setMapPackCatalog(catalog);
          return { ok: true };
        }
        if (res.status === 404) {
          return { ok: true, error: '当前后端版本尚未升级 /api/map-packs/config，仅在本次页面生效。' };
        }
        const body = await res.json().catch(() => ({}));
        return { ok: false, error: body.error ?? `更新纯离线包配置失败 (${res.status})` };
      } catch (err) {
        return { ok: false, error: err instanceof Error ? err.message : '网络请求失败' };
      }
    },
    [backendOnline, isHttpOrigin]
  );

  const selectMapPack = useCallback(
    async (
      theaterId: string,
      layer: TileSourceId,
      packId: string | null
    ): Promise<{ ok: boolean; error?: string }> => {
      const current = mapPackCatalogRef.current;
      const nextSelected: Record<string, Partial<Record<TileSourceId, string>>> = {
        ...current.selectedPacks,
        [theaterId]: { ...(current.selectedPacks[theaterId] ?? {}) }
      };
      if (packId) {
        nextSelected[theaterId][layer] = packId;
      } else {
        delete nextSelected[theaterId][layer];
      }

      setMapPackCatalog((prev) => ({
        ...prev,
        selectedPacks: nextSelected,
        byTheater: buildTheaterPackSummaries(prev.packs, theatersRef.current, nextSelected, prev.selectedOverlays)
      }));

      if (!backendOnline || !isHttpOrigin) {
        return { ok: true };
      }
      try {
        const res = await fetch('/api/map-packs/config', {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ selectedPacks: nextSelected })
        });
        if (res.ok) {
          const catalog = (await res.json()) as MapPackCatalog;
          setMapPacksApiSupported(true);
          setMapPackCatalog(catalog);
          return { ok: true };
        }
        if (res.status === 404) {
          return { ok: true };
        }
        const body = await res.json().catch(() => ({}));
        return { ok: false, error: body.error ?? `保存离线包选择失败 (${res.status})` };
      } catch (err) {
        return { ok: false, error: err instanceof Error ? err.message : '网络请求失败' };
      }
    },
    [backendOnline, isHttpOrigin]
  );

  const toggleOverlayPack = useCallback(
    async (
      theaterId: string,
      layer: TileSourceId,
      packId: string,
      enabled: boolean
    ): Promise<{ ok: boolean; error?: string }> => {
      const current = mapPackCatalogRef.current;
      const currentActive = resolveActiveOverlaysForLayer(
        current.packs,
        theaterId,
        layer,
        current.selectedOverlays
      ).map((p) => p.id);
      const nextSet = new Set(currentActive);
      if (enabled) nextSet.add(packId);
      else nextSet.delete(packId);

      const nextSelectedOverlays: Record<string, Partial<Record<TileSourceId, string[]>>> = {
        ...(current.selectedOverlays ?? {}),
        [theaterId]: {
          ...(current.selectedOverlays?.[theaterId] ?? {}),
          [layer]: [...nextSet]
        }
      };

      setMapPackCatalog((prev) => ({
        ...prev,
        selectedOverlays: nextSelectedOverlays,
        byTheater: buildTheaterPackSummaries(prev.packs, theatersRef.current, prev.selectedPacks, nextSelectedOverlays)
      }));

      if (!backendOnline || !isHttpOrigin) {
        return { ok: true };
      }
      try {
        const res = await fetch('/api/map-packs/config', {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ selectedOverlays: nextSelectedOverlays })
        });
        if (res.ok) {
          const catalog = (await res.json()) as MapPackCatalog;
          setMapPacksApiSupported(true);
          setMapPackCatalog(catalog);
          return { ok: true };
        }
        if (res.status === 404 || res.status === 400) {
          // Graceful local fallback before backend supports selectedOverlays
          return { ok: true };
        }
        const body = await res.json().catch(() => ({}));
        return { ok: false, error: body.error ?? `保存高清叠加包配置失败 (${res.status})` };
      } catch (err) {
        return { ok: false, error: err instanceof Error ? err.message : '网络请求失败' };
      }
    },
    [backendOnline, isHttpOrigin]
  );

  const deleteMapPack = useCallback(
    async (filename: string): Promise<{ ok: boolean; error?: string }> => {
      if (!backendOnline || !isHttpOrigin) {
        return { ok: false, error: '后端未连接，无法删除本地离线包。' };
      }
      try {
        const res = await fetch(`/api/map-packs/${encodeURIComponent(filename)}`, {
          method: 'DELETE'
        });
        if (res.ok) {
          const catalog = (await res.json()) as MapPackCatalog;
          setMapPacksApiSupported(true);
          setMapPackCatalog(catalog);
          await refreshCoverage();
          return { ok: true };
        }
        const body = await res.json().catch(() => ({}));
        return { ok: false, error: body.error ?? `删除离线包失败 (${res.status})` };
      } catch (err) {
        return { ok: false, error: err instanceof Error ? err.message : '网络请求失败' };
      }
    },
    [backendOnline, isHttpOrigin, refreshCoverage]
  );

  const startPrefetch = useCallback(
    async (req: PrefetchRequest): Promise<{ ok: boolean; error?: string }> => {
      if (mapPackCatalogRef.current.offlinePackOnly) {
        return { ok: false, error: '已开启「纯离线包模式」，禁止在线预下载；如需临时拉取请先关闭该开关。' };
      }
      if (snapshot.offlineLock.locked) {
        return { ok: false, error: '当前已启用作战离线锁，禁止外网预下载。' };
      }
      if (!backendOnline) {
        return { ok: false, error: '后端服务尚未启动，请先启动本地后端服务后再执行预缓存。' };
      }
      try {
        const res = await fetch('/api/cache/prefetch', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(req)
        });
        if (!res.ok) {
          const body = await res.json().catch(() => ({}));
          return { ok: false, error: body.error ?? `预缓存请求被拒绝 (${res.status})` };
        }
        return { ok: true };
      } catch (err) {
        return { ok: false, error: err instanceof Error ? err.message : '网络请求失败' };
      }
    },
    [backendOnline, snapshot.offlineLock.locked]
  );

  const cancelPrefetch = useCallback(async () => {
    if (!backendOnline) return;
    try {
      await fetch('/api/cache/prefetch/cancel', { method: 'POST' });
    } catch {
      // ignore
    }
  }, [backendOnline]);

  const fetchChecklist = useCallback(
    async (id: string): Promise<ChecklistDocument | null> => {
      if (backendOnline) {
        try {
          const res = await fetch(`/api/library/checklists/${encodeURIComponent(id)}`);
          if (res.ok) return (await res.json()) as ChecklistDocument;
        } catch {
          // fall back below
        }
      }
      if (id === BUILTIN_F16_CHECKLIST.id) return BUILTIN_F16_CHECKLIST;
      return null;
    },
    [backendOnline]
  );

  return {
    snapshot,
    backendOnline,
    theaters,
    activeTheaterId,
    setActiveTheaterId,
    library,
    coverage,
    mapPackCatalog,
    mapPacksApiSupported,
    networkInfo,
    demoAirborne,
    toggleDemoAirborne,
    setManualOfflineLock,
    addMarker,
    removeMarker,
    setBingoLbs,
    setBullseye,
    startPrefetch,
    cancelPrefetch,
    refreshLibrary,
    refreshCoverage,
    rescanMapPacks,
    setOfflinePackOnly,
    selectMapPack,
    toggleOverlayPack,
    deleteMapPack,
    fetchChecklist
  };
}
