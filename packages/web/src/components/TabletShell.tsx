import { useEffect, useState, type ReactNode } from 'react';
import type { DcsConnectionState, OfflineLockState, TheaterInfo } from '@dcs-efb/shared';
import {
  BookOpen,
  Crosshair,
  EyeOff,
  HardDrive,
  Lock,
  Map as MapIcon,
  Smartphone,
  Unlock,
  X
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue
} from '@/components/ui/select';
import { Separator } from '@/components/ui/separator';
import {
  RuggedCornerBumpers,
  RuggedSideKeys,
  RuggedTopBezel,
  type BrowserFormFactor,
  type DesktopSizePreset
} from '@/components/RuggedBezelParts';

export type MainTab = 'map' | 'sms' | 'docs' | 'cache';

interface TabletShellProps {
  activeTab: MainTab;
  onSelectTab: (tab: MainTab) => void;
  connection: DcsConnectionState;
  offlineLock: OfflineLockState;
  backendOnline: boolean;
  theaters: TheaterInfo[];
  activeTheaterId: string;
  onSelectTheater: (id: string) => void;
  onOpenMobileModal: () => void;
  onToggleManualLock: () => void;
  children: ReactNode;
}

const STORAGE_FORM_KEY = 'dcs-efb-form-factor-v1';

export const NAV_ITEMS: Array<{ id: MainTab; label: string; code: string; icon: typeof MapIcon }> = [
  { id: 'map', label: '地图', code: 'MAP', icon: MapIcon },
  { id: 'sms', label: '挂载', code: 'SMS', icon: Crosshair },
  { id: 'docs', label: '资料', code: 'DOC', icon: BookOpen },
  { id: 'cache', label: '离线包', code: 'PKG', icon: HardDrive }
];

function readStored<T extends string>(key: string, allowed: readonly T[], fallback: T): T {
  try {
    const val = localStorage.getItem(key) as T | null;
    if (val && allowed.includes(val)) return val;
  } catch {
    // ignore storage failures
  }
  return fallback;
}

export function TabletShell({
  activeTab,
  onSelectTab,
  connection,
  offlineLock,
  backendOnline,
  theaters,
  activeTheaterId,
  onSelectTheater,
  onOpenMobileModal,
  onToggleManualLock,
  children
}: TabletShellProps) {
  const isDesktopElectron = Boolean(window.efbDesktop?.isDesktop);
  const [isMobileViewport, setIsMobileViewport] = useState(
    () => !isDesktopElectron && window.innerWidth <= 768
  );
  const [browserFormFactor, setBrowserFormFactor] = useState<BrowserFormFactor>(() =>
    readStored(STORAGE_FORM_KEY, ['landscape', 'portrait', 'fill'] as const, 'landscape')
  );
  const [desktopSizePreset, setDesktopSizePreset] = useState<DesktopSizePreset>('standard');
  const [ghostMode, setGhostMode] = useState(false);
  const [browserGhostPreview, setBrowserGhostPreview] = useState(false);
  const [standbyBlackout, setStandbyBlackout] = useState(false);
  const [zuluTime, setZuluTime] = useState(() => new Date().toISOString().slice(11, 16) + 'Z');

  useEffect(() => {
    if (!isDesktopElectron) {
      document.body.classList.add('standalone-browser');
    }
    const onResize = () => {
      setIsMobileViewport(!isDesktopElectron && window.innerWidth <= 768);
    };
    window.addEventListener('resize', onResize);
    const clock = window.setInterval(() => {
      setZuluTime(new Date().toISOString().slice(11, 16) + 'Z');
    }, 5000);
    const unsubscribeGhost = window.efbDesktop?.onClickThroughChanged((enabled) => {
      setGhostMode(enabled);
    });
    return () => {
      window.removeEventListener('resize', onResize);
      window.clearInterval(clock);
      unsubscribeGhost?.();
    };
  }, [isDesktopElectron]);

  const cycleSize = () => {
    if (isDesktopElectron) {
      setDesktopSizePreset((prev) => {
        const next: DesktopSizePreset =
          prev === 'standard' ? 'wide' : prev === 'wide' ? 'compact' : 'standard';
        window.efbDesktop?.setSizePreset(next);
        return next;
      });
      return;
    }
    setBrowserFormFactor((prev) => {
      const next: BrowserFormFactor =
        prev === 'landscape' ? 'portrait' : prev === 'portrait' ? 'fill' : 'landscape';
      try {
        localStorage.setItem(STORAGE_FORM_KEY, next);
      } catch {
        // ignore
      }
      return next;
    });
  };

  const handleToggleGhost = () => {
    if (isDesktopElectron) {
      window.efbDesktop?.toggleClickThrough();
    } else {
      setBrowserGhostPreview((v) => !v);
    }
  };

  const handlePressPower = () => {
    if (isDesktopElectron) {
      window.efbDesktop?.hideWindow();
    } else {
      setStandbyBlackout((v) => !v);
    }
  };

  // Rugged 2.5D hardware enclosure is always enabled on desktop/Electron; mobile browsers stay full-screen
  const isRugged = !isMobileViewport;
  const effectiveGhost = isDesktopElectron ? ghostMode : browserGhostPreview;

  const sizeLabel = isDesktopElectron
    ? desktopSizePreset === 'wide'
      ? '宽屏'
      : desktopSizePreset === 'compact'
        ? '紧凑'
        : '标准'
    : browserFormFactor === 'portrait'
      ? '竖屏'
      : browserFormFactor === 'fill'
        ? '铺满'
        : '横屏';

  const connectionStatus = () => {
    if (!backendOnline) {
      return { tone: 'text-sel', dot: 'bg-sel', label: '演示模式' };
    }
    switch (connection.status) {
      case 'CONNECTED':
        return { tone: 'text-ok', dot: 'bg-ok', label: 'DCS 已连接' };
      case 'SIM_MODE':
        return { tone: 'text-sel', dot: 'bg-sel', label: '模拟飞行' };
      case 'MP_RESTRICTED':
        return { tone: 'text-warn', dot: 'bg-warn', label: '服务器禁止导出' };
      default:
        return { tone: 'text-caution', dot: 'bg-caution animate-pulse', label: '等待进入任务' };
    }
  };

  const status = connectionStatus();
  const lockLabel =
    offlineLock.reason === 'AIRBORNE_AUTO_LOCK'
      ? '空中离线'
      : offlineLock.reason === 'MANUAL_LOCK'
        ? '离线'
        : '在线';

  return (
    <div
      className={cn(
        'tablet-viewport',
        isRugged ? 'mode-rugged' : 'mode-frameless',
        !isDesktopElectron && !isMobileViewport && 'browser-stage',
        !isDesktopElectron && !isMobileViewport && `form-${browserFormFactor}`
      )}
      data-chassis-mode={isRugged ? 'rugged' : 'frameless'}
      data-form-factor={isDesktopElectron ? desktopSizePreset : browserFormFactor}
    >
      <div className={cn('tablet-mount', effectiveGhost && 'ghost-mode')}>
        <div className="tablet-chassis">
          {/* 2.5D Rugged Military Aviation Tablet Exterior */}
          {isRugged && (
            <>
              <RuggedCornerBumpers />
              <div className="rugged-left-grip" aria-hidden="true" />
              <RuggedSideKeys
                isDesktopElectron={isDesktopElectron}
                offlineLock={offlineLock}
                ghostActive={effectiveGhost}
                standbyBlackout={standbyBlackout}
                sizeLabel={sizeLabel}
                onPressPower={handlePressPower}
                onToggleLock={onToggleManualLock}
                onToggleGhost={handleToggleGhost}
                onOpenMobileModal={onOpenMobileModal}
                onCycleSize={cycleSize}
              />
              <RuggedTopBezel
                isDesktopElectron={isDesktopElectron}
                backendOnline={backendOnline}
                connection={connection}
                offlineLock={offlineLock}
                standbyBlackout={standbyBlackout}
              />
            </>
          )}

          {/* Recessed Optical-Bonded Glass Display Cavity */}
          <div className="tablet-screen-well">
            <div className="tablet-screen @container/shell">
              {isRugged && <div className="screen-glass-glare" aria-hidden="true" />}

              {/* Status bar: who we're talking to, network lock, theater, time */}
              <header
                className={cn(
                  'z-30 flex h-10 shrink-0 items-center justify-between gap-2 border-b bg-card px-2.5 @[460px]/shell:h-11 @[460px]/shell:px-3',
                  isDesktopElectron && 'electron-drag'
                )}
              >
                <div className="flex min-w-0 items-center gap-2.5 @[460px]/shell:gap-3.5">
                  <div className="flex min-w-0 items-center gap-2" title={status.label}>
                    <span className={cn('size-2 shrink-0 rounded-full', status.dot)} aria-hidden="true" />
                    <span className="flex min-w-0 flex-col leading-none">
                      <span className={cn('truncate text-xs font-bold', status.tone)}>{status.label}</span>
                      <span className="mono mt-0.5 hidden truncate text-2xs text-muted-foreground @[520px]/shell:block">
                        {connection.aircraftType || 'F-16C_50'}
                      </span>
                    </span>
                  </div>

                  <button
                    type="button"
                    role="switch"
                    aria-checked={offlineLock.locked}
                    onClick={onToggleManualLock}
                    disabled={offlineLock.isAirborne}
                    className={cn(
                      'group flex h-7 shrink-0 cursor-pointer items-center gap-1.5 rounded-[5px] border pr-1 pl-2 text-xs font-bold transition-colors outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:cursor-not-allowed',
                      offlineLock.locked
                        ? 'border-caution/45 bg-caution/10 text-caution'
                        : 'border-input bg-raised/60 text-foreground hover:bg-accent'
                    )}
                    title={
                      offlineLock.isAirborne
                        ? '已离地，自动保持离线，着陆后解除'
                        : offlineLock.locked
                          ? '点击恢复联网加载地图'
                          : '点击锁定为仅用本地地图'
                    }
                    aria-label="离线锁"
                  >
                    {offlineLock.locked ? <Lock className="size-3.5" /> : <Unlock className="size-3.5 text-ok" />}
                    <span>{lockLabel}</span>
                    <span
                      aria-hidden="true"
                      className={cn(
                        'relative ml-0.5 h-3.5 w-6 rounded-[3px] transition-colors',
                        offlineLock.locked ? 'bg-caution/30' : 'bg-input'
                      )}
                    >
                      <span
                        className={cn(
                          'absolute top-0.5 size-2.5 rounded-[2px] transition-[left]',
                          offlineLock.locked ? 'left-3 bg-caution' : 'left-0.5 bg-muted-foreground'
                        )}
                      />
                    </span>
                  </button>
                </div>

                <div className="flex shrink-0 items-center gap-1 @[430px]/shell:gap-1.5">
                  <Select value={activeTheaterId} onValueChange={onSelectTheater}>
                    <SelectTrigger
                      size="sm"
                      className="min-w-[72px] gap-1 px-2"
                      aria-label="切换战区"
                      title="切换战区"
                    >
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent align="end">
                      {theaters.map((t) => (
                        <SelectItem key={t.id} value={t.id}>
                          {t.nameZh}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>

                  <span
                    className="mono hidden px-1.5 text-sm font-bold text-foreground @[490px]/shell:inline"
                    title="协调世界时 (Zulu)"
                  >
                    {zuluTime}
                  </span>

                  <Separator orientation="vertical" className="mx-0.5 hidden h-5 @[490px]/shell:block" />

                  <Button
                    variant="ghost"
                    size="icon-sm"
                    onClick={onOpenMobileModal}
                    title="用手机或平板扫码作为副屏"
                    aria-label="用手机或平板扫码作为副屏"
                  >
                    <Smartphone className="size-4" />
                  </Button>

                  {isDesktopElectron && (
                    <>
                      <Button
                        variant={ghostMode ? 'secondary' : 'ghost'}
                        size="icon-sm"
                        className={cn(ghostMode && 'text-sel')}
                        onClick={() => window.efbDesktop?.toggleClickThrough()}
                        title="鼠标穿透 (Alt+L)"
                        aria-label="切换鼠标穿透"
                        aria-pressed={ghostMode}
                      >
                        <EyeOff className="size-4" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        onClick={() => window.efbDesktop?.hideWindow()}
                        title="隐藏平板 (Alt+K 再次显示)"
                        aria-label="隐藏平板窗口"
                      >
                        <X className="size-4" />
                      </Button>
                    </>
                  )}
                </div>
              </header>

              {/* Active Module Viewport (shadcn @container/main) */}
              <main className="@container/main relative flex min-h-0 flex-1 flex-col overflow-hidden bg-background">
                {children}
              </main>

              {/* Mobile Full-Screen Bottom Navigation (Desktop/Electron uses rugged chin softkeys) */}
              {!isRugged && (
                <nav
                  aria-label="主导航"
                  className="z-30 grid h-14 shrink-0 grid-cols-4 border-t bg-card pb-[env(safe-area-inset-bottom,0px)]"
                >
                  {NAV_ITEMS.map(({ id, label, icon: Icon }) => {
                    const active = activeTab === id;
                    return (
                      <button
                        key={id}
                        type="button"
                        onClick={() => onSelectTab(id)}
                        aria-current={active ? 'page' : undefined}
                        className={cn(
                          'relative flex cursor-pointer flex-col items-center justify-center gap-1 text-xs font-bold transition-colors outline-none focus-visible:bg-accent/50',
                          active ? 'text-foreground' : 'text-muted-foreground hover:text-foreground'
                        )}
                      >
                        {active && (
                          <span
                            className="absolute top-0 right-[30%] left-[30%] h-[3px] rounded-b-[2px] bg-sel"
                            aria-hidden="true"
                          />
                        )}
                        <Icon className={cn('size-5', active ? 'text-sel' : 'text-muted-foreground')} />
                        <span>{label}</span>
                      </button>
                    );
                  })}
                </nav>
              )}

              {/* Stealth Standby Cover (Browser Power Key) */}
              {standbyBlackout && !isDesktopElectron && (
                <button
                  type="button"
                  className="screen-standby-cover"
                  onClick={() => setStandbyBlackout(false)}
                  aria-label="点击唤醒平板屏幕"
                >
                  <span className="standby-clock mono">{zuluTime}</span>
                  <span className="standby-hint">待机中，点按屏幕或 PWR 键唤醒</span>
                </button>
              )}
            </div>
          </div>

          {/* 2.5D Rugged Bottom Chin with Kneeboard Strap Lugs & Backlit Hardware Softkeys */}
          {isRugged && (
            <div className={cn('rugged-bottom-chin', isDesktopElectron && 'bezel-draggable')}>
              <span className="chin-strap-slot" aria-hidden="true" />
              <nav className="chin-hw-keys electron-no-drag" aria-label="平板底部实体导航键">
                {NAV_ITEMS.map(({ id, label, code, icon: Icon }) => (
                  <button
                    key={id}
                    type="button"
                    className={cn('hw-softkey', activeTab === id && 'active')}
                    onClick={() => onSelectTab(id)}
                    aria-current={activeTab === id ? 'page' : undefined}
                  >
                    <span className="hw-softkey-bar" aria-hidden="true" />
                    <Icon size={16} />
                    <span className="hw-softkey-label">
                      {label}
                      <span className="hw-softkey-code">{code}</span>
                    </span>
                  </button>
                ))}
              </nav>
              <span className="chin-strap-slot" aria-hidden="true" />
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
