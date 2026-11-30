# DCS-KNEEBOARD 前后端接口契约（Frozen Contract v0.1）

本文档与 `packages/shared/src/*.ts` 构成前后端唯一权威契约。**前端（`packages/web`、`packages/desktop`）与后端（`packages/server`、`dcs-scripts/`）均须严格遵守本契约，不得私自更改字段名、路由路径或 HTTP 状态码。**

---

## 1. 端口与网络绑定约定

| 服务 | 默认绑定地址 | 说明 |
| :--- | :--- | :--- |
| **HTTP + WebSocket 主服务** | `0.0.0.0:8420` | 同时服务本机桌面壳与局域网手机/平板；生产模式下静态托管 `packages/web/dist` |
| **DCS 本地 UDP 遥测端口** | `127.0.0.1:42069` | 接收 `efb_export.lua` 与 `dcs-efb-hook.lua` 发来的 UTF-8 JSON UDP 报文 |
| **前端 Vite 开发端口** | `0.0.0.0:5173` | `vite.config.ts` 将 `/api/*` 与 `/ws` 反向代理至 `http://127.0.0.1:8420` |

---

## 2. DCS Lua → 后端 UDP JSON 协议（端口 `42069`）

所有报文为单条 JSON 对象，以 `kind` 字段区分：

1. **高频自机遥测（`15 Hz`，来自 `efb_export.lua`）**
   ```json
   {
     "kind": "telemetry",
     "timestamp": 1732890000000,
     "aircraftType": "F-16C_50",
     "lat": 41.9261,
     "lon": 41.8620,
     "altMslMeters": 4572.0,
     "altAglMeters": 4550.0,
     "headingTrueDeg": 274.5,
     "headingMagDeg": 268.2,
     "pitchDeg": 1.2,
     "bankDeg": -0.5,
     "iasMetersPerSec": 185.0,
     "tasMetersPerSec": 230.0,
     "mach": 0.72
   }
   ```
2. **低频挂载/燃油/对抗（`1 Hz`，来自 `efb_export.lua`）**
   ```json
   {
     "kind": "stores",
     "timestamp": 1732890000000,
     "currentStation": 3,
     "cannonShells": 510,
     "fuelInternalKg": 3100.5,
     "fuelExternalKg": 1950.0,
     "fuelFlowKgPerSec": 0.85,
     "chaff": 60,
     "flare": 60,
     "stations": [
       { "stationIndex": 1, "clsid": "{AIM-120C}", "weaponName": "AIM-120C", "count": 1 }
     ]
   }
   ```
3. **航路点列表（`1 Hz` 或变更时，来自 `efb_export.lua`）**
   ```json
   {
     "kind": "route",
     "waypoints": [
       { "index": 1, "name": "STPT 1", "lat": 41.93, "lon": 41.86, "altMeters": 3000, "isActive": true }
     ]
   }
   ```
4. **导出权限/任务钩子事件（来自 `efb_export.lua` 或 `dcs-efb-hook.lua`）**
   ```json
   {
     "kind": "status",
     "ownshipAllowed": false,
     "theater": "Caucasus",
     "aircraftType": "F-16C_50",
     "missionRunning": true,
     "bullseye": { "lat": 42.177, "lon": 42.047 }
   }
   ```
   *(二期预留：`kind: "intel_message"` 用于转发 `onRadioMessage` / `onTriggerMessage` 文本)*

---

## 3. WebSocket 实时通道（`ws://<host>:8420/ws`）

完整 TypeScript 定义见 `packages/shared/src/telemetry.ts`。

### 3.1 服务端 → 客户端（`ServerWsMessage`）
* 连接建立后**必须立即**发送一次 `{ "type": "snapshot", "payload": EfbSnapshot }`。
* 后续按事件增量广播：
  * `{ "type": "telemetry", "payload": OwnshipTelemetry }`（15 Hz）
  * `{ "type": "stores", "payload": PayloadAndFuelState }`（1 Hz）
  * `{ "type": "route", "payload": WaypointItem[] }`
  * `{ "type": "offline_lock", "payload": OfflineLockState }`
  * `{ "type": "prefetch_progress", "payload": PrefetchProgress }`
  * `{ "type": "markers", "payload": TacticalEntityMarker[] }`
  * `{ "type": "connection_status", "payload": DcsConnectionState }`

### 3.2 客户端 → 服务端（`ClientWsMessage`）
* `{ "type": "set_manual_offline_lock", "locked": boolean }`
* `{ "type": "add_marker", "marker": { "source": "manual", "affiliation": "mark", "label": string, "lat": number, "lon": number, "altMeters"?: number } }`
* `{ "type": "remove_marker", "id": string }`
* `{ "type": "set_bingo_lbs", "bingoLbs": number }`
* `{ "type": "set_bullseye", "lat": number, "lon": number }`

---

## 4. REST API 规范（`/api/*`）

### 4.1 基础状态与网络配对
* `GET /api/health` → `200 { "ok": true, "mode": "dcs" | "sim", "version": "0.1.0" }`
* `GET /api/snapshot` → `200 EfbSnapshot`
* `GET /api/network-info` → `200 { "port": number, "urls": string[], "primaryUrl": string }`（枚举所有非回环 IPv4 局域网地址，供前端离线生成手机扫码二维码）
* `GET /api/config` / `PATCH /api/config` → 读取或更新 `data/config.json`（含热键、代理地址、DCS Kneeboard 同步开关）

### 4.2 地图瓦片代理与作战离线锁（严格红线！）
* `GET /api/tiles/:source/:z/:x/:y`（`source` ∈ `"satellite" | "topo" | "dark"`）
  * **规则 1**：优先查找本地磁盘 `data/tile-cache/<source>/<z>/<x>/<y>.<ext>`，命中则返回 `200` + 对应 `Content-Type`（`image/jpeg` / `image/png` / `application/vnd.mapbox-vector-tile`）+ `X-EFB-Cache: HIT`。
  * **规则 2（硬性断网锁）**：若本地未命中 **且** `offlineLock.locked === true`（包括 `AIRBORNE_AUTO_LOCK` 与 `MANUAL_LOCK`）：
    * **严禁发起任何外部网络请求**；
    * **必须返回 `204 No Content`** 并附带 `X-EFB-Cache: OFFLINE-MISS`（避免 MapLibre 重试风暴）。
  * **规则 3**：仅当本地未命中且 `offlineLock.locked === false`（地面整备态）时，才向上游图源拉取，原子写入磁盘缓存后返回 `200` + `X-EFB-Cache: FETCHED`。
* `GET /api/pmtiles` → `200 { "files": Array<{ "name": string, "sizeBytes": number, "url": string }> }`（扫描 `data/maps/*.pmtiles`）
* `GET /api/pmtiles/:filename` → 支持标准 HTTP `Range: bytes=start-end` 请求（返回 `206 Partial Content`、`Accept-Ranges: bytes`、`Content-Range`），防止路径穿越。

### 4.3 起飞前任务区预缓存与离线锁控制
* `GET /api/cache/coverage` → `200 CacheCoverageReport`（统计各底图源已缓存瓦片数、占用字节，以及高加索/西奈预置区域缓存就绪率）
* `POST /api/cache/prefetch` → 请求体 `PrefetchRequest`
  * 若当前处于离线锁定态（`offlineLock.locked === true`），必须拒绝并返回 `409 Conflict { "error": "OFFLINE_LOCK_ACTIVE" }`；
  * 否则启动后台限速并发预下载任务，返回 `202 Accepted { "jobId": string, "totalTiles": number }`，并通过 WebSocket `prefetch_progress` 实时广播进度。
* `POST /api/cache/prefetch/cancel` → 取消当前预下载任务，返回 `200 { "cancelled": true }`。
* `POST /api/offline-lock` → 请求体 `{ "manualLocked": boolean }` → 返回 `200 OfflineLockState`。

### 4.4 剧场机场/导航台与本地资料库
* `GET /api/theaters` → `200 TheaterInfo[]`（合并 `@dcs-efb/shared` 内置的高加索/西奈数据与 `data/theaters/*.json` 中通过 `Beacons.lua` 导入的扩展数据）
* `GET /api/library` → `200 LibraryCatalog`
  ```typescript
  interface LibraryCatalog {
    charts: LibraryItem[];          // data/library/charts/* + 可选 Saved Games\DCS\Kneeboard\F-16C_50\*
    manuals: LibraryItem[];         // data/library/manuals/*.pdf
    checklists: ChecklistSummary[]; // data/library/checklists/*.json
    kneeboardSyncEnabled: boolean;
    kneeboardPath: string | null;
  }
  ```
* `GET /api/library/file?id=<itemId>` → 流式返回图片或 PDF（**PDF 必须支持 `Range` 分片请求与 `Accept-Ranges: bytes`**，防路径穿越）
* `GET /api/library/checklists/:id` → `200 ChecklistDocument`

### 4.5 离线地图包管理（PMTiles Offline Map Packs，v0.2 扩展，向后兼容）
用于「游戏前预先下载/导入单文件 `.pmtiles` 离线地图包、进游戏零准备直接加载」以及 **双层离线包（全战区底图 `base` + 机场/目标区高清叠加 `overlay`）** 工作流。完整类型与辅助算法定义于 `packages/shared/src/map-packs.ts`：
* `GET /api/map-packs` → `200 MapPackCatalog`
  * 扫描 `data/maps/*.pmtiles`，解析每个 `.pmtiles` 文件的 PMTiles v3 Header 与 Metadata（瓦片格式 `mvt/jpeg/png/webp/avif`、`minZoom/maxZoom`、`bbox`、`vector_layers`、`name`、`attribution` 及可选自定义字段 `efbLayerKind`、`efbPackRole: "base" | "overlay"`）；
  * 复用 `@dcs-efb/shared` 的 `inferMapPackSchema()`、`inferMapPackLayerKind()`、`inferMapPackRole()`、`matchPackTheaters()`、`buildTheaterPackSummaries()` 返回完整目录（含 `packs`、`offlinePackOnly`、`selectedPacks`、`selectedOverlays`、`byTheater`、`mapsDirHint`）。
* `POST /api/map-packs/rescan` → `200 MapPackCatalog`
  * 立即重新扫描 `data/maps/*.pmtiles` 并刷新元数据缓存（供用户拖入新 `.pmtiles` 后免重启热加载）。
* `PATCH /api/map-packs/config` → 请求体 `Partial<EfbMapsConfig>`（`{ "offlinePackOnly"?: boolean, "selectedPacks"?: Record<string, Partial<Record<TileSourceId, string>>>, "selectedOverlays"?: Record<string, Partial<Record<TileSourceId, string[]>>> }`）→ 校验并持久化到 `data/config.json` 的 `maps` 字段，返回最新 `200 MapPackCatalog`。
  * **纯离线包模式红线**：当 `config.maps.offlinePackOnly === true` 时，`GET /api/tiles/:source/:z/:x/:y` 仅允许返回已缓存瓦片（`200 HIT`），未命中必须**零外网请求**并立即返回 `204 No Content` + `X-EFB-Cache: OFFLINE-MISS`；`POST /api/cache/prefetch` 返回 `409 Conflict { "error": "OFFLINE_PACK_ONLY" }`。
* `DELETE /api/map-packs/:filename` → 校验合法文件名（`safeName` + `.pmtiles` 后缀 + `realpath` 严禁越界 `data/maps/`）后删除离线包，清理 `selectedPacks` 与 `selectedOverlays` 中的失效引用并返回最新 `200 MapPackCatalog`（文件不存在返回 `404`，路径穿越返回 `400/403`）。
* 既有 `GET /api/pmtiles`、`GET /api/pmtiles/:filename`（含 `HEAD` 与 `Range: bytes=...` 206 分片）保持 100% 向后兼容；`GET /api/cache/coverage` 可选附带 `mapPacks?: OfflineMapPack[]`。

---

## 5. 自动离地断网锁判定标准

后端 `StateHub` 须严格按如下迟滞算法更新 `OfflineLockState`：
* 升空条件：`altAglMeters > config.flight.airborneAglMeters`（默认 `15m`）**且** `tasMetersPerSec > config.flight.airborneTasMetersPerSec`（默认 `41 m/s ≈ 80 kts`），连续维持 `>= 2 秒` → 自动进入 `reason: "AIRBORNE_AUTO_LOCK", locked: true`。
* 落地解锁条件：`altAglMeters <= 5m` **且** `tasMetersPerSec < 15 m/s (~30 kts)`，连续维持 `>= 5 秒` → 若未开启手动锁，自动恢复 `reason: "GROUND_ONLINE", locked: false`。
* 当 `manualLocked === true` 时，无论在地面还是空中，均强制保持 `locked: true`（空中显示 `AIRBORNE_AUTO_LOCK`，地面显示 `MANUAL_LOCK`）。
