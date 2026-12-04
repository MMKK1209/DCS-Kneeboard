import type { ReactNode } from 'react';
import {
  F16_STATION_LAYOUT,
  formatDurationHm,
  kgToLbs,
  type PayloadAndFuelState,
  type StationItem
} from '@dcs-efb/shared';
import { Minus, Plus } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';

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

const CATEGORY_CODE: Record<StationItem['category'], string> = {
  aa: 'A/A',
  ag: 'A/G',
  sead: 'SEAD',
  tank: 'TANK',
  pod: 'POD',
  empty: ''
};

/** Reference capacity for the fuel scale: internal fuel plus a centerline and two wing tanks */
const FUEL_SCALE_LBS = 12000;

// Station symbol colours follow the display convention: white = loaded, gray = empty, cyan = selected
const SYMBOL = {
  loaded: '#e8eff2',
  empty: '#4a5a62',
  selected: '#34d6f5',
  airframe: '#1a252b',
  airframeEdge: '#3a4a53'
};

export function F16StoresPanel({ stores, bingoLbs, onChangeBingoLbs }: F16StoresPanelProps) {
  if (!stores) {
    return (
      <div className="flex flex-1 items-center justify-center p-6">
        <div className="max-w-sm text-center">
          <div className="panel-title">还没有收到挂载数据</div>
          <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
            进入 F-16C 座舱后会自动显示。联机时，服务器需要允许导出本机数据。
          </p>
        </div>
      </div>
    );
  }

  const internalLbs = Math.round(kgToLbs(stores.fuelInternalKg));
  const externalLbs = Math.round(kgToLbs(stores.fuelExternalKg));
  const totalLbs = internalLbs + externalLbs;
  const fuelPct = Math.min(100, (totalLbs / FUEL_SCALE_LBS) * 100);
  const bingoPct = Math.min(100, (bingoLbs / FUEL_SCALE_LBS) * 100);
  const fuelFlowPph = Math.round(kgToLbs(stores.fuelFlowKgPerSec) * 3600);
  const playtimeSec =
    stores.fuelFlowKgPerSec > 0.02
      ? Math.round((stores.fuelInternalKg + stores.fuelExternalKg) / stores.fuelFlowKgPerSec)
      : null;
  const aboveBingoLbs = totalLbs - bingoLbs;
  const timeToBingoSec =
    stores.fuelFlowKgPerSec > 0.02 && aboveBingoLbs > 0
      ? Math.round(aboveBingoLbs / (kgToLbs(stores.fuelFlowKgPerSec)))
      : null;

  const isBingo = totalLbs <= bingoLbs;
  const isCriticalFuel = totalLbs <= 1200;
  const fuelTone = isCriticalFuel ? 'text-warn' : isBingo ? 'text-caution' : 'text-foreground';
  const fuelBar = isCriticalFuel ? 'bg-warn' : isBingo ? 'bg-caution' : 'bg-ok/85';

  const selectedMeta = F16_STATION_LAYOUT.find((m) => m.stationIndex === stores.currentStation);
  const selectedStation = stores.stations.find((s) => s.stationIndex === stores.currentStation);

  return (
    <div className="min-h-0 flex-1 overflow-y-auto p-3 @[460px]/main:p-4">
      <div className="grid grid-cols-1 gap-3 @[720px]/main:grid-cols-[1.2fr_1fr]">
        {/* Stores: planform diagram + station list */}
        <Panel
          title="外挂"
          aside={
            selectedMeta && selectedStation ? (
              <span className="text-xs font-bold text-sel">
                已选 STA {selectedMeta.code} · {selectedStation.shortLabel}
              </span>
            ) : (
              <span className="text-xs text-muted-foreground">未选择武器</span>
            )
          }
        >
          <svg viewBox="0 0 360 236" className="mx-auto block max-h-[250px] w-full" role="img" aria-label="F-16C 挂架示意图">
            <g fill={SYMBOL.airframe} stroke={SYMBOL.airframeEdge} strokeWidth="1.3" strokeLinejoin="round">
              <path d="M180 12 L192 52 L195 102 L195 186 L188 212 L172 212 L165 186 L165 102 L168 52 Z" />
              <path d="M165 102 L34 148 L34 166 L165 162 Z" />
              <path d="M195 102 L326 148 L326 166 L195 162 Z" />
              <path d="M168 186 L112 212 L112 222 L168 208 Z" />
              <path d="M192 186 L248 212 L248 222 L192 208 Z" />
              <ellipse cx="180" cy="68" rx="7" ry="18" fill="#0d1418" />
            </g>

            {stores.stations.map((st) => {
              const pos = STATION_COORDS[st.stationIndex];
              const meta = F16_STATION_LAYOUT.find((m) => m.stationIndex === st.stationIndex);
              if (!pos || !meta) return null;
              const empty = st.category === 'empty';
              const col = st.isSelected ? SYMBOL.selected : empty ? SYMBOL.empty : SYMBOL.loaded;
              return (
                <g key={st.stationIndex} fontFamily="B612, sans-serif" fontWeight="700">
                  {st.isSelected && (
                    <circle cx={pos.x} cy={pos.y} r={13} fill="none" stroke={col} strokeOpacity="0.35" strokeWidth="3" />
                  )}
                  <circle
                    cx={pos.x}
                    cy={pos.y}
                    r={9}
                    fill={st.isSelected ? col : '#0d1418'}
                    stroke={col}
                    strokeWidth={empty ? 1.2 : 1.8}
                    strokeDasharray={empty ? '2 2' : undefined}
                  />
                  <text
                    x={pos.x}
                    y={pos.y + 3.5}
                    textAnchor="middle"
                    fill={st.isSelected ? '#0d1418' : col}
                    fontSize="9.5"
                  >
                    {meta.code}
                  </text>
                  {!empty && (
                    <text
                      x={pos.x}
                      y={st.stationIndex >= 10 ? pos.y - 15 : pos.y + 23}
                      textAnchor="middle"
                      fill={col}
                      fontSize="8.5"
                    >
                      {st.count > 1 ? `${st.count}×` : ''}
                      {st.shortLabel.slice(0, 8)}
                    </text>
                  )}
                </g>
              );
            })}
          </svg>

          <ol className="mt-3 grid grid-cols-1 border-t @[420px]/main:grid-cols-2 @[420px]/main:gap-x-5">
            {stores.stations.map((st) => {
              const meta = F16_STATION_LAYOUT.find((m) => m.stationIndex === st.stationIndex);
              const empty = st.category === 'empty';
              return (
                <li
                  key={st.stationIndex}
                  className={cn(
                    'flex h-9 items-center gap-2.5 border-b border-border/70 text-xs',
                    st.isSelected && 'text-sel'
                  )}
                >
                  <span
                    className={cn(
                      'mono w-7 shrink-0 font-bold',
                      st.isSelected ? 'text-sel' : 'text-muted-foreground'
                    )}
                  >
                    {meta?.code}
                  </span>
                  <span
                    className={cn(
                      'min-w-0 flex-1 truncate font-bold',
                      empty && 'font-normal text-muted-foreground/60'
                    )}
                  >
                    {empty ? '空' : `${st.shortLabel}${st.count > 1 ? ` ×${st.count}` : ''}`}
                  </span>
                  <span className="shrink-0 text-2xs text-muted-foreground">
                    {CATEGORY_CODE[st.category] || meta?.label}
                  </span>
                </li>
              );
            })}
          </ol>
        </Panel>

        <div className="flex flex-col gap-3">
          {/* Fuel: total on the left, endurance on the right, bingo drawn onto the gauge */}
          <Panel
            title="燃油"
            aside={
              isBingo ? (
                <span
                  className={cn(
                    'rounded-[3px] px-1.5 py-0.5 text-xs font-bold',
                    isCriticalFuel ? 'bg-warn text-glass' : 'bg-caution text-glass'
                  )}
                >
                  {isCriticalFuel ? '油量危急' : 'BINGO'}
                </span>
              ) : (
                <span className="text-xs text-muted-foreground">单位 LBS</span>
              )
            }
          >
            <div className="flex items-end justify-between gap-3">
              <div>
                <div className={cn('mono text-[40px] leading-none font-bold', fuelTone)}>
                  {totalLbs.toLocaleString()}
                </div>
                <div className="mt-1.5 text-xs text-muted-foreground">总油量</div>
              </div>
              <div className="text-right">
                <div className="mono text-2xl leading-none font-bold">{formatDurationHm(playtimeSec)}</div>
                <div className="mt-1.5 text-xs text-muted-foreground">按当前油耗可飞</div>
              </div>
            </div>

            <div className="relative mt-4 mb-6">
              <div className="h-2.5 overflow-hidden rounded-[2px] bg-muted">
                <div className={cn('h-full transition-[width] duration-500', fuelBar)} style={{ width: `${fuelPct}%` }} />
              </div>
              <div
                className="absolute -top-1 -bottom-1 w-0.5 bg-caution"
                style={{ left: `calc(${bingoPct}% - 1px)` }}
                aria-hidden="true"
              />
              <span
                className="absolute top-4 -translate-x-1/2 text-2xs font-bold whitespace-nowrap text-caution"
                style={{ left: `${bingoPct}%` }}
              >
                BINGO
              </span>
            </div>

            <dl className="grid grid-cols-3 gap-3 border-t pt-3">
              <Readout label="机内" value={internalLbs.toLocaleString()} />
              <Readout label="副油箱" value={externalLbs.toLocaleString()} />
              <Readout label="油耗 PPH" value={fuelFlowPph.toLocaleString()} />
            </dl>

            <div className="mt-3 flex items-center justify-between gap-3 rounded-[5px] border bg-glass px-3 py-2">
              <div>
                <div className="text-xs font-bold">Bingo 油量</div>
                <div className="mt-0.5 text-2xs text-muted-foreground">
                  {timeToBingoSec !== null ? `约 ${formatDurationHm(timeToBingoSec)} 后到达` : isBingo ? '已低于 Bingo' : '油耗过低，无法估算'}
                </div>
              </div>
              <div className="flex items-center gap-1.5">
                <Button
                  variant="outline"
                  size="icon"
                  className="size-9"
                  onClick={() => onChangeBingoLbs(bingoLbs - 200)}
                  aria-label="Bingo 减少 200 磅"
                >
                  <Minus className="size-4" />
                </Button>
                <span className="mono w-16 text-center text-lg font-bold text-caution">{bingoLbs.toLocaleString()}</span>
                <Button
                  variant="outline"
                  size="icon"
                  className="size-9"
                  onClick={() => onChangeBingoLbs(bingoLbs + 200)}
                  aria-label="Bingo 增加 200 磅"
                >
                  <Plus className="size-4" />
                </Button>
              </div>
            </div>
          </Panel>

          {/* Expendables: one row, three gauges */}
          <Panel title="消耗品">
            <div className="grid grid-cols-3 gap-4">
              <Expendable
                label="机炮"
                value={stores.cannonShells}
                max={stores.cannonMaxShells}
                low={stores.cannonShells < 100}
              />
              <Expendable label="箔条" value={stores.chaff} max={Math.max(60, stores.chaff)} low={stores.chaff <= 10} />
              <Expendable label="红外弹" value={stores.flare} max={Math.max(60, stores.flare)} low={stores.flare <= 10} />
            </div>
          </Panel>
        </div>
      </div>
    </div>
  );
}

function Panel({ title, aside, children }: { title: string; aside?: ReactNode; children: ReactNode }) {
  return (
    <section className="panel p-3.5">
      <header className="mb-3 flex items-center justify-between gap-2">
        <h2 className="panel-title">{title}</h2>
        {aside}
      </header>
      {children}
    </section>
  );
}

function Readout({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0">
      <dt className="text-2xs text-muted-foreground">{label}</dt>
      <dd className="mono mt-0.5 truncate text-base font-bold">{value}</dd>
    </div>
  );
}

function Expendable({ label, value, max, low }: { label: string; value: number; max: number; low: boolean }) {
  const pct = Math.min(100, (value / Math.max(1, max)) * 100);
  return (
    <div className="min-w-0">
      <div className="flex items-baseline justify-between gap-1">
        <span className="text-xs text-muted-foreground">{label}</span>
        <span className={cn('mono text-xl leading-none font-bold', low ? 'text-warn' : 'text-foreground')}>{value}</span>
      </div>
      <div className="mt-2 h-1.5 overflow-hidden rounded-[2px] bg-muted">
        <div className={cn('h-full', low ? 'bg-warn' : 'bg-foreground/45')} style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}
