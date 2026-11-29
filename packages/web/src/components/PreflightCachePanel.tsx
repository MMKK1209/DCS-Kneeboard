import { useState } from 'react';
import {
  estimateTileCount,
  type BoundingBox,
  type CacheCoverageReport,
  type OfflineLockState,
  type PrefetchProgress,
  type PrefetchRequest,
  type TheaterInfo,
  type TileSourceId
} from '@dcs-efb/shared';
import { Download, HardDrive, Lock, ShieldCheck, Unlock, XCircle } from 'lucide-react';

interface PreflightCachePanelProps {
  theaters: TheaterInfo[];
  viewportBbox: BoundingBox | null;
  offlineLock: OfflineLockState;
  coverage: CacheCoverageReport;
  prefetch: PrefetchProgress | null;
  backendOnline: boolean;
  onStartPrefetch: (req: PrefetchRequest) => Promise<{ ok: boolean; error?: string }>;
  onCancelPrefetch: () => Promise<void>;
  onSetManualLock: (locked: boolean) => Promise<void>;
}

const ZOOM_PRESETS = [
  { id: 'cruise', label: 'Z6–Z10 巡航轻量', minZoom: 6, maxZoom: 10 },
  { id: 'tactical', label: 'Z6–Z11 战术标准', minZoom: 6, maxZoom: 11 },
  { id: 'approach', label: 'Z6–Z12 含机场细节', minZoom: 6, maxZoom: 12 }
] as const;

export function PreflightCachePanel({
  theaters,
  viewportBbox,
  offlineLock,
  coverage,
  prefetch,
  backendOnline,
  onStartPrefetch,
  onCancelPrefetch,
  onSetManualLock
}: PreflightCachePanelProps) {
  const [selectedSource, setSelectedSource] = useState<TileSourceId>('satellite');
  const [zoomPresetId, setZoomPresetId] = useState<(typeof ZOOM_PRESETS)[number]['id']>('cruise');
  const [feedback, setFeedback] = useState<string | null>(null);

  const zoomPreset = ZOOM_PRESETS.find((z) => z.id === zoomPresetId) ?? ZOOM_PRESETS[0];
  const isRunning = prefetch?.status === 'running';
  const prefetchPct =
    prefetch && prefetch.totalTiles > 0
      ? Math.min(100, Math.round(((prefetch.completedTiles + prefetch.skippedCachedTiles) / prefetch.totalTiles) * 100))
      : 0;

  const triggerPrefetch = async (bbox: BoundingBox, presetName: string) => {
    setFeedback(null);
    const result = await onStartPrefetch({
      source: selectedSource,
      bbox,
      minZoom: zoomPreset.minZoom,
      maxZoom: zoomPreset.maxZoom,
      presetName
    });
    if (!result.ok && result.error) {
      setFeedback(result.error);
    }
  };

  return (
    <div className="panel-scroll">
      {/* Airborne Offline Lock Status Banner */}
      <div className="surface-card">
        <div className="section-heading">
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            {offlineLock.locked ? <Lock size={15} color="#f59e0b" /> : <Unlock size={15} color="#22c55e" />}
            作战断网锁（起飞前加载 · 升空零外网）
          </span>
          <span className={`pill ${offlineLock.locked ? 'pill-warn' : 'pill-ok'}`}>
            {offlineLock.reason === 'AIRBORNE_AUTO_LOCK'
              ? '空中自动锁定'
              : offlineLock.reason === 'MANUAL_LOCK'
                ? '手动锁定离线'
                : '地面整备在线'}
          </span>
        </div>

        <div style={{ fontSize: 12, color: '#93a4b8', lineHeight: 1.6, marginBottom: 10 }}>
          {offlineLock.isAirborne
            ? '当前飞机已处于空中状态（AGL > 15m 且 TAS > 80 kts），后端瓦片代理已熔断一切外网请求，仅从本地磁盘缓存读取底图。着陆停稳后自动解锁。'
            : '当前处于地面停机/滑行整备阶段，你可以预先下载任务区底图瓦片。起飞离地后系统将自动切入离线锁，也可现在手动提前锁死演练。'}
        </div>

        <button
          className="icon-btn"
          disabled={offlineLock.isAirborne}
          onClick={() => void onSetManualLock(!offlineLock.manualLocked)}
        >
          {offlineLock.manualLocked ? <Unlock size={13} /> : <Lock size={13} />}
          {offlineLock.isAirborne
            ? '空中状态禁止解除离线锁'
            : offlineLock.manualLocked
              ? '解除手动离线锁（恢复地面预缓存）'
              : '立即手动锁定为纯离线模式'}
        </button>
      </div>

      {/* Pre-flight Theater Prefetch Controls */}
      <div className="surface-card">
        <div className="section-heading">
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            <Download size={15} color="#38bdf8" />
            起飞前一键预缓存任务区
          </span>
          {!backendOnline && <span className="pill pill-sim">等待后端启动</span>}
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginBottom: 12 }}>
          <div className="segmented">
            {(
              [
                ['satellite', '卫星图'],
                ['topo', '地形图'],
                ['dark', '深色图']
              ] as Array<[TileSourceId, string]>
            ).map(([id, label]) => (
              <button
                key={id}
                className={`seg-btn ${selectedSource === id ? 'active' : ''}`}
                onClick={() => setSelectedSource(id)}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="segmented">
            {ZOOM_PRESETS.map((zp) => (
              <button
                key={zp.id}
                className={`seg-btn ${zoomPresetId === zp.id ? 'active' : ''}`}
                onClick={() => setZoomPresetId(zp.id)}
              >
                {zp.label}
              </button>
            ))}
          </div>
        </div>

        {feedback && (
          <div
            style={{
              padding: '8px 10px',
              borderRadius: 8,
              background: 'rgba(245, 158, 11, 0.12)',
              border: '1px solid rgba(245, 158, 11, 0.35)',
              color: '#fde68a',
              fontSize: 12,
              marginBottom: 10
            }}
          >
            {feedback}
          </div>
        )}

        {isRunning && prefetch && (
          <div
            style={{
              padding: 10,
              borderRadius: 8,
              background: '#0f141b',
              border: '1px solid rgba(56, 189, 248, 0.4)',
              marginBottom: 12
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
              <span style={{ fontSize: 12, fontWeight: 600 }}>
                正在预下载：{prefetch.presetName ?? prefetch.source} ({prefetchPct}%)
              </span>
              <button className="btn-danger" style={{ padding: '4px 8px' }} onClick={() => void onCancelPrefetch()}>
                <XCircle size={13} />
                取消
              </button>
            </div>
            <div className="bar-track" style={{ marginBottom: 6 }}>
              <div className="bar-fill" style={{ width: `${prefetchPct}%`, background: '#38bdf8' }} />
            </div>
            <div className="mono" style={{ fontSize: 11, color: '#93a4b8' }}>
              已完成 {prefetch.completedTiles} · 跳过已缓存 {prefetch.skippedCachedTiles} · 失败{' '}
              {prefetch.failedTiles} / 共 {prefetch.totalTiles} 块（
              {(prefetch.bytesDownloaded / (1024 * 1024)).toFixed(1)} MB）
            </div>
          </div>
        )}

        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {theaters.map((t) => {
            const tileEst = estimateTileCount(t.bbox, zoomPreset.minZoom, zoomPreset.maxZoom);
            const mbEst = ((tileEst * 24) / 1024).toFixed(1);
            const readiness = coverage.theaterReadiness.find(
              (r) => r.theaterId === t.id && r.source === selectedSource
            );
            return (
              <div
                key={t.id}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 10,
                  padding: '10px 12px',
                  borderRadius: 10,
                  background: '#0f141b',
                  border: '1px solid #263241'
                }}
              >
                <div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 700, fontSize: 13 }}>
                    <span>
                      {t.nameZh} ({t.name})
                    </span>
                    {readiness?.ready ? (
                      <span className="pill pill-ok">
                        <ShieldCheck size={11} /> 已就绪
                      </span>
                    ) : (
                      <span className="pill pill-warn">待预缓存</span>
                    )}
                  </div>
                  <div className="mono" style={{ fontSize: 11, color: '#8fa1b5', marginTop: 3 }}>
                    约 {tileEst.toLocaleString()} 瓦片 · 预计 ~{mbEst} MB（含 {t.airfields.length} 个校准机场）
                  </div>
                </div>
                <button
                  className="btn-primary"
                  disabled={offlineLock.locked || isRunning}
                  onClick={() => void triggerPrefetch(t.bbox, `${t.nameZh} ${selectedSource}`)}
                >
                  <Download size={13} />
                  预缓存
                </button>
              </div>
            );
          })}

          {viewportBbox && (
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 10,
                padding: '10px 12px',
                borderRadius: 10,
                background: '#0f141b',
                border: '1px dashed #36475c'
              }}
            >
              <div>
                <div style={{ fontWeight: 700, fontSize: 13 }}>当前地图视野范围</div>
                <div className="mono" style={{ fontSize: 11, color: '#8fa1b5', marginTop: 3 }}>
                  约 {estimateTileCount(viewportBbox, zoomPreset.minZoom, zoomPreset.maxZoom).toLocaleString()} 瓦片（按当前在
                  MAP 页缩放的位置精确预下载）
                </div>
              </div>
              <button
                className="btn-primary"
                disabled={offlineLock.locked || isRunning}
                onClick={() => void triggerPrefetch(viewportBbox, `当前视口 ${selectedSource}`)}
              >
                <Download size={13} />
                缓存当前视口
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Local Disk Cache & PMTiles Summary */}
      <div className="surface-card">
        <div className="section-heading">
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            <HardDrive size={15} color="#22c55e" />
            本地离线存储概览
          </span>
          <span className="mono" style={{ fontSize: 11, color: '#93a4b8' }}>
            {coverage.totalTiles.toLocaleString()} 块 · {(coverage.totalBytes / (1024 * 1024)).toFixed(1)} MB
          </span>
        </div>

        <div className="meta-grid">
          {coverage.bySource.map((s) => (
            <div key={s.source} className="meta-cell">
              <div className="meta-cell-k">{s.source.toUpperCase()} 缓存</div>
              <div className="meta-cell-v mono">
                {s.tileCount.toLocaleString()} 块 · {(s.sizeBytes / (1024 * 1024)).toFixed(1)} MB
              </div>
            </div>
          ))}
        </div>

        <div style={{ fontSize: 11, color: '#8fa1b5', lineHeight: 1.55 }}>
          <strong style={{ color: '#edf2f7' }}>本地 PMTiles 离线矢量包（data/maps/*.pmtiles）：</strong>
          {coverage.pmtilesFiles.length > 0
            ? coverage.pmtilesFiles.map((f) => `${f.name} (${(f.sizeBytes / (1024 * 1024)).toFixed(1)} MB)`).join('、')
            : '暂未检测到 .pmtiles 文件。如需彻底零联网全球矢量图，可将 Protomaps 切出的高加索/西奈 .pmtiles 放入 data/maps/ 目录，地图页会自动启用。'}
        </div>
      </div>
    </div>
  );
}
