import { useMemo, useState } from 'react';
import {
  findTheaterById,
  resolveActiveOverlaysForLayer,
  resolveActivePackForLayer,
  type BoundingBox,
  type OfflineMapPack,
  type TileSourceId
} from '@dcs-efb/shared';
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

  // Resolve active local .pmtiles base packs and HD overlay packs per layer for the current theater
  const activePacksByLayer = useMemo<Partial<Record<TileSourceId, OfflineMapPack>>>(() => {
    const resolved: Partial<Record<TileSourceId, OfflineMapPack>> = {};
    for (const layer of ['dark', 'satellite', 'topo'] as TileSourceId[]) {
      const pack = resolveActivePackForLayer(
        client.mapPackCatalog.packs,
        activeTheater.id,
        layer,
        client.mapPackCatalog.selectedPacks
      );
      if (pack) resolved[layer] = pack;
    }
    return resolved;
  }, [client.mapPackCatalog.packs, client.mapPackCatalog.selectedPacks, activeTheater.id]);

  const activeOverlaysByLayer = useMemo<Partial<Record<TileSourceId, OfflineMapPack[]>>>(() => {
    const resolved: Partial<Record<TileSourceId, OfflineMapPack[]>> = {};
    for (const layer of ['dark', 'satellite', 'topo'] as TileSourceId[]) {
      const overlays = resolveActiveOverlaysForLayer(
        client.mapPackCatalog.packs,
        activeTheater.id,
        layer,
        client.mapPackCatalog.selectedOverlays
      );
      if (overlays.length > 0) resolved[layer] = overlays;
    }
    return resolved;
  }, [client.mapPackCatalog.packs, client.mapPackCatalog.selectedOverlays, activeTheater.id]);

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
          offlinePackOnly={client.mapPackCatalog.offlinePackOnly}
          backendOnline={client.backendOnline}
          ownship={client.snapshot.ownship}
          route={client.snapshot.route}
          bullseye={client.snapshot.bullseye}
          markers={client.snapshot.markers}
          worldObjects={client.snapshot.worldObjects}
          activePacksByLayer={activePacksByLayer}
          activeOverlaysByLayer={activeOverlaysByLayer}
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
          mapPackCatalog={client.mapPackCatalog}
          mapPacksApiSupported={client.mapPacksApiSupported}
          prefetch={client.snapshot.prefetch}
          backendOnline={client.backendOnline}
          onRescanMapPacks={client.rescanMapPacks}
          onSetOfflinePackOnly={client.setOfflinePackOnly}
          onSelectMapPack={client.selectMapPack}
          onToggleOverlayPack={client.toggleOverlayPack}
          onDeleteMapPack={client.deleteMapPack}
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
