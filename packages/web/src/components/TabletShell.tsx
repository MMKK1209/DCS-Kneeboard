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
  Moon,
  PlaneTakeoff,
  Smartphone,
  Unlock,
  X
} from 'lucide-react';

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
  const [isMobileViewport, setIsMobileViewport] = useState(() => window.innerWidth <= 768);
  const [showTabletFrame, setShowTabletFrame] = useState(true);
  const [nightTint, setNightTint] = useState(false);
  const [ghostMode, setGhostMode] = useState(false);
  const [zuluTime, setZuluTime] = useState(() => new Date().toISOString().slice(11, 16) + 'Z');

  useEffect(() => {
    if (!isDesktopElectron) {
      document.body.classList.add('standalone-browser');
    }
    const onResize = () => setIsMobileViewport(window.innerWidth <= 768);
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

  const framed = !isMobileViewport && showTabletFrame;

  const connectionBadge = () => {
    if (!backendOnline) {
      return { cls: 'pill-sim', label: '前端演示' };
    }
    switch (connection.status) {
      case 'CONNECTED':
        return { cls: 'pill-ok', label: 'DCS 在线' };
      case 'SIM_MODE':
        return { cls: 'pill-sim', label: '模拟飞行' };
      case 'MP_RESTRICTED':
        return { cls: 'pill-danger', label: '导出受限' };
      default:
        return { cls: 'pill-warn', label: '等待任务' };
    }
  };

  const badge = connectionBadge();

  return (
    <div className={`tablet-viewport ${framed ? 'desktop-framed' : ''}`}>
      <div className={`tablet-chassis ${nightTint ? 'night-tint' : ''} ${ghostMode ? 'ghost-mode' : ''}`}>
        {/* Clean Modern Tablet Status Bar */}
        <header className={`status-bar ${isDesktopElectron ? 'draggable' : ''}`}>
          <div className="status-group">
            <span className="pill pill-aircraft mono">{connection.aircraftType || 'F-16C_50'}</span>
            <span className={`pill ${badge.cls}`}>{badge.label}</span>

            <button
              className={`pill pill-btn ${offlineLock.locked ? 'pill-warn' : 'pill-ok'}`}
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
              <button
                className={`icon-btn ${demoAirborne ? 'active' : ''}`}
                style={{ height: 24, padding: '0 7px', fontSize: 11 }}
                onClick={onToggleDemoAirborne}
                title="在前端独立演示模式下切换地面/离地升空状态，预览自动离线锁"
              >
                <PlaneTakeoff size={12} />
                {demoAirborne ? '模拟降落' : '模拟起飞'}
              </button>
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

            <span className="mono" style={{ fontSize: 11, color: '#93a4b8', padding: '0 2px' }}>
              {zuluTime}
            </span>

            <button
              className={`icon-btn ${nightTint ? 'active' : ''}`}
              onClick={() => setNightTint((v) => !v)}
              title="夜间座舱护眼滤镜"
            >
              <Moon size={13} />
            </button>

            <button className="icon-btn" onClick={onOpenMobileModal} title="手机/平板扫码副屏连接">
              <Smartphone size={13} />
            </button>

            {!isMobileViewport && (
              <button
                className="icon-btn"
                onClick={() => setShowTabletFrame((v) => !v)}
                title={showTabletFrame ? '隐藏平板外框' : '显示平板外框'}
              >
                {showTabletFrame ? <Maximize2 size={13} /> : <Minimize2 size={13} />}
              </button>
            )}

            {isDesktopElectron && (
              <>
                <button
                  className={`icon-btn ${ghostMode ? 'active' : ''}`}
                  onClick={() => window.efbDesktop?.toggleClickThrough()}
                  title="鼠标穿透幽灵模式 (Alt+L)"
                >
                  <EyeOff size={13} />
                </button>
                <button
                  className="icon-btn"
                  onClick={() => window.efbDesktop?.hideWindow()}
                  title="隐藏平板 (Alt+K 再次呼出)"
                >
                  <X size={13} />
                </button>
              </>
            )}
          </div>
        </header>

        {/* Active Module Viewport */}
        <main className="efb-main">{children}</main>

        {/* Bottom Clean iPad-Style Navigation Bar */}
        <nav className="bottom-nav">
          <button className={`nav-tab ${activeTab === 'map' ? 'active' : ''}`} onClick={() => onSelectTab('map')}>
            <MapIcon size={18} />
            <span>航图 MAP</span>
          </button>
          <button className={`nav-tab ${activeTab === 'sms' ? 'active' : ''}`} onClick={() => onSelectTab('sms')}>
            <Crosshair size={18} />
            <span>挂载 SMS</span>
          </button>
          <button className={`nav-tab ${activeTab === 'docs' ? 'active' : ''}`} onClick={() => onSelectTab('docs')}>
            <BookOpen size={18} />
            <span>资料检查单</span>
          </button>
          <button className={`nav-tab ${activeTab === 'cache' ? 'active' : ''}`} onClick={() => onSelectTab('cache')}>
            <HardDrive size={18} />
            <span>离线地图包</span>
          </button>
        </nav>
      </div>
    </div>
  );
}
