# DCS Kneeboard

DCS World F-16C 电子飞行包，提供实时移动地图、机载状态、交互检查单和局域网副屏。

## Windows 安装

1. 在 [GitHub Releases](https://github.com/MMKK1209/DCS-Kneeboard/releases) 下载 Windows x64 安装包并运行。桌面应用会自动启动本机后端。
2. 至少启动过一次 DCS，以创建 `Saved Games\DCS`。右键单击 Windows 系统托盘中的 EFB 图标，选择 **安装 DCS 遥测脚本**。脚本会保留现有 `Export.lua` 中的其他插件配置。
3. 启动或重启 DCS，进入座舱后查看 EFB。默认使用 `Alt+K` 显示或隐藏窗口，使用 `Alt+L` 切换鼠标穿透。

实时数据通过本机 UDP `42069` 传输。手机或平板可在同一局域网内扫描 EFB 二维码访问本机端口 `8420`。安装后使用 EFB 无需 Node.js、云端账号或 API Key。当前桌面端是置顶窗口，鼠标焦点由 Windows 管理。

## DCS 对象图层

移动地图会显示 DCS 获准导出的模拟单位。更新 EFB 后，请在系统托盘重新安装 DCS 遥测脚本并重启 DCS。

多人任务开启 **Allow object export** 后，EFB 同时检查 DCS 提供的 F10 地图权限。`All` 显示全阵营单位，`Allies Only` 只显示当前玩家阵营的单位。仅本机、仅地图、战争迷雾、扩展规则和无法确认权限的任务会隐藏对象图层。切换任务、断开服务器或更换阵营时，EFB 会清除旧对象。手机副屏同步显示同一份数据。

## 离线地图和资料

安装版默认启用纯离线包模式，随包提供高加索和西奈的 Z6–Z11 矢量底图。地图源自 [Protomaps Basemap](https://docs.protomaps.com/basemaps/downloads) 的 [Source Cooperative 数据集](https://source.coop/protomaps/openstreetmap/v4.pmtiles)，截取区域后分发。地图数据 © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright)，属于 [Open Database License](https://opendatacommons.org/licenses/odbl/1-0/) 下的 Produced Work。

在系统托盘选择 **打开 EFB 数据目录**，可将自己的 `.pmtiles` 放入 `maps`，将航图和 PDF 分别放入 `library/charts` 和 `library/manuals`。随包附带 F-16C 检查单。想加载在线底图时，可在 EFB 的预缓存页面关闭纯离线包模式。

## 源码运行与构建

需要 Node.js 20 或更高版本。首次安装依赖需要联网。

```powershell
npm ci
npm run build:all
npm run dev:server
```

保持后端运行，在另一个终端启动 `npm run dev:desktop`。测试使用 `npm run test:all`。可运行 `scripts/install-dcs-scripts.ps1` 安装 DCS 遥测脚本。

构建 Windows x64 安装包时，先从 [go-pmtiles Releases](https://github.com/protomaps/go-pmtiles/releases) 获取 Windows x64 版 `pmtiles.exe`，然后从项目根目录运行以下命令。构建产物位于 `build/windows`。

```powershell
powershell -ExecutionPolicy Bypass -File scripts/download-release-maps.ps1 -PmtilesPath C:\tools\pmtiles.exe
npm run release:windows
```
