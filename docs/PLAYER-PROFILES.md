# 官网公开玩家资料

`GET /api/player-profile?nickname=<完整昵称>` 返回官网玩家页的公开头像、等级、联队标签/名称/链接和采集时间。昵称必须保留大小写，官方存在仅大小写不同的独立账号。本站的 API 密钥网关同样适用。

来源：`https://warthunder.com/zh/community/userinfo/?nick=...`。2026-11-11 已用浏览器核对 `popPower`（有联队）与 `OnTheRocks`（无联队）页面。仅解析 `user-profile__data-list` 身份区及头像，不读取账号 Token、浏览器 Cookie、封禁信息或私有字段。该页面不提供稳定 UID，不可用作账号归属验证。

成功：HTTP 200，`{ status: "available", profile: { nickname, avatarUrl, level, squadron, sourceUrl, fetchedAt } }`。`squadron` 有 `tag`、`name`、`url`；未显示为 null。联队名称来自官方联队链接的可读路径，不发出额外联队查询。头像仅允许 HTTPS `avatars.warthunder.com/img/`，联队链接仅允许官方域名。

失败：HTTP 503，`{ status: "unavailable", profile: null, error: "..." }`。验证页、登录要求、403、404、超时、结构变化及昵称不符均视为暂不可用，不能推断玩家不存在。无凭据抓取遇到官网验证就停止，不重用浏览器会话或尝试绕过。

服务端按精确昵称缓存成功 1 小时、失败 2 分钟，最多 1000 项；并发上限 4，同一请求合并。每次读取限时 8 秒、1 MB，不跟随重定向。不做后台批量抓取或额外持久化。当前头像通过官方图片 URL 展示，并设置 `referrerPolicy="no-referrer"`。

`/replays/` 单独请求该接口，不阻塞战绩。资料卡展示来源与最近同步时间，旧昵称请求会取消；失败保留官网入口，头像载入失败显示默认图标。

非流式 `/api/replays` 的 `player` 可获得 `avatarUrl`、`level`、`profileUrl`、`profileFetchedAt` 与当前 `squadron`。冷缓存补充最多等待 1.2 秒，失败保持原战绩结果；既有 `id`、`verified`、`exists` 不因该页面改变。历史每场 `clanTag` 不修改。流式结果仍通过独立资料接口展示。

## 发布与限制

需同时发布 `npm run build` 的前端与 `npm run build:self-host` 的 API，并更新生产 `/opt/wt-download-routing/routed-fetch.mjs`。新增的局部保护让此公开资料页返回 403 时保留拒绝响应，不切换出口重试；其他既有下载行为不变。当前本地无凭据 HTTP 请求返回 Cloudflare 403，正常浏览器页面可读取；生产环境自动同步须发布后另行验证，不能把测试夹具或浏览器结果当作服务端同步成功。

检查：`node --import tsx --test tests/official-player-profiles.test.ts`，`npx playwright test tests/browser/official-player-profile.spec.ts`，以及项目完整构建与单元测试。

# 玩家查询（实时，Gaijin 游戏服务器）

`/player/` 上方的玩家资料与生涯统计在查询时从 Gaijin 的游戏服务器现读，不依赖任何收录名单：从未被查过的昵称同样可以查询。代码：`src/self-host/player-stats.ts`（查询）、`gaijin-account.ts`（服务账号）、`data-block.ts`（二进制 DataBlock），页面 `src/player/PlayerProfile.tsx`、`NicknameField.tsx`。没有第二来源：未配置账号时明确回答“尚未配置”，不会改用旧数据。

上面的官网资料卡（`/api/player-profile`）现在只用于 `/replays/`。

## 服务账号

游戏服务器的每次读取都需要一个 Gaijin 账号的 JWT。变量只从服务器环境读取（`/etc/wt-site.env`，仅 root 可读），不写日志、不进仓库、不出现在任何响应里：

| 变量 | 说明 |
| --- | --- |
| `WT_GAIJIN_EMAIL`、`WT_GAIJIN_PASSWORD` | 专用服务账号，建议新建且**不开两步验证**：JWT 有效 30 天，到期前 1 小时自动重新登录。开了两步验证的账号无法自动登录。 |
| `WT_GAIJIN_JWT` | 可选，现成的 JWT。有它时先用它；只配置它时到期后需要手动更换。 |

两组都没有（或仅配置了已过期、无法解析的 `WT_GAIJIN_JWT`）时接口返回 503 `not_configured`；仅配置 `WT_GAIJIN_JWT` 且在运行期间过期后同样变为 `not_configured`。密码含 `#`、`$`、空格或引号时，在 env 文件里用单引号括起。

登录只在第一次查询时发生，同时的查询共用一次登录，JWT 只留在内存里。大量登录会让服务器 IP 被封，所以失败后暂停登录，且每次加倍：`IP_ADDRESS_FORBIDDEN`、403、429 从 15 分钟起（最长 12 小时，遵守 `Retry-After`）；密码错误、冻结、需要两步验证从 1 小时起（最长 24 小时）；网络错误从 1 分钟起（最长 1 小时）。日志只有代码：`gaijin_account_login`、`gaijin_account_login_paused`、`gaijin_account_jwt_refused`、`gaijin_account_jwt_unreadable`、`gaijin_account_jwt_expired`、`player_lookup_paused`、`player_lookup_failed`、`player_lookup_without_nick_server`。

## 上游

主机来自游戏自己的 `config/network.blk`（production），操作与字段见 [WT_KNOWLEDGE_DOCS 05](https://furro404.github.io/WT_KNOWLEDGE_DOCS/05-char-server-api/) 第 2–3.11 节，统计口径与客户端脚本 `userInfoStats.nut` 相同。

1. 昵称 → uid：`nick-server.gaijin.net/public/resolve/nicks`。它不回答时（之后 5 分钟不再问它）改用第 2 项按精确昵称查找。这个主机在公开配置里只列在 `internal` 线路下。
2. 昵称前缀搜索：`contact-proxy-01/02.gaijin.net/json`，`cln_find_users_by_nick_prefix_json`。
3. 资料：`char-lw-nl-005-2…5.warthunder.com/json`，`ano_get_public_userstat`（身份、统计、各国载具）与 `cln_get_users_terse_info`（头像，失败不影响结果）。返回 FAT 或 BBF3。

昵称区分大小写，`Defyn` 与 `defyn` 是两名玩家。等级由 `exp` 按 `config/rank.blk` 计算；头衔文案在 `src/player/titles/`（`node tools/build-player-titles.mjs`，游戏新增头衔后重跑，缺文案的头衔不显示）。对局、胜利、重生、击毁和时长取自 `summary.pvp_played`；死亡取自排行榜的历史总计，没有时为各载具之和。返回中的处罚状态和最后登录时间不读取、不返回。

## 接口

`GET /api/player-stats?nickname=<完整昵称>`

| 情况 | HTTP | `status` |
| --- | --- | --- |
| 有数据（`stale: true`：上游故障，返回 24 小时内读到的数据） | 200 | `available` |
| 没有这个昵称；`similar` 是仅大小写不同的昵称 | 404 | `not_found` |
| 账号存在，但没有战争雷霆的游戏数据 | 404 | `no_profile` |
| 查询过多，带 `Retry-After` | 429 | `busy` |
| 上游或登录故障 | 503 | `unavailable` |
| 服务器没有服务账号 | 503 | `not_configured` |
| 昵称或请求方法无效 | 400 / 405 | `invalid` |

`GET /api/player-search?prefix=<至少 2 个字符>` 返回 `{ status: "available", names: [...] }`，最多 10 个，短的在前；失败时的状态同上。页面联想默认至少 3 个字符、400 毫秒防抖，在内存里复用未饱和的更短前缀结果，并在 429 时遵守 `Retry-After`；服务端同样复用已完整缓存（未被截断）的更短前缀，避免重复计费与上游请求。

缓存只在内存里：资料 30 分钟，不存在 5 分钟，搜索 10 分钟。每名访客每分钟最多 10 个新昵称、30 次新搜索；全站每分钟最多 20 个新昵称、40 次新搜索。查询与前缀搜索共享并发上限 4（缓存命中与进行中的同键合并请求不占名额；超出返回 429 `busy` 与 `Retry-After: 2`）。单次请求限时 8 秒。连续两次无响应后全站暂停 30 秒，403 或 429 后暂停至少 5 分钟；不绕过任何拒绝。

## 发布

1. 在 `/etc/wt-site.env` 加入服务账号变量。
2. 更新 `/opt/wt-download-routing/` 的 `policy.mjs`（允许访问上述主机）和 `routed-fetch.mjs`（玩家主机仅直连不走代理、登录不受 3.5 秒限制、403 不换出口）。缺少这一步时全部查询都是 `unavailable`。
3. 发布前端与新的 `site-server.mjs`，重启 `wt-site`。线上页面若沿用旧样式表，需要一并带上 `player.css` 里 `.career-*`、`.player-name`、`.player-suggestions` 的规则。

检查：`npx tsx --test tests/player-stats.test.ts tests/gaijin-account.test.ts tests/data-block.test.ts tests/map-download-routing.test.mjs`、`node --test tools/download-routing/routing.test.mjs`、`npx playwright test tests/browser/player-lookup.spec.ts`。
