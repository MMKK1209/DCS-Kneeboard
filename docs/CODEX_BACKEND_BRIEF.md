# Codex 后端开发任务书（Backend & DCS Scripts Brief）

> **致 Codex**：本仓库已由前端 Agent 冻结公共契约层（`packages/shared/`、`docs/API_CONTRACT.md`）并完成前端与桌面壳（`packages/web/`、`packages/desktop/`）。请你严格在你的独占目录内实现后端服务、DCS Lua 脚本与安装导入工具，**不要修改 `packages/web/`、`packages/desktop/` 以及已冻结的 `packages/shared/` 接口签名**（除非发现必须修复的契约缺陷并同步更新 `docs/API_CONTRACT.md`）。

---

## 1. 你的独占工作目录

* `packages/server/` —— Node.js v24 + TypeScript 本地后端与 F-16C 模拟飞行器
* `dcs-scripts/` —— DCS World `Saved Games\DCS\Scripts\` 遥测导出与 Hooks 脚本
* `scripts/` —— Windows PowerShell 非破坏性安装脚本与 DCS 本机资料一键导入脚本

---

## 2. 必须完成的交付清单

### A. `packages/server/`（复用 `@dcs-efb/shared` 类型与工具）

1. **配置加载（`src/config.ts`）**
   * 自动读取根目录 `data/config.json`（若不存在则回退 `data/config.example.json` 并合并默认值）。
2. **UDP 遥测接收（`src/udp-receiver.ts`）**
   * 监听 `127.0.0.1:42069`，容错解析 `docs/API_CONTRACT.md` 第 2 节定义的 4 种报文（`telemetry`、`stores`、`route`、`status`）；
   * 自动调用 `@dcs-efb/shared` 中的 `normalizeF16Stations()` 清洗 F-16C 11 挂架与 HTS/TGP 吊舱名称。
3. **状态中心 & 插件总线（`src/state-hub.ts`）**
   * 维护 `EfbSnapshot`，实现超过 3 秒无 UDP 包自动切换 `DISCONNECTED`；
   * 严格实现 `API_CONTRACT.md` 第 5 节的 **自动离地断网锁迟滞判定**（防抖 2s 上锁、落地 5s 解锁 + 手动锁覆盖）；
   * 暴露简洁的 `registerExtension(plugin)` 钩子接口，预留给二期小队数据链与电台情报解析模块。
4. **离线瓦片缓存代理与预下载器（`src/tile-proxy.ts`）**
   * 完整实现 `GET /api/tiles/:source/:z/:x/:y`、`POST /api/cache/prefetch`、`POST /api/cache/prefetch/cancel`、`GET /api/cache/coverage`、`GET /api/pmtiles`、`GET /api/pmtiles/:filename`（含 HTTP `Range`）；
   * **核心验收红线**：当 `offlineLock.locked === true` 时，未命中缓存的瓦片请求**必须立即返回 `204 No Content`（`X-EFB-Cache: OFFLINE-MISS`），绝不发起任何外部 `fetch` / HTTP 请求**；
   * 支持 `config.tiles.httpProxy`（使用 Node 24 原生 `fetch` 或轻量代理支持）并在 `prefetch` 时限速并发（建议并发 4~6，带 `User-Agent` 遵守 OSM/OpenTopoMap 规范）。
5. **本地资料库服务（`src/library-service.ts`）**
   * 扫描 `data/library/charts/`、`data/library/manuals/`、`data/library/checklists/`；
   * 当 `config.library.syncDcsKneeboard === true` 时，自动检测 `%USERPROFILE%\Saved Games\DCS\Kneeboard\F-16C_50`（及 `DCS.openbeta`）并以**只读模式**列出图片；
   * 实现 `GET /api/library`、`GET /api/library/file?id=...`（带严格路径穿越防护 + PDF `Range` 分片支持）、`GET /api/library/checklists/:id`。
6. **内置 F-16C 离线模拟飞行器（`src/f16-simulator.ts`，`npm run dev:sim`）**
   * 支持命令行参数 `--sim` 与 `--theater=Caucasus|Sinai`；
   * 模拟一架 `F-16C_50` 先在跑道滑行 10 秒（方便测试地面 `GROUND_ONLINE` 状态与预缓存），随后加速拉起离地爬升（自动触发 `AIRBORNE_AUTO_LOCK`！）并沿 4 个航点巡航，附带真实 11 挂架（含 AIM-120C、AIM-9X、AGM-88C、GBU-12、370/300 gal 副油箱、HTS + TGP）与实时耗油。
7. **HTTP + WebSocket 主服务（`src/index.ts`）**
   * 绑定 `0.0.0.0:8420`，实现全部 REST 路由与 `/ws` 广播；
   * 生产模式下自动静态托管 `packages/web/dist`（SPA history fallback 到 `index.html`），确保手机浏览器打开 `http://<PC-IP>:8420` 开箱即用。

### B. `dcs-scripts/`（纯 Lua，兼容 DCS Saved Games & 联机 IC）

1. **`dcs-scripts/DCS-EFB/efb_export.lua`**
   * 使用 `LuaSocket` 非阻塞 UDP（`settimeout(0)`）向 `127.0.0.1:42069` 发送 JSON；
   * 15 Hz 推送 `telemetry`（若 `LoGetSelfData()` 返回 `nil`，每 2 秒发一次 `status` 报告 `ownshipAllowed: false`）；
   * 1 Hz 推送 `stores`（`LoGetPayloadInfo` + `LoGetEngineInfo` + `LoGetSnares`）与 `route`（用 `LoLoCoordinatesToGeoCoordinates(x, z)` 转经纬度）；
   * 必须链式包装原有的 `LuaExportStart` / `LuaExportAfterNextFrame` / `LuaExportStop` 并全程 `pcall` 保护，绝不破坏用户的 SRS、Tacview、DCS-BIOS。
2. **`dcs-scripts/Hooks/dcs-efb-hook.lua`**
   * 通过 `DCS.setUserCallbacks` 监听 `onMissionLoadEnd`、`onSimulationStart`、`onSimulationStop`、`onPlayerChangeSlot`，提取剧场名、牛眼坐标与机型，经 `net.lua2json` UDP 发出；预留注释好的 `onRadioMessage` / `onTriggerMessage` 扩展位。

### C. `scripts/`（PowerShell 工具）

1. **`scripts/install-dcs-scripts.ps1`**：自动发现 `Saved Games\DCS` / `DCS.openbeta`，复制 Lua 文件，自动备份原 `Export.lua` 后幂等追加单行 `pcall(dofile, ...)`。
2. **`scripts/import-dcs-assets.ps1`**：接受 `-DcsPath` 参数，解析 `<DCS>\Mods\terrains\<Caucasus|Sinai>\Beacons.lua` 写入 `data/theaters/*.json`，并复制 `<DCS>\Mods\aircraft\F-16C\Doc\*.pdf` 到 `data/library/manuals/`。

---

## 3. 验收测试要求

请在 `packages/server/` 中编写并跑通自动化测试（`npm run test --workspace=@dcs-efb/server`），必须覆盖：
1. UDP JSON 报文解析与异常包容错；
2. 离地自动断网锁的迟滞切换逻辑；
3. **关键红线测试**：在 `offlineLock.locked === true` 时请求未缓存瓦片，断言返回 `204 No Content` 且**零外网 fetch 调用**；
4. 资料库路径穿越攻击拦截（如 `../` 返回 `400/403`）及 PDF `Range` 分片响应；
5. `--sim` 启动后 `/api/health`、`/api/snapshot` 与 `/ws` 实时遥测流端到端联调通过，且根目录 `npm run build:all` 与 `npm run test:all` 全绿。
