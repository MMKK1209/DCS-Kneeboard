import { useEffect, useState, type ReactNode } from 'react';
import type { DcsConnectionState, OfflineLockState, TheaterInfo } from '@dcs-efb/shared';
import {
  BookOpen,
  Crosshair,
  EyeOff,
  HardDrive,
  Lock,
  Map as MapIcon,
  Maximize2,
  Minimize2,
  PlaneTakeoff,
  Shield,
  Smartphone,
  Unlock,
  X
} from 'lucide-react';
import { cn } from '../lib/utils';
import { Badge, Button } from './ui';
import {
  RuggedCornerBumpers,
  RuggedSideKeys,
  RuggedTopBezel,
  type BrowserFormFactor,
  type ChassisMode,
  type DesktopSizePreset
} from './RuggedBezelParts';

export type MainTab = 'map' | 'sms' | 'docs' | 'cache';

interface TabletShellProps {
  activeTab: MainTab;
  onSelectTab: (tab: MainTab) => void;
  connection: DcsConnectionState;
  offlineLock: OfflineLockState;
  backendOnline: boolean;
  demoAirborne: boolean;
  onToggleDemoAirborne: () => void;
  theaters: TheaterInfo[];
  activeTheaterId: string;
  onSelectTheater: (id: string) => void;
  onOpenMobileModal: () => void;
  onToggleManualLock: () => void;
  children: ReactNode;
}

const STORAGE_CHASSIS_KEY = 'dcs-efb-chassis-mode-v1';
const STORAGE_FORM_KEY = 'dcs-efb-form-factor-v1';

const NAV_ITEMS: Array<{ id: MainTab; label: string; icon: typeof MapIcon }> = [
  { id: 'map', label: '航图 MAP', icon: MapIcon },
  { id: 'sms', label: '挂载 SMS', icon: Crosshair },
  { id: 'docs', label: '资料检查单', icon: BookOpen },
  { id: 'cache', label: '离线地图包', icon: HardDrive }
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
  demoAirborne,
  onToggleDemoAirborne,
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
  const [chassisMode, setChassisMode] = useState<ChassisMode>(() =>
    readStored(STORAGE_CHASSIS_KEY, ['rugged', 'minimal', 'frameless'] as const, 'rugged')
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

  const cycleChassisMode = () => {
    setChassisMode((prev) => {
      const next: ChassisMode =
        prev === 'rugged' ? 'minimal' : prev === 'minimal' ? 'frameless' : 'rugged';
      try {
        localStorage.setItem(STORAGE_CHASSIS_KEY, next);
      } catch {
        // ignore
      }
      return next;
    });
  };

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

  const effectiveMode: ChassisMode = isMobileViewport ? 'frameless' : chassisMode;
  const isRugged = effectiveMode === 'rugged';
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

  const chassisTooltip =
    effectiveMode === 'rugged'
      ? '外壳：拟真军规平板 → 点击切换简洁边框'
      : effectiveMode === 'minimal'
        ? '外壳：简洁平板边框 → 点击切换无边框'
        : '外壳：无边框全屏 → 点击恢复拟真军规平板';

  const connectionBadge = () => {
    if (!backendOnline) {
      return { variant: 'info' as const, label: '前端演示' };
    }
    switch (connection.status) {
      case 'CONNECTED':
        return { variant: 'ok' as const, label: 'DCS 在线' };
      case 'SIM_MODE':
        return { variant: 'info' as const, label: '模拟飞行' };
      case 'MP_RESTRICTED':
        return { variant: 'danger' as const, label: '导出受限' };
      default:
        return { variant: 'warn' as const, label: '等待任务' };
    }
  };

  const badge = connectionBadge();

  return (
    <div
      className={cn(
        'tablet-viewport',
        `mode-${effectiveMode}`,
        !isDesktopElectron && !isMobileViewport && 'browser-stage',
        !isDesktopElectron && !isMobileViewport && `form-${browserFormFactor}`
      )}
      data-chassis-mode={effectiveMode}
      data-form-factor={isDesktopElectron ? desktopSizePreset : browserFormFactor}
    >
      <div className={cn('tablet-mount', effectiveGhost && 'ghost-mode')}>
        <div className="tablet-chassis">
          {/* 2.5D Rugged Hardware Exterior Parts */}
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
            <div className="tablet-screen">
              {isRugged && <div className="screen-glass-glare" aria-hidden="true" />}

              {/* Clean shadcn-styled Top Status Bar */}
              <header className={cn('status-bar', isDesktopElectron && 'draggable')}>
                <div className="status-group">
                  <Badge variant="secondary" className="pill-aircraft mono">
                    {connection.aircraftType || 'F-16C_50'}
                  </Badge>
                  <Badge variant={badge.variant} dot>
                    {badge.label}
                  </Badge>

                  <button
                    type="button"
                    className={cn('pill pill-btn', offlineLock.locked ? 'pill-warn' : 'pill-ok')}
                    onClick={onToggleManualLock}
                    disabled={offlineLock.isAirborne}
                    title={
                      offlineLock.isAirborne
                        ? '已升空：空中离线锁自动生效，着陆后解除'
                        : '点击手动切换地面在线 / 纯离线模式'
                    }
                  >
                    {offlineLock.locked ? <Lock size={11} /> : <Unlock size={11} />}
                    {offlineLock.reason === 'AIRBORNE_AUTO_LOCK'
                      ? '空中离线锁'
                      : offlineLock.reason === 'MANUAL_LOCK'
                        ? '离线锁定'
                        : '地面在线'}
                  </button>

                  {!backendOnline && (
                    <Button
                      variant="outline"
                      size="xs"
                      active={demoAirborne}
                      onClick={onToggleDemoAirborne}
                      title="在前端独立演示模式下切换地面/离地升空状态，预览自动离线锁"
                    >
                      <PlaneTakeoff size={12} />
                      {demoAirborne ? '模拟降落' : '模拟起飞'}
                    </Button>
                  )}
                </div>

                <div className="status-group">
                  <select
                    className="theater-select"
                    value={activeTheaterId}
                    onChange={(e) => onSelectTheater(e.target.value)}
                    title="切换当前查看剧场"
                  >
                    {theaters.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.nameZh}
                      </option>
                    ))}
                  </select>

                  <span className="status-clock mono">{zuluTime}</span>

                  <button
                    type="button"
                    className="icon-btn"
                    onClick={onOpenMobileModal}
                    title="手机/平板扫码副屏连接"
                    aria-label="手机或平板扫码连接"
                  >
                    <Smartphone size={13} />
                  </button>

                  {!isMobileViewport && (
                    <button
                      type="button"
                      className={cn('icon-btn', isRugged && 'active')}
                      onClick={cycleChassisMode}
                      title={chassisTooltip}
                      aria-label="切换平板外壳模式"
                    >
                      {effectiveMode === 'rugged' ? (
                        <Shield size={13} />
                      ) : effectiveMode === 'minimal' ? (
                        <Maximize2 size={13} />
                      ) : (
                        <Minimize2 size={13} />
                      )}
                    </button>
                  )}

                  {isDesktopElectron && (
                    <>
                      <button
                        type="button"
                        className={cn('icon-btn', ghostMode && 'active')}
                        onClick={() => window.efbDesktop?.toggleClickThrough()}
                        title="鼠标穿透幽灵模式 (Alt+L)"
                        aria-label="切换鼠标穿透幽灵模式"
                      >
                        <EyeOff size={13} />
                      </button>
                      <button
                        type="button"
                        className="icon-btn"
                        onClick={() => window.efbDesktop?.hideWindow()}
                        title="隐藏平板 (Alt+K 再次呼出)"
                        aria-label="隐藏平板窗口"
                      >
                        <X size={13} />
                      </button>
                    </>
                  )}
                </div>
              </header>

              {/* Active Module Viewport */}
              <main className="efb-main">{children}</main>

              {/* Clean In-Screen Navigation Bar (Minimal / Frameless / Mobile only — Rugged uses hardware chin keys) */}
              {!isRugged && (
                <nav className="bottom-nav" aria-label="主导航">
                  {NAV_ITEMS.map(({ id, label, icon: Icon }) => (
                    <button
                      key={id}
                      type="button"
                      className={cn('nav-tab', activeTab === id && 'active')}
                      onClick={() => onSelectTab(id)}
                    >
                      <Icon size={18} />
                      <span>{label}</span>
                    </button>
                  ))}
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
                  <span className="standby-hint mono">EFB STANDBY · 点击任意处或按 PWR 唤醒</span>
                </button>
              )}
            </div>
          </div>

          {/* 2.5D Rugged Bottom Chin with Kneeboard Strap Lugs & Backlit Hardware Softkeys */}
          {isRugged && (
            <div className={cn('rugged-bottom-chin', isDesktopElectron && 'bezel-draggable')}>
              <span className="chin-strap-slot" aria-hidden="true" />
              <nav className="chin-hw-keys no-drag" aria-label="平板底部实体导航键">
                {NAV_ITEMS.map(({ id, label, icon: Icon }) => (
                  <button
                    key={id}
                    type="button"
                    className={cn('hw-softkey', activeTab === id && 'active')}
                    onClick={() => onSelectTab(id)}
                  >
                    <span className="hw-softkey-bar" aria-hidden="true" />
                    <Icon size={16} />
                    <span>{label}</span>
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
