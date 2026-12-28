# 第二轮：用户走查、修复与性能报告（Claude Code）

分支 `fix-cc-20261228`，基于 `9e85b47f`。只在本地提交，没有推送、合并或部署。

## 修复

| 问题 | 用户看到的现象 | 提交 |
|---|---|---|
| 自选互相覆盖 | 两个标签页都开着市场，后一个标签页加自选时，会清掉另一个刚加的 | `0e843ff7` |
| 图表不跟随主题 | 切到深色后，市场图表仍是浅色主题的颜色，网格线刺眼，刷新才恢复 | `fa1ee4d8` |
| 指数图被重置 | 拖动或缩放过的市场指数图，每分钟回到原位 | `fa1ee4d8` |
| 后台标签页耗流量 | 看不见的市场页每分钟仍下载约 117 KB | `fa1ee4d8` |
| 刷新丢失列表状态 | 跌幅榜第 2 页刷新后，变成“全部”第 1 页，排序也丢 | `ab1e09d0` |
| 市场状态行漏译 | 10 种外语都显示“本轮采样”“下次 18:34”，德、法等语言还拼出病句 | `417e9bc1` |
| 弹窗关闭后焦点丢失 | 键盘用户关掉载具详情后，要从页首重新走过上百张卡片；挂载确认和删除账户弹窗同样 | `7359031e` |
| 手机上颜色按钮太小 | 涂装工坊竖屏时 14 个颜色挤在一行，每个 20×25 px；现在两行，360 px 宽的屏幕上也有 40×32 px | `340c4e1e` |

## 性能

| 场景 | 之前 | 之后 | 提交 |
|---|---|---|---|
| 回放页，已显示 250 局，输入一个字母阻塞页面 | 40 ms | 0.7 ms | `36afabf4` |
| 回放页，150 局逐条补全，主线程总耗时 | 5.3 s | 1.8 s | `36afabf4` |
| 市场搜索，输入一个字母阻塞页面（中文 / 英文） | 9.7 / 9.4 ms | 0.6 / 0.9 ms | `168a4aad` |
| 涂装，在 M41D 斜面上拖动 150 cm 文字，20 步 | 10.1 s | 7.0–7.9 s | `5d77e0b4` |

- 市场搜索的主线程总耗时只少了 3%–10%：主要收益是字母先显示、列表随后更新。
- 贴花的落点与旧算法逐项相同：220 组随机数据，加上真实页面上 24 步拖动的状态和最终画面。
- 科技树没有改：点选、打开详情、缩放、搜索的脚本耗时都是 4–7 ms。
- 大笔刷没有改：2S38 上 80 cm 笔刷每帧中位 4 ms；M41D 在 4 倍降速下，第一笔仍有约 1.2 s 的单帧停顿。
- 数字来自本机 Chromium。涂装用软件渲染并降速 4 倍，测量时机器还有其他负载，只适合前后对比。

## 与 Codex 分支合并

Codex 在 `fix-p1p2-20261227` 上也做了市场表头键盘排序（`e2af91c9`）和搜索字段缓存（`bbe35a65`）。我去掉了自己的重复实现。

对它的 `08d1fa68` 试合并，有两个文件冲突：

- **`src/market/MarketPage.tsx`**
  - 搜索处合成：`const matches = query.trim() ? preparedMatcher(query) : null;` 和 `return (quotes ?? []).filter(`
  - 表头用 Codex 的版本，并在 `setTab('all')` 后面加一行 `setPage(0);`
  - `Quote` 类型里把 `searchNames?: string` 换成 `searchFields: ReturnType<typeof prepareSearchName>[]`
- **`tests/browser/market.spec.ts`**：两边的测试都保留，中间补一个 `});`。

按这个解法合成的版本，类型检查和打包通过，相关的 78 项浏览器测试全部通过。

## 需要人决定或留意

1. **Codex 的表头按钮依赖新 CSS。** 发布记录写明线上外壳仍引用旧样式表。如果仍是这样，`market.css` 和 `workbench-theme.css` 的改动要一起带上，否则表头会显示成浏览器默认按钮，排序箭头也会消失。我的改动不需要新的市场样式；工坊的颜色按钮在 `/paint/` 自己的样式里。
2. **还有两处漏译没改。** `/models/` 的“涂装工坊”链接（`src/shot/main.tsx`，Codex 的范围）；`/gamedata/` 的个别火炮名，例如 `125 mm 2A46M 5 炮`，是名称数据里缺少对应条目。
3. **新增译文没有请母语者看过。**

## 测试

- **类型检查、构建：** `npx tsc --noEmit`、`vite build`、`build-self-host.mjs` 和 `build-replay-worker.mjs` 都通过。
- **单元测试：** 1122 项全部通过（基线 1119 项）。
- **浏览器测试（Playwright）：** 335 项，299 项通过、36 项失败。
  - 35 项在基线上同样失败，集中在 `infrared-countermeasures`、`theme-mobile`、`card-category-appearance`、`datamine`、`squadron-progress`、`seo` 等文件。其中一部分是测试写死了 4173 端口；换端口后 `theme-mobile` 的 10 项全过，`seo` 还有 2 项在两版上都失败。
  - 另外 1 项（`theme-mobile.spec.ts:93`）在两版上都是偶发失败，各跑 3 次各失败 1 次。
- **涂装工坊（`paint-*.browser.mjs`，31 个文件）：** 30 个通过，1 个失败。
  - `paint-pictures` 失败，基线上的失败数值完全相同。它期望另一侧图片不镜像，而现在地面载具默认打开“另一侧镜像”，断言已过时。
  - `paint-finish` 在三个测试并行时失败过一次：寻找位置有 2.5–3 秒的时限，机器满载时来不及。单独跑两版都通过。
  - `paint-refits` 整个跑超过 15 分钟，改用它自带的分片：16 片共 139 个改装件全部通过。
- **新增测试：** `dialog-focus.spec.ts`、`paint-phone.spec.ts`、`replay-large.spec.ts`，`market.spec.ts` 里 7 项，单元测试 3 项。除贴花搜索的等价性测试外，新增的浏览器测试都确认过在基线上失败。
- **没有测的：** 真机、Safari、Firefox 和线上环境。

## 提交列表

```
417e9bc1 [cc] fix: Translate the state line of the market
7359031e [cc] fix: Give the focus back when a dialog closes
36afabf4 [cc] fix: Draw only the replay cards that change
340c4e1e [cc] fix: Make the workshop's colours large enough to tap on a phone
168a4aad [cc] fix: Let the market search keep up with typing
eb1ab08f [cc] test: Compare the market charts with the grid colour of the theme
5d77e0b4 [cc] fix: Search only useful sizes for a dragged workshop picture
ab1e09d0 [cc] fix: Keep the market ranking, order and page over a reload
0e843ff7 [cc] fix: Share the market watchlist between tabs
fa1ee4d8 [cc] fix: Draw market charts anew for the theme and new rounds only
```

另有一个只包含本报告的提交。
