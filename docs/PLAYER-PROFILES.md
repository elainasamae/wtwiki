# 官网公开玩家资料

`GET /api/player-profile?nickname=<完整昵称>` 返回官网玩家页的公开头像、等级、联队标签/名称/链接和采集时间。昵称必须保留大小写，官方存在仅大小写不同的独立账号。本站的 API 密钥网关同样适用。

来源：`https://warthunder.com/zh/community/userinfo/?nick=...`。2026-11-11 已用浏览器核对 `popPower`（有联队）与 `OnTheRocks`（无联队）页面。仅解析 `user-profile__data-list` 身份区及头像，不读取账号 Token、浏览器 Cookie、封禁信息或私有字段。该页面不提供稳定 UID，不可用作账号归属验证。

成功：HTTP 200，`{ status: "available", profile: { nickname, avatarUrl, level, squadron, sourceUrl, fetchedAt } }`。`squadron` 有 `tag`、`name`、`url`；未显示为 null。联队名称来自官方联队链接的可读路径，不发出额外联队查询。头像仅允许 HTTPS `avatars.warthunder.com/img/`，联队链接仅允许官方域名。

失败：HTTP 503，`{ status: "unavailable", profile: null, error: "..." }`。验证页、登录要求、403、404、超时、结构变化及昵称不符均视为暂不可用，不能推断玩家不存在。无凭据抓取遇到官网验证就停止，不重用浏览器会话或尝试绕过。

服务端按精确昵称缓存成功 1 小时、失败 2 分钟，最多 1000 项；并发上限 4，同一请求合并。每次读取限时 8 秒、1 MB，不跟随重定向。不做后台批量抓取或额外持久化。当前头像通过官方图片 URL 展示，并设置 `referrerPolicy="no-referrer"`。

`/replays/` 与 `/player/` 单独请求该接口，不阻塞战绩。资料卡展示来源与最近同步时间，旧昵称请求会取消；失败保留官网入口，头像载入失败显示默认图标。

非流式 `/api/replays` 的 `player` 可获得 `avatarUrl`、`level`、`profileUrl`、`profileFetchedAt` 与当前 `squadron`。冷缓存补充最多等待 1.2 秒，失败保持原战绩结果；既有 `id`、`verified`、`exists` 不因该页面改变。历史每场 `clanTag` 不修改。流式结果仍通过独立资料接口展示。

## 发布与限制

需同时发布 `npm run build` 的前端与 `npm run build:self-host` 的 API，并更新生产 `/opt/wt-download-routing/routed-fetch.mjs`。新增的局部保护让此公开资料页返回 403 时保留拒绝响应，不切换出口重试；其他既有下载行为不变。当前本地无凭据 HTTP 请求返回 Cloudflare 403，正常浏览器页面可读取；生产环境自动同步须发布后另行验证，不能把测试夹具或浏览器结果当作服务端同步成功。

检查：`node --import tsx --test tests/official-player-profiles.test.ts`，`npx playwright test tests/browser/official-player-profile.spec.ts`，以及项目完整构建与单元测试。

# 生涯统计（ThunderSkill）

`GET /api/player-stats?nickname=<完整昵称>` 返回一名玩家在街机、历史、全真三种模式的生涯数据，来源是 ThunderSkill 的公开导出 `https://thunderskill.com/en/stat/<昵称>/export/json`。`/player/` 查询昵称时单独请求，不阻塞战绩。代码：`src/self-host/player-stats.ts`、`src/player/CareerStats.tsx`。

| 情况 | HTTP | `status` |
| --- | --- | --- |
| 有数据（`stale: true` 表示上游故障，返回以前读到的数据） | 200 | `available` |
| ThunderSkill 没有收录，不代表玩家不存在 | 404 | `not_found` |
| 查询过多，带 `Retry-After` | 429 | `busy` |
| 超时、5xx、403、浏览器验证页、格式变化 | 503 | `unavailable` |
| 昵称或请求方法无效 | 400 / 405 | `invalid` |

`stats` 含 `nickname`、`rank`（ThunderSkill 的英文评级）、`updatedAt`（数据日期）、`previousAt`、`modes.arcade|realistic|simulator`（没有对局为 null）、`sourceUrl`、`fetchedAt`。

上游字段的含义，2026-12-27 用真实返回核对：

- `kpd` 是 ThunderSkill 的“效率”评分，不是 KD；KD 是 `kd`。`kb` 为场均击杀，`kps` 为每次出击击杀。
- `death: -1` 表示未知，此时 `kd: 0` 没有意义，两者都返回 null。
- 导出会从字段名里删掉模式前缀：`kps_applicable` 在全真模式里叫 `kpapplicable`。
- `last_stat` 是莫斯科时间。没有任何对局的记录，其时间是首次有人查询的时刻，因此 `updatedAt` 为 null。
- 昵称区分大小写，`Defyn` 与 `defyn` 是两名玩家。
- 未收录返回 404 和纯文本 `not found`；其他 404 页面说明接口变了，按 `unavailable` 处理。

服务端按昵称缓存：有数据 6 小时，未收录 1 小时，最多 2000 项，只在内存里。同一昵称的请求合并；每名访客每分钟最多 10 个新昵称，全站每分钟最多 30 次、同时 4 次上游请求，单次限时 8 秒、100 KB。超时或 5xx 后全站暂停 1 分钟，403 或 429 后暂停至少 10 分钟；暂停期间用 7 天内的旧数据并注明。遇到浏览器验证就停止，不绕过。

发布：需要新的 `site-server.mjs`，以及 `/opt/wt-download-routing/` 的 `policy.mjs`（允许访问 `thunderskill.com`）和 `routed-fetch.mjs`（403 不换出口重试）。生产服务器的出口能否读取 ThunderSkill 须发布后另行验证。

检查：`npx tsx --test tests/player-stats.test.ts tests/map-download-routing.test.mjs`、`node --test tools/download-routing/routing.test.mjs`、`npx playwright test tests/browser/career-stats.spec.ts`。
