# DCS EFB 离线资料库放置指南

本目录（`data/library/`）中的所有文件均 **100% 本地离线读取**，升空后无需任何网络连接。

## 目录结构

* `charts/`：放入机场平面图、进近图、频率表图片（`.png` / `.jpg` / `.webp`）或单页航图 PDF。
* `manuals/`：放入战机 PDF 手册（支持页码记忆与夜间反色护眼阅读）。
* `checklists/`：存放交互式检查单 JSON（已预置 `f16c-block50.json`，可自行复制修改）。
* `../maps/`：可选放入 **Protomaps `.pmtiles`** 单文件剧场离线矢量地图包（彻底永久离线）。

## 推荐的 DCS 专属免费资料来源

1. **Minsky 机场数据与频率全套图（高加索 / 西奈等）**
   * 前往官方 DCS User Files (`https://www.digitalcombatsimulator.com/en/files/`) 搜索 `Minsky`，下载对应剧场的 Aerodrome Data & Frequencies PNG 放入 `charts/`（或直接放在 `Saved Games\DCS\Kneeboard\F-16C_50\`，平板支持自动只读同步）。
2. **Chuck's Guide — F-16CM Viper（免费 PDF）**
   * 前往 `https://chucksguides.com/` 下载 F-16C Viper PDF，放入 `manuals/`。
3. **DCS 本机自带的 F-16C 官方手册与精确导航台**
   * 官方手册位于 `<DCS World>\Mods\aircraft\F-16C\Doc\`，可运行 `scripts/import-dcs-assets.ps1` 一键导入手册与本机 `Beacons.lua`。
4. **彻底离线矢量底图包（可选，Protomaps PMTiles）**
   * 高加索切图参考范围：`--bbox=36.5,40.5,47.5,45.5`
   * 西奈切图参考范围：`--bbox=29.5,27.0,36.2,33.5`
   * 将生成的 `caucasus.pmtiles` / `sinai.pmtiles` 放进 `data/maps/` 即可。
