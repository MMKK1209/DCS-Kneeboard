import { useCallback, useEffect, useRef, useState } from 'react';
import {
  BUILTIN_THEATERS,
  type CacheCoverageReport,
  type ChecklistDocument,
  type ClientWsMessage,
  type EfbSnapshot,
  type LibraryCatalog,
  type NetworkInfo,
  type PrefetchRequest,
  type ServerWsMessage,
  type TacticalEntityMarker,
  type TheaterInfo
} from '@dcs-efb/shared';
import {
  BUILTIN_F16_CHECKLIST,
  createDemoOwnship,
  createDemoRoute,
  createDemoStores,
  createInitialDemoSnapshot,
  DEMO_COVERAGE,
  DEMO_LIBRARY,
  DEMO_NETWORK_INFO
} from '../data/demoFlight';

export interface EfbClientApi {
  snapshot: EfbSnapshot;
  backendOnline: boolean;
  theaters: TheaterInfo[];
  activeTheaterId: string;
  setActiveTheaterId: (id: string) => void;
  library: LibraryCatalog;
  coverage: CacheCoverageReport;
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
  const [networkInfo, setNetworkInfo] = useState<NetworkInfo>(DEMO_NETWORK_INFO);

  const wsRef = useRef<WebSocket | null>(null);
  const demoAngleRef = useRef(0.4);
  const demoFuelBurnRef = useRef(0);
  const backendOnlineRef = useRef(false);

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
      await Promise.all([refreshLibrary(), refreshCoverage()]);
    } catch {
      // Backend offline; keep defaults
    }
  }, [isHttpOrigin, refreshCoverage, refreshLibrary]);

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
        try {
          const msg = JSON.parse(String(event.data)) as ServerWsMessage;
          setSnapshot((prev) => {
            switch (msg.type) {
              case 'snapshot':
                if (msg.payload.connection.theater) {
                  setActiveTheaterIdState(msg.payload.connection.theater);
                }
                return msg.payload;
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
        wsRef.current = null;
        if (backendOnlineRef.current) {
          backendOnlineRef.current = false;
          setBackendOnline(false);
        }
        if (!disposed) {
          reconnectTimer = window.setTimeout(connect, 4000);
        }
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

  const startPrefetch = useCallback(
    async (req: PrefetchRequest): Promise<{ ok: boolean; error?: string }> => {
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
    fetchChecklist
  };
}
