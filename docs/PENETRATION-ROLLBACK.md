# 击穿模拟：2026-11-11 版本

2026-11-28 按用户要求，仅将 `/penetration/` 回退到 2026-11-11 的版本。

## 当前入口（2026-12-30 起）

`/models/` 由 `src/shot/` 构建。2026-12-30 把线上版本 `20261230T005041Z-paint-preview-1230` 的模型页功能全部写回源码：弹药详细参数、弹芯碎裂与变形、入射角转正、按质量计算的二次碎片、油箱爆炸、X 光内构、真实弹体模型、实物外观上的保护分析着色、等级筛选。

- 数值核对：同样的车辆、弹药、弹道和随机种子下，线上脚本与源码的 8,700 发模拟和 8,700 次保护分析逐项相同。
- 数据：页面读取 `Data/shot/rollback-20261111/`，本地没有的 `/shot/` 文件由开发和预览服务器向线上读取。外观模型清单是 `src/shot/exterior-models.json`（与线上 `/shot/exterior/index.json` 相同）；`Data/shot/exterior/index.json` 是涂装工具用的较短清单，不要互相替换。
- 模型页专用的多语言文字在 `src/shot/ammo-texts.json` 和 `src/shot/shot-texts.json`。

线上成品的副本（版本 `20261230T022754Z-models-barrel`）仍在 `pages/models/live/`（11 种语言的 HTML）和 `Data/assets/`，设置 `WT_MODELS_PUBLISHED=1` 再启动即可查看，用来对照。

## 2026-11-28 的入口（已被取代）

`pages/models/index.html` 直接加载已验证的历史构建文件，依赖保存在 `Data/assets/`。`src/shot/` 中较新的实现仍保留，但不再作为该页面入口；不要在后续整站构建时重新接回 `src/shot/main.tsx`，除非用户要求更新模拟器。

历史文件来自服务器的 `20261112-aircraft-radar-details-v277.tar.zst`，其 SHA-256 为 `1ab3fec647bed0d5bacaf3a1a4d149c701a580f8c0c80c8925ace57449fb6723`。该版本的发布清单以 `20261111-infrared-countermeasures-v276` 为基线，没有修改击穿模拟；模拟数据时间为 11 月 11 日，页面和逻辑沿用当日已发布的版本。

## 数据固定

`Data/shot/rollback-20261111/` 保存旧版的 488 个模拟数据、几何与网格文件，以及目标车辆引用的 1,272 份拆包内构文件。脚本逻辑、数值和界面沿用旧版，仅把资源 URL 改为此目录；`targets.json` 中的内构 URL 也指向该快照。

使用独立目录是因为自动拆包任务会重建普通 `shot/*.json` 并清理旧拆包快照。此次没有修改自动更新任务，也没有回退科技树、地图或其他页面的数据。普通 `Data/shot/*.json` 保持回退前的内容。

## 校验与恢复材料

本次记录位于 `artifacts/penetration-rollback-20261111/`：

- `manifest.json`：历史依赖和原始文件哈希。
- `frozen-manifest.json`：完整固定快照和最终发布文件哈希。
- `local-before/`：本地入口与原始数据备份。
- `stage-browser.json`、`live-browser.json`：桌面和手机交互验证。
- `receipt.json`：线上变更范围与其他文件保留校验。
- `other-pages-live.json`：其余 13 个页面的 HTTPS 返回内容与回退前哈希一致。

线上恢复资料：`/var/backups/wt-page-updates/20261128-penetration-rollback-20261111/`。上线仅替换击穿模拟 HTML 及其压缩副本，增加独立快照和入口脚本；已有的共享资源不覆盖。没有切换整站版本或重启服务。

最终校验：89,924 个其他已有文件保持原样。桌面 1440 像素及手机 390 像素下，快捷开火、模型点击开火、透视和车辆切换均通过，页面无脚本错误或失败资源请求。
