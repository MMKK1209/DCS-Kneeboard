import {
  F16_STATION_LAYOUT,
  formatDurationHm,
  kgToLbs,
  type PayloadAndFuelState,
  type StationItem
} from '@dcs-efb/shared';
import { Flame, Fuel, Minus, Plus, ShieldAlert } from 'lucide-react';
import { Badge, Button } from './ui';

interface F16StoresPanelProps {
  stores: PayloadAndFuelState | null;
  bingoLbs: number;
  onChangeBingoLbs: (lbs: number) => void;
}

const STATION_COORDS: Record<number, { x: number; y: number }> = {
  1: { x: 26, y: 150 },
  2: { x: 64, y: 146 },
  3: { x: 96, y: 140 },
  4: { x: 128, y: 134 },
  5: { x: 180, y: 162 },
  6: { x: 232, y: 134 },
  7: { x: 264, y: 140 },
  8: { x: 296, y: 146 },
  9: { x: 334, y: 150 },
  10: { x: 148, y: 92 },
  11: { x: 212, y: 92 }
};

function categoryColor(cat: StationItem['category'], selected: boolean): string {
  if (selected) return '#f59e0b';
  switch (cat) {
    case 'aa':
      return '#38bdf8';
    case 'sead':
      return '#f59e0b';
    case 'ag':
      return '#fb7185';
    case 'tank':
      return '#60a5fa';
    case 'pod':
      return '#22c55e';
    default:
      return '#475569';
  }
}

export function F16StoresPanel({ stores, bingoLbs, onChangeBingoLbs }: F16StoresPanelProps) {
  if (!stores) {
    return (
      <div className="panel-scroll">
        <div className="surface-card" style={{ textAlign: 'center', padding: 32, color: '#93a4b8' }}>
          正在等待 F-16C 挂载与燃油遥测数据…（若在联机服，请确认服务器允许自机导出）
        </div>
      </div>
    );
  }

  const internalLbs = Math.round(kgToLbs(stores.fuelInternalKg));
  const externalLbs = Math.round(kgToLbs(stores.fuelExternalKg));
  const totalLbs = internalLbs + externalLbs;
  const maxRefLbs = 12000;
  const fuelRatio = Math.min(100, (totalLbs / maxRefLbs) * 100);
  const fuelFlowPph = Math.round(kgToLbs(stores.fuelFlowKgPerSec) * 3600);
  const playtimeSec =
    stores.fuelFlowKgPerSec > 0.02
      ? Math.round((stores.fuelInternalKg + stores.fuelExternalKg) / stores.fuelFlowKgPerSec)
      : null;

  const isBingo = totalLbs <= bingoLbs;
  const isCriticalFuel = totalLbs <= 1200;
  const gunRatio = Math.min(100, (stores.cannonShells / Math.max(1, stores.cannonMaxShells)) * 100);

  return (
    <div className="panel-scroll">
      <div className="sms-layout">
        {/* Left: Top-Down F-16CM Block 50 11-Station Diagram */}
        <div className="surface-card">
          <div className="section-heading">
            <span>F-16CM Block 50 挂载拓扑（SMS）</span>
            <span className="mono" style={{ fontSize: 11, color: '#f59e0b' }}>
              {stores.currentStation > 0 ? `选中挂架 #${stores.currentStation}` : '未选中武器站'}
            </span>
          </div>

          <svg viewBox="0 0 360 236" width="100%" style={{ display: 'block', maxHeight: 240 }}>
            {/* Clean F-16C Viper Silhouette */}
            <g fill="#14151a" stroke="#3f3f46" strokeWidth="1.4">
              {/* Fuselage + Nose */}
              <path d="M180 12 L192 52 L195 102 L195 186 L188 212 L172 212 L165 186 L165 102 L168 52 Z" />
              {/* Main Wings */}
              <path d="M165 102 L34 148 L34 166 L165 162 Z" />
              <path d="M195 102 L326 148 L326 166 L195 162 Z" />
              {/* Horizontal Stabilizers */}
              <path d="M168 186 L112 212 L112 222 L168 208 Z" />
              <path d="M192 186 L248 212 L248 222 L192 208 Z" />
              {/* Canopy */}
              <ellipse cx="180" cy="68" rx="7" ry="18" fill="#182230" stroke="#38bdf8" strokeOpacity="0.48" />
            </g>

            {/* 11 Pylon Nodes */}
            {stores.stations.map((st) => {
              const pos = STATION_COORDS[st.stationIndex];
              const meta = F16_STATION_LAYOUT.find((m) => m.stationIndex === st.stationIndex);
              if (!pos || !meta) return null;
              const col = categoryColor(st.category, st.isSelected);
              return (
                <g key={st.stationIndex}>
                  <circle
                    cx={pos.x}
                    cy={pos.y}
                    r={st.isSelected ? 10 : 8}
                    fill={st.category === 'empty' ? '#09090b' : '#18181b'}
                    stroke={col}
                    strokeWidth={st.isSelected ? 2.4 : 1.6}
                  />
                  <text
                    x={pos.x}
                    y={pos.y + 3.5}
                    textAnchor="middle"
                    fill={st.category === 'empty' ? '#71717a' : '#fafafa'}
                    fontSize="9"
                    fontWeight="700"
                    fontFamily="Consolas, monospace"
                  >
                    {meta.code}
                  </text>
                  {st.category !== 'empty' && (
                    <text
                      x={pos.x}
                      y={st.stationIndex >= 10 ? pos.y - 13 : pos.y + 21}
                      textAnchor="middle"
                      fill={col}
                      fontSize="8"
                      fontWeight="600"
                      fontFamily="Consolas, monospace"
                    >
                      {st.count > 1 ? `${st.count}×` : ''}
                      {st.shortLabel.slice(0, 8)}
                    </text>
                  )}
                </g>
              );
            })}
          </svg>

          {/* Compact Structured 11-Station Grid */}
          <div className="station-grid">
            {stores.stations.map((st) => {
              const meta = F16_STATION_LAYOUT.find((m) => m.stationIndex === st.stationIndex);
              return (
                <div
                  key={st.stationIndex}
                  className={`station-chip cat-${st.category} ${st.isSelected ? 'selected' : ''}`}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 10, color: '#8fa1b5' }}>
                    <span className="mono" style={{ fontWeight: 700 }}>
                      STA {meta?.code}
                    </span>
                    <span>{meta?.label}</span>
                  </div>
                  <div className="mono" style={{ fontSize: 12, fontWeight: 700 }}>
                    {st.category === 'empty' ? '—' : `${st.shortLabel}${st.count > 1 ? ` ×${st.count}` : ''}`}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Right: Fuel (LBS) + Bingo + Gun + Countermeasures */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div className="surface-card">
            <div className="section-heading">
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                <Fuel size={15} color="#38bdf8" />
                燃油与留空续航（LBS）
              </span>
              {isBingo && (
                <Badge variant={isCriticalFuel ? 'danger' : 'warn'} dot>
                  {isCriticalFuel ? '油量危急' : 'BINGO 返航'}
                </Badge>
              )}
            </div>

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: 8 }}>
              <div>
                <div className="fuel-big mono" style={{ color: isCriticalFuel ? '#f87171' : isBingo ? '#fbbf24' : 'var(--foreground)' }}>
                  {totalLbs.toLocaleString()}
                </div>
                <div style={{ fontSize: 11, color: 'var(--muted-foreground)' }}>总剩余油量 (LBS)</div>
              </div>
              <div style={{ textAlign: 'right' }}>
                <div className="mono" style={{ fontSize: 22, fontWeight: 700, color: '#38bdf8' }}>
                  {formatDurationHm(playtimeSec)}
                </div>
                <div style={{ fontSize: 11, color: 'var(--muted-foreground)' }}>预计续航 PLAYTIME</div>
              </div>
            </div>

            <div className="bar-track" style={{ marginBottom: 10 }}>
              <div
                className="bar-fill"
                style={{
                  width: `${fuelRatio}%`,
                  background: isCriticalFuel ? '#ef4444' : isBingo ? '#f59e0b' : '#38bdf8'
                }}
              />
            </div>

            <div className="meta-grid">
              <div className="meta-cell">
                <div className="meta-cell-k">内油 INTERNAL</div>
                <div className="meta-cell-v mono">{internalLbs.toLocaleString()} LBS</div>
              </div>
              <div className="meta-cell">
                <div className="meta-cell-k">外油 EXTERNAL</div>
                <div className="meta-cell-v mono">{externalLbs.toLocaleString()} LBS</div>
              </div>
              <div className="meta-cell">
                <div className="meta-cell-k">瞬时油耗 FF</div>
                <div className="meta-cell-v mono">{fuelFlowPph.toLocaleString()} PPH</div>
              </div>
              <div className="meta-cell">
                <div className="meta-cell-k">BINGO 警戒线</div>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginTop: 2 }}>
                  <Button
                    variant="outline"
                    size="xs"
                    style={{ height: 22, padding: '0 5px' }}
                    onClick={() => onChangeBingoLbs(bingoLbs - 200)}
                    aria-label="降低 Bingo 告警油量"
                  >
                    <Minus size={11} />
                  </Button>
                  <span className="mono" style={{ fontSize: 12, fontWeight: 700, color: '#fbbf24' }}>
                    {bingoLbs}
                  </span>
                  <Button
                    variant="outline"
                    size="xs"
                    style={{ height: 22, padding: '0 5px' }}
                    onClick={() => onChangeBingoLbs(bingoLbs + 200)}
                    aria-label="提高 Bingo 告警油量"
                  >
                    <Plus size={11} />
                  </Button>
                </div>
              </div>
            </div>
          </div>

          <div className="surface-card">
            <div className="section-heading">
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                <Flame size={15} color="#f59e0b" />
                M61A1 20mm 机炮
              </span>
              <span className="mono" style={{ fontSize: 14, fontWeight: 700 }}>
                {stores.cannonShells} / {stores.cannonMaxShells}
              </span>
            </div>
            <div className="bar-track">
              <div
                className="bar-fill"
                style={{ width: `${gunRatio}%`, background: stores.cannonShells < 100 ? '#f59e0b' : '#22c55e' }}
              />
            </div>
          </div>

          <div className="surface-card">
            <div className="section-heading">
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                <ShieldAlert size={15} color="#22c55e" />
                电子对抗 CMDS 余量
              </span>
            </div>
            <div className="meta-grid" style={{ marginBottom: 0 }}>
              <div className="meta-cell">
                <div className="meta-cell-k">箔条 CHAFF</div>
                <div className="meta-cell-v mono" style={{ fontSize: 22, color: stores.chaff <= 10 ? '#f87171' : '#38bdf8' }}>
                  {stores.chaff}
                </div>
              </div>
              <div className="meta-cell">
                <div className="meta-cell-k">热焰弹 FLARE</div>
                <div className="meta-cell-v mono" style={{ fontSize: 22, color: stores.flare <= 10 ? '#f87171' : '#fbbf24' }}>
                  {stores.flare}
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
