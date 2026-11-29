import { useMemo, useState } from 'react';
import { findTheaterById, type BoundingBox } from '@dcs-efb/shared';
import { useEfbClient } from './hooks/useEfbClient';
import { TabletShell, type MainTab } from './components/TabletShell';
import { MovingMap } from './components/MovingMap';
import { F16StoresPanel } from './components/F16StoresPanel';
import { DocsAndChecklists } from './components/DocsAndChecklists';
import { PreflightCachePanel } from './components/PreflightCachePanel';
import { MobileConnectModal } from './components/MobileConnectModal';

export function App() {
  const client = useEfbClient();
  const [activeTab, setActiveTab] = useState<MainTab>('map');
  const [mobileModalOpen, setMobileModalOpen] = useState(false);
  const [viewportBbox, setViewportBbox] = useState<BoundingBox | null>(null);

  const activeTheater = useMemo(
    () =>
      client.theaters.find((t) => t.id === client.activeTheaterId) ??
      findTheaterById(client.activeTheaterId),
    [client.theaters, client.activeTheaterId]
  );

  // Pick a matching local offline .pmtiles pack if available for the active theater
  const activePmtilesUrl = useMemo(() => {
    const files = client.coverage.pmtilesFiles;
    if (files.length === 0) return null;
    const lower = activeTheater.id.toLowerCase();
    const matched = files.find((f) => f.name.toLowerCase().includes(lower)) ?? files[0];
    return matched?.url ?? null;
  }, [client.coverage.pmtilesFiles, activeTheater.id]);

  return (
    <TabletShell
      activeTab={activeTab}
      onSelectTab={setActiveTab}
      connection={client.snapshot.connection}
      offlineLock={client.snapshot.offlineLock}
      backendOnline={client.backendOnline}
      demoAirborne={client.demoAirborne}
      onToggleDemoAirborne={client.toggleDemoAirborne}
      theaters={client.theaters}
      activeTheaterId={activeTheater.id}
      onSelectTheater={client.setActiveTheaterId}
      onOpenMobileModal={() => setMobileModalOpen(true)}
      onToggleManualLock={() => void client.setManualOfflineLock(!client.snapshot.offlineLock.manualLocked)}
    >
      {/* Keep MovingMap mounted to preserve WebGL state & camera zoom across tab switches */}
      <div style={{ display: activeTab === 'map' ? 'block' : 'none', width: '100%', height: '100%' }}>
        <MovingMap
          theater={activeTheater}
          connection={client.snapshot.connection}
          offlineLock={client.snapshot.offlineLock}
          backendOnline={client.backendOnline}
          ownship={client.snapshot.ownship}
          route={client.snapshot.route}
          bullseye={client.snapshot.bullseye}
          markers={client.snapshot.markers}
          pmtilesUrl={activePmtilesUrl}
          onAddMarker={client.addMarker}
          onRemoveMarker={client.removeMarker}
          onSetBullseye={client.setBullseye}
          onViewportChange={setViewportBbox}
        />
      </div>

      {activeTab === 'sms' && (
        <F16StoresPanel
          stores={client.snapshot.stores}
          bingoLbs={client.snapshot.bingoLbs}
          onChangeBingoLbs={client.setBingoLbs}
        />
      )}

      {activeTab === 'docs' && (
        <DocsAndChecklists
          library={client.library}
          onRefreshLibrary={client.refreshLibrary}
          fetchChecklist={client.fetchChecklist}
        />
      )}

      {activeTab === 'cache' && (
        <PreflightCachePanel
          theaters={client.theaters}
          viewportBbox={viewportBbox}
          offlineLock={client.snapshot.offlineLock}
          coverage={client.coverage}
          prefetch={client.snapshot.prefetch}
          backendOnline={client.backendOnline}
          onStartPrefetch={client.startPrefetch}
          onCancelPrefetch={client.cancelPrefetch}
          onSetManualLock={client.setManualOfflineLock}
        />
      )}

      <MobileConnectModal
        open={mobileModalOpen}
        networkInfo={client.networkInfo}
        backendOnline={client.backendOnline}
        onClose={() => setMobileModalOpen(false)}
      />
    </TabletShell>
  );
}
