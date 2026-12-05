import { randomUUID } from 'node:crypto';
import { BUILTIN_THEATERS, classifyWeapon, normalizeF16Stations } from '@dcs-efb/shared';
import type { DcsConnectionState, DcsObjectScope, DcsWorldObject, EfbConfig, EfbSnapshot,
  PrefetchProgress, ServerWsMessage } from '@dcs-efb/shared';
import { number, object, point } from './http-files.js';
import type { UdpPacket, WorldObjectsPacket } from './udp-receiver.js';

export interface StateExtension {
  onPacket?(packet: UdpPacket): void;
  onRadioMessage?(message: unknown): void;
  onTriggerMessage?(message: unknown): void;
}

export class StateHub {
  private readonly state: EfbSnapshot;
  private readonly listeners = new Set<(message: ServerWsMessage) => void>();
  private readonly extensions = new Set<StateExtension>();
  private airborneSince: number | undefined;
  private landedSince: number | undefined;
  private lastTelemetryAt: number | undefined;
  private restricted = false;
  private worldObjectSequence = -1;
  private worldObjectCoalition: WorldObjectsPacket['coalition'];
  private worldObjectsAt: number | undefined;
  private pendingWorldObjects: { parts: number; chunks: Map<number, DcsWorldObject[]> } | undefined;

  constructor(config: EfbConfig['flight'], private readonly sim = false, private readonly now = Date.now) {
    this.state = {
      connection: { status: 'DISCONNECTED', ownshipAllowed: false, missionRunning: false,
        theater: config.defaultTheater, aircraftType: '', lastPacketAt: null },
      offlineLock: { locked: false, manualLocked: false, isAirborne: false,
        reason: 'GROUND_ONLINE', updatedAt: now() },
      ownship: null, stores: null, route: [],
      bullseye: BUILTIN_THEATERS.find(theater => theater.id === config.defaultTheater)?.defaultBullseye ?? null,
      bingoLbs: config.defaultBingoLbs, markers: [], worldObjects: { scope: 'inactive', objects: [] }, prefetch: null
    };
  }

  get snapshot(): EfbSnapshot {
    return structuredClone(this.state);
  }

  get offlineLock() {
    return { ...this.state.offlineLock };
  }

  subscribe(listener: (message: ServerWsMessage) => void) {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  registerExtension(plugin: StateExtension) {
    this.extensions.add(plugin);
    return () => this.extensions.delete(plugin);
  }

  dispatchExtension(event: 'onRadioMessage' | 'onTriggerMessage', message: unknown): void {
    this.notifyExtensions(plugin => plugin[event]?.(message));
  }

  private notifyExtensions(notify: (extension: StateExtension) => void): void {
    for (const plugin of this.extensions) {
      try {
        notify(plugin);
      } catch (error) {
        console.error('EFB extension:', error);
      }
    }
  }

  private publish(message: ServerWsMessage): void {
    for (const listener of this.listeners) listener(message);
  }

  private publishSnapshot(): void {
    this.publish({ type: 'snapshot', payload: this.snapshot });
  }

  private updateLock(isAirborne: boolean, manualLocked: boolean, now: number): void {
    const current = this.state.offlineLock;
    if (current.isAirborne === isAirborne && current.manualLocked === manualLocked) return;
    this.state.offlineLock = {
      isAirborne, manualLocked, locked: isAirborne || manualLocked, updatedAt: now,
      reason: manualLocked ? 'MANUAL_LOCK' : isAirborne ? 'AIRBORNE_AUTO_LOCK' : 'GROUND_ONLINE'
    };
    this.publish({ type: 'offline_lock', payload: this.state.offlineLock });
  }

  setManualLock(locked: boolean) {
    this.updateLock(this.state.offlineLock.isAirborne, locked, this.now());
    return this.offlineLock;
  }

  private resetTelemetryTiming(): void {
    this.airborneSince = this.landedSince = this.lastTelemetryAt = undefined;
  }

  private sampleFlight(altAgl: number, tas: number, now: number): void {
    if (this.lastTelemetryAt !== undefined && now - this.lastTelemetryAt > 3000) this.resetTelemetryTiming();
    this.lastTelemetryAt = now;
    this.airborneSince = altAgl > 15 && tas > 41 ? this.airborneSince ?? now : undefined;
    this.landedSince = altAgl <= 5 && tas < 15 ? this.landedSince ?? now : undefined;
    const { manualLocked } = this.state.offlineLock;
    if (this.airborneSince !== undefined && now - this.airborneSince >= 2000) {
      this.updateLock(true, manualLocked, now);
    } else if (this.landedSince !== undefined && now - this.landedSince >= 5000) {
      this.updateLock(false, manualLocked, now);
    }
  }

  private clearFlight(): void {
    this.state.ownship = null;
    this.state.stores = null;
    this.state.route = [];
    this.resetTelemetryTiming();
  }

  private setWorldObjects(scope: DcsObjectScope, objects: DcsWorldObject[] = []): void {
    const current = this.state.worldObjects;
    if (current.scope === scope && current.objects.length === 0 && objects.length === 0) return;
    this.state.worldObjects = { scope, objects };
    this.publish({ type: 'world_objects', payload: this.state.worldObjects });
  }

  private clearWorldObjects(): void {
    this.pendingWorldObjects = undefined;
    this.worldObjectsAt = undefined;
    this.worldObjectCoalition = undefined;
    this.setWorldObjects('inactive');
  }

  private receiveWorldObjects(packet: WorldObjectsPacket): void {
    const { sequence, scope, coalition, part, parts, objects } = packet;
    if (sequence < this.worldObjectSequence) return;
    if (sequence > this.worldObjectSequence) {
      this.worldObjectSequence = sequence;
      if (scope !== this.state.worldObjects.scope || coalition !== this.worldObjectCoalition) {
        this.setWorldObjects(scope);
        this.worldObjectCoalition = coalition;
        this.worldObjectsAt = scope === 'inactive' ? undefined : this.now();
      }
      this.pendingWorldObjects = { parts, chunks: new Map() };
    }
    const pending = this.pendingWorldObjects;
    if (!pending || pending.parts !== parts || scope !== this.state.worldObjects.scope
      || coalition !== this.worldObjectCoalition) return;
    pending.chunks.set(part, objects);
    if (pending.chunks.size !== parts) return;

    this.pendingWorldObjects = undefined;
    this.worldObjectsAt = scope === 'inactive' ? undefined : this.now();
    this.setWorldObjects(scope, Array.from(pending.chunks.values()).flat());
  }

  checkTimeout(): void {
    if (this.worldObjectsAt !== undefined && this.now() - this.worldObjectsAt > 3000) {
      this.clearWorldObjects();
    }
    const connection = this.state.connection;
    if (connection.status === 'DISCONNECTED' || connection.lastPacketAt === null
      || this.now() - connection.lastPacketAt <= 3000) return;
    this.restricted = false;
    this.clearFlight();
    this.state.connection = { ...connection, status: 'DISCONNECTED', ownshipAllowed: false, missionRunning: false };
    this.publish({ type: 'connection_status', payload: this.state.connection });
    this.publishSnapshot();
  }

  receive(packet: UdpPacket): void {
    this.checkTimeout();
    if (packet.kind === 'world_objects') {
      this.receiveWorldObjects(packet);
      return;
    }
    const now = this.now();
    const previous = this.state.connection;
    const connection: DcsConnectionState = { ...previous, lastPacketAt: now };
    let fullUpdate = false;
    if (packet.kind === 'status') {
      if (packet.theater && packet.theater !== connection.theater) {
        this.clearWorldObjects();
        connection.theater = packet.theater;
        this.state.bullseye = BUILTIN_THEATERS.find(theater => theater.id === packet.theater)?.defaultBullseye ?? null;
        fullUpdate = true;
      }
      if (packet.bullseye !== undefined) {
        this.state.bullseye = packet.bullseye;
        fullUpdate = true;
      }
      if (packet.aircraftType !== undefined) connection.aircraftType = packet.aircraftType;
      if (packet.missionRunning !== undefined) connection.missionRunning = packet.missionRunning;
      if (packet.ownshipAllowed !== undefined) {
        connection.ownshipAllowed = packet.ownshipAllowed;
        this.restricted = !packet.ownshipAllowed;
      }
      if (this.restricted || packet.missionRunning === false) {
        fullUpdate ||= !!(this.state.ownship || this.state.stores || this.state.route.length);
        this.clearFlight();
      }
      if (packet.missionRunning === false) {
        this.clearWorldObjects();
        connection.ownshipAllowed = false;
        this.restricted = false;
      }
    } else if (packet.kind === 'telemetry') {
      this.restricted = false;
      Object.assign(connection, { ownshipAllowed: true, missionRunning: true, aircraftType: packet.aircraftType });
    }
    connection.status = this.restricted ? 'MP_RESTRICTED'
      : packet.kind === 'status' && packet.missionRunning === false ? 'DISCONNECTED'
      : this.sim ? 'SIM_MODE' : 'CONNECTED';
    this.state.connection = connection;
    if (previous.status !== connection.status || previous.theater !== connection.theater
      || previous.aircraftType !== connection.aircraftType || previous.missionRunning !== connection.missionRunning
      || previous.ownshipAllowed !== connection.ownshipAllowed) {
      this.publish({ type: 'connection_status', payload: connection });
    }
    if (packet.kind === 'telemetry') {
      this.sampleFlight(packet.altAglMeters, packet.tasMetersPerSec, now);
      const { kind: _kind, ...telemetry } = packet;
      this.state.ownship = { ...telemetry, isAirborne: this.state.offlineLock.isAirborne };
      this.publish({ type: 'telemetry', payload: this.state.ownship });
    } else if (packet.kind === 'stores' && !this.restricted) {
      const { kind: _kind, stations, ...stores } = packet;
      this.state.stores = { ...stores, cannonMaxShells: 510,
        stations: !connection.aircraftType || connection.aircraftType === 'F-16C_50'
          ? normalizeF16Stations(stations, stores.currentStation)
          : stations.map(({ stationIndex, clsid = '', weaponName = '', count = 0 }) => ({
            stationIndex, clsid, weaponName, count, ...classifyWeapon(clsid, weaponName),
            isSelected: stationIndex === stores.currentStation
          }))
      };
      this.publish({ type: 'stores', payload: this.state.stores });
    } else if (packet.kind === 'route' && !this.restricted) {
      this.state.route = packet.waypoints;
      this.publish({ type: 'route', payload: this.state.route });
    }
    if (fullUpdate) this.publishSnapshot();
    this.notifyExtensions(plugin => plugin.onPacket?.(structuredClone(packet)));
  }

  setPrefetch(progress: PrefetchProgress): void {
    this.state.prefetch = { ...progress };
    this.publish({ type: 'prefetch_progress', payload: this.state.prefetch });
  }

  command(message: unknown): void {
    if (!object(message)) return;
    switch (message.type) {
      case 'set_manual_offline_lock':
        if (typeof message.locked === 'boolean') this.setManualLock(message.locked);
        break;
      case 'set_bingo_lbs':
        if (number(message.bingoLbs) && message.bingoLbs >= 0) {
          this.state.bingoLbs = message.bingoLbs;
          this.publishSnapshot();
        }
        break;
      case 'set_bullseye':
        if (point(message)) {
          this.state.bullseye = { lat: message.lat, lon: message.lon };
          this.publishSnapshot();
        }
        break;
      case 'add_marker': {
        const marker = message.marker;
        if (!object(marker) || marker.source !== 'manual' || marker.affiliation !== 'mark'
          || typeof marker.label !== 'string' || !marker.label.trim() || marker.label.length > 200
          || (marker.altMeters !== undefined && !number(marker.altMeters)) || !point(marker)) break;
        this.state.markers.push({ id: randomUUID(), updatedAt: this.now(), source: 'manual',
          affiliation: 'mark', label: marker.label, lat: marker.lat, lon: marker.lon, altMeters: marker.altMeters,
          notes: typeof marker.notes === 'string' ? marker.notes : undefined });
        this.publish({ type: 'markers', payload: this.state.markers });
        break;
      }
      case 'remove_marker':
        this.state.markers = this.state.markers.filter(marker => marker.id !== message.id);
        this.publish({ type: 'markers', payload: this.state.markers });
        break;
    }
  }
}
