# P1/P2 用户问题修复报告

分支 `fix-p1p2-20261227`，基于 `origin/main`（64df095c）。只在本地提交，没有推送、合并或部署。

## 结论

| # | 问题 | 结果 | 提交 |
|---|---|---|---|
| 1 | 市场加载失败时同时显示错误和“正在加载” | 主要部分原先已修好；另修了一处重试缺陷 | `1c3ea49d` |
| 2 | 市场搜中文车名为 0 条 | 已修复 | `468e3716` |
| 3 | 快速切换页面偶发 503 | 已查明来源，代码无需改；需要在 Cloudflare 面板处理 | 无 |
| 4 | 市场图标 404 | 已修复 | `c08ef4c6` |
| 5 | 无效链接参数没有提示 | 已修复 | `4cb4b925` |
| 6 | 回放页空昵称弹出浏览器英文提示 | 已修复 | `3c86bfca` |
| 7 | 市场搜索刷新后丢失 | 已修复 | `4cb4b925`（与 5 同一提交） |
| 8 | 手机端科技树截断、看板娘遮挡、按钮太小 | 已修复 | `1c0bad79`（布局）、`2a2d2eb5`（看板娘） |

## 需要人决定或在部署时处理

1. **第 3 项：是否关闭 Cloudflare 的 Speed Brain。** 路径：Speed > Settings > Content Optimization。它是生产配置，我没有动。
2. **样式改动可能不会随页面脚本上线。** 之前的发布记录写明，`deploy/site-release.py` 只替换线上 HTML 的入口脚本，页面仍引用旧样式表。如果仍是这样，第 5、8 项的 CSS（`src/shared/workbench-theme.css` 末尾、`src/tree/styles.css` 末尾、`src/market/market.css` 的 `.market-notice`）要另外带上，否则提示条没有样式，箭头和大按钮也不会出现。
3. **后端要单独发布。** 第 4 项的图标接口在 `site-server.mjs` 里，需要更新并重启 `wt-site`。
4. **聊天脚本要单独发布。** 看板娘在 `services/chat/widget.js`，由 chat.wtwiki.pw 提供。发布后要更新页面里的 `widget.js?v=` 版本参数。

## 各项说明

### 1. 市场页加载失败
- 当前代码在 `overview` 或 `items` 返回 500 时，已经只显示错误和“重新加载”按钮。
- 另外发现一处缺陷：页面 HTML 会预加载这两个接口。两个都失败时，没用掉的失败结果会被第一次重试拿去用，用户得点两次。
- 现在首次加载同时请求两个接口，把预加载一次用完；重试一定重新请求服务器。
- 基线上失败的 `page-recovery.spec.ts`“market retries incomplete samples…”因此也通过了。
- 文件：`src/market/MarketPage.tsx`

### 2. 中文搜索
- 原因：玩家制作的涂装只有英文名，例如 `Leopard 2A6 '100'`。
- 现在按涂装或挂件名称开头的英文车名，在科技树数据里找到对应载具，把它的中英文名加入搜索；匹配规则改用科技树的 `searchMatcher`。
- 游戏里单叫“虎”的几辆虎式也能用“虎式”搜到。
- 用线上 2974 件商品核对：`豹2A6` 和 `豹 2A6` 从 0 变 8，`虎式` 为 15，`Leopard` 从 68 变 69。抽查 14 个词，原有结果没有丢失。
- 限制：`Leopard 2A6FIN` 不在车名数据里，搜 `豹2A6` 找不到它。
- 文件：`src/market/vehicle-names.ts`、`src/shared/vehicle-display-names.tsx`、`src/shared/desktop-review.ts`、`src/market/MarketPage.tsx`

### 3. 偶发 503
- 线上响应带 `Speculation-Rules: "/cdn-cgi/speculation"`，说明 Cloudflare 开着 Speed Brain。Chrome 在按下链接时会先发一次预取。
- 实测：带 `Sec-Purpose: prefetch` 请求 `/tree/` 和 `/replays/`，3 次都由 Cloudflare 返回 `503`，附 `Cf-Speculation-Refused: prefetch refused: not eligible`。不带这个头的 10 次请求都是 200。
- Cloudflare 文档写明，预取不成功时返回 503。随后的真实导航不受影响，所以开发者工具里有 503，页面仍能打开。
- 源站排查：这两个页面由 nginx 和 k3s 提供，不经过 Node 后端。`tools/k3s/wt-pages` 生成的配置在容器返回 5xx 时会回退到本机文件。仓库配置里，页面路由没有限流，也没有连接数限制。
- 没有服务器日志，不能排除另有少见的源站 503。区分方法：看响应里有没有 `Cf-Speculation-Refused`。

### 4. 图标 404
- 原因：912609 的图片在 `staticfiles.warthunder.com`，不在服务器允许的域名里。已加入，并用真实地址生成了缩略图。
- 列表里的商品取不到图片时，返回灰色占位图（200，缓存一小时）。不存在的编号仍是 404。
- 页面记住本次访问中失败的图片，翻页和搜索时不再重复请求。
- 文件：`src/self-host/market-icons.ts`、`src/market/MarketPage.tsx`、`docs/MARKET.md`

### 5. 无效链接参数
- `/market/?item=99999999` 和 `?item=abc`：提示“没有找到链接里的商品，已打开商品列表。”
- `/tree/?vehicle=nonexistent_xyz_999`：提示“没有找到链接里的载具，已打开科技树。”国家或兵种无效时也有提示。
- 载具存在、但链接没写或写错国家时，现在会找到并打开它，例如 `/tree/?vehicle=germ_leopard_2a6`。
- 新文字已翻译成 10 种语言，译文没有请母语者看过。
- 文件：`src/tree/App.tsx`、`src/tree/data.ts`、`src/tree/styles.css`、`src/market/*`、`src/shared/site-messages.*.json`

### 6. 回放空昵称
- 表单加了 `noValidate`。两个按钮都显示页面内的“请输入完整玩家昵称，最多 64 个字符。”，并把光标放回输入框。
- 文件：`src/replays/ReplayPage.tsx`

### 7. 市场搜索写入网址
- 搜索词保存在列表网址的 `?q=`，刷新和分享都能恢复。打开单个商品时网址里不带搜索词，返回列表后恢复。
- 文件：`src/market/item-history.ts`、`src/market/MarketPage.tsx`

### 8. 手机端
- 国旗行和科技树右侧还有内容时，边缘渐隐并显示箭头，滚到头后消失。
- 战斗模式、兵种、缩放、研发计划和市场页的按钮高度都到 40px。兵种按钮宽度仍是 34px，再宽就放不下全部模式。卡片上的“i”图标大小不变，点击范围扩大到 40×40。
- 看板娘在窄于 720px 的屏幕上默认从右侧边缘露头，宽 44px，避开按钮；轻点直接打开聊天。用户拖动过的位置照旧保留。整屏都是表格行时，仍会压住最右侧约 44px。
- 横屏矮屏沿用原来的紧凑布局。
- 文件：`src/shared/workbench-theme.css`、`src/tree/useScrollHint.ts`、`src/tree/App.tsx`、`src/tree/styles.css`、`tools/chat-assistant/mio/*`、`services/chat/widget.js`

## 测试

- **类型检查：** `npx tsc --noEmit` 通过，七个提交逐个检查也都通过。
- **单元测试：** 全部 171 个文件，1117 项通过，0 项失败。
- **构建：** 网站（`vite build`）和后端（`node tools/build-self-host.mjs`）都成功。
- **浏览器测试（Playwright）：** 改动版和基线版各跑一遍完整测试，共 316 项。
  - 改动版 280 项通过、36 项失败；基线版 268 项通过、48 项失败。
  - 改动版的 36 项里，5 项是因为测试写死 4173 端口，换到该端口后通过；1 项（`shot.spec.ts` 切换载具）是偶发，两版各重跑 3 次都通过。
  - 其余 30 项在基线上同样失败，与本次改动无关，我没有处理。它们集中在 `infrared-countermeasures`、`datamine`、`card-category-appearance`、`squadron-progress`、`seo` 等文件。
  - 完整测试之后，我又微调了手机端样式（横屏和 360px 小屏），并在最终构建上重跑了相关的 109 项和 `theme-mobile`、`seo`，没有新增失败。
- **新增测试：** `tests/browser/tree-links.spec.ts`、`replay-nickname.spec.ts`、`phone-layout.spec.ts`，以及 `market.spec.ts` 里的 5 项和 `vehicle-display-names.test.ts` 里的 1 项。
- **没有测的：** 真机（只用 Chromium 模拟手机）、Safari 和 Firefox、线上环境。

## 提交列表

```
2a2d2eb5 [cc] fix: Let the assistant lean in from the edge on phones
1c0bad79 [cc] fix: Show that the phone tree scrolls sideways and enlarge its keys
4cb4b925 [cc] fix: Say when a link names nothing and keep the market search in the address
3c86bfca [cc] fix: Answer an empty replay nickname on the page for both buttons
c08ef4c6 [cc] fix: Answer market items without a picture with a stand-in
468e3716 [cc] fix: Find market skins by the Chinese names of their vehicles
1c3ea49d [cc] fix: Let one click on the market retry load fresh data after an outage
```

另有一个只包含本报告的提交。
