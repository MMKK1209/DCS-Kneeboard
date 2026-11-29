# DCS World F-16C 电子化膝板（EFB）MVP 实施计划（团队协作定稿）

## 1. 目标与核心原则

构建一套面向 **DCS World（主打联机服务器 + 单机任务，首批主力机型 `F-16C_50`）** 的现代电子飞行包（Electronic Flight Bag, EFB）：

* **地面整备同步、升空零外网依赖**：前端 100% 本地零外部 CDN；起飞前在地面一键预缓存任务区地图瓦片（或放入离线 `.pmtiles` 包），一旦离地升空（`AGL > 15m` 且 `TAS > 80 kts`），后端瓦片代理自动触发 **作战断网锁（`AIRBORNE_AUTO_LOCK`）**，熔断一切外网请求，只读本地缓存与本地资料库。
* **联机完整性检查（IC）100% 合规**：绝不触碰 DCS 游戏本体目录与 `.edm` 模型，仅使用 `Saved Games\DCS\Scripts\` 官方合法接口。
* **简洁普通平板形态 + 手机副屏双模**：PC 端采用简洁现代的普通平板悬浮窗（热键呼出 + 半透明鼠标穿透），同时提供局域网二维码供手机/iPad 浏览器扫码全屏直连。
* **首批内置剧场**：**高加索（Caucasus）** 与 **西奈（Sinai）** 校准机场/导航台图层，并预留二期 **小队协同数据链** 与 **无线电/触发器战报解析** 扩展接口。

## 2. 双 Agent 分工边界（零冲突协议）

| 归属方 | 独占目录 | 负责交付内容 |
| :--- | :--- | :--- |
| **公共契约层（已冻结）** | `package.json`, `tsconfig.base.json`, `packages/shared/`, `docs/`, `data/` 模板 | TypeScript 共享类型、F-16 DED 坐标与牛眼解算、高加索/西奈机场数据、前后端接口契约与任务书。 |
| **前端 Agent（Antigravity）** | `packages/web/`, `packages/desktop/` | 零外链 React + MapLibre GL + PDF.js 平板界面（`MAP`、`SMS`、`DOCS`、`CACHE` 四大模块 + 手机扫码模态 + 内置前端离线演示模式）、Electron 普通平板置顶悬浮壳。 |
| **后端 Agent（Codex）** | `packages/server/`, `dcs-scripts/`, `scripts/` | Node.js UDP 遥测接收、State Hub & 二期插件总线、离线瓦片缓存代理与升空断网锁、HTTP Range 文件流（`.pmtiles`/PDF/航图）、`--sim` 模拟器、DCS Lua 导出/钩子脚本与 PowerShell 安装/导入工具。 |

## 3. 四大 MVP 功能模块

1. **`MAP`（GPS 移动地图）**：
   * 实时自机 F-16 机标与航向延长线、`NORTH-UP` / `TRACK-UP` / 自由拖拽回中；
   * 免 Key 底图切换（深色战术矢量 / 离线 PMTiles、Esri 卫星缓存、OpenTopoMap 地形缓存）；
   * 高加索 & 西奈校准机场（跑道号、标高、TACAN、ILS、塔台频率）与任务预设航路点连线；
   * 任意点击打标生成 **F-16C ICP/DED 专属 DDM 格式坐标（`N DD°MM.MMM' E DDD°MM.MMM'`）**、距自机方位/海里/ETE 与相对 Bullseye BRA。
2. **`SMS`（F-16CM Block 50 挂载与油弹面板）**：
   * 俯视 11 挂架拓扑图（`1~9` 翼尖/翼下/机腹中线 + `10/11` 进气道颊部自动识别 `HTS`/`TGP`），高亮当前选中挂站；
   * M61A1 20mm 余弹、箔条/热焰弹、美制磅（`LBS`）内外油量、可调 Bingo 警戒线与实时续航 `PLAYTIME`。
3. **`DOCS`（离线航图、战机手册与交互式检查单）**：
   * `CHARTS`：高清机场航图与可选只读同步 `Saved Games\DCS\Kneeboard\F-16C_50\` 图片，支持缩放平移；
   * `MANUALS`：本地离线 `pdfjs-dist` PDF 手册阅读器（支持 Chuck's Guide / ED 官方手册、页码记忆与**夜间反色护眼**）；
   * `CHECKLISTS`：内置 F-16CM Block 50 交互式勾选检查单（冷启动 / 起飞前 / Fence In / 着陆 / 紧急处置）。
4. **`CACHE`（起飞前离线预备与作战断网锁）**：
   * 高加索 / 西奈 / 当前视口一键预下载瓦片、缩放深度选择、进度监控与覆盖状态提示；
   * 升空自动熔断外网 + 手动离线锁开关。

## 4. 协作与集成验证流程

1. 前端 Agent 先完成契约层 (`packages/shared`)、文档 (`docs/`)、前端 (`packages/web`) 与桌面壳 (`packages/desktop`)，并通过独立前端 Mock 验证与生产构建；
2. Codex 读取 [API_CONTRACT.md](./API_CONTRACT.md) 与 [CODEX_BACKEND_BRIEF.md](./CODEX_BACKEND_BRIEF.md) 实现 `packages/server/`、`dcs-scripts/` 与 `scripts/`；
3. 联调验收：运行 `npm run build:all` 与 `npm run test:all`，随后通过 `npm run dev:sim` 验证地面缓存 → 离地自动断网锁 → 手机扫码全链路，最终接入真实 DCS World F-16C 联机服飞行。
