# 市场行情（/market/）

公开页面，显示 Gaijin 市场（trade.gaijin.net）上战争雷霆商品的价格走势。实现在 `src/self-host/market.ts`（后端）和 `src/market/`（页面）。

## 抓取

- 后端每 15 分钟调用 `https://market-proxy.gaijin.net/web`，用 `cln_market_info` 找到战争雷霆（按名称识别，找不到时用 appid 1067），再用 `cln_market_search` 分页读取在售商品（每页间隔 300 毫秒）。只调用只读的查询接口。
- 每件商品记录最低卖价、最高求购价和两边的挂单数（价格以 GJN×1e8 的整数保存）。
- 市场指数：每轮对上一轮也有卖价的商品取价格比（限制在 0.5–2），等权几何平均后连乘，起点 1000。
- 没有可用授权时暂停写入，保留上次行情。下一轮仍检查服务账号是否可用。

## 服务器自动续期

在 wt-site 设置 `MARKET_SERVICE_ACCOUNT=1` 后，行情与玩家资料共用同一个专用服务账号及登录重试间隔。账号配置见 [玩家资料](PLAYER-PROFILES.md)。服务账号只在内存中保留当前授权。正常情况下无需安装浏览器扩展或定期粘贴 Token。仅配置静态 JWT 无法在到期后重新登录。

长期授权在到期前 48 小时内尝试更新。短期授权最多提前有效期的四分之一更新。市场明确拒绝已验证的过期授权后，下一轮重新向服务账号请求。遇到额外登录验证时仍需账号持有人处理。

管理员和助手保存的 Token 独立作为备用。服务账号暂不可用或市场拒绝授权时，若备用 Token 仍有效，就从第一页重新查询，整轮成功后才写入。服务账号恢复后自动优先使用它。管理员页面显示当前授权来源，删除备用 Token 不会停用服务账号。关闭开关并重启服务可恢复仅使用原有 Token 的模式。

## 备用 Token

- 管理员在 `/account/` 的“市场行情 Token”面板粘贴：在已登录的 trade.gaijin.net 页面控制台执行 `JSON.parse(localStorage.getItem("MarketApp,auth,tokenPair")).token`，复制输出。
- Token 保存在服务器文件 `MARKET_TOKEN_FILE`（默认 `/var/lib/wt-site/market-token.json`，权限 0600），接口和页面都不回显。
- 面板接口 `GET/POST /api/market/admin` 只允许 `admin` 账户，POST 需同源；可保存 Token、立即抓取或删除 Token。
- 自动同步（2026-11-07 起）：账户页的“战雷授权同步助手”扩展（1.1.0 起，与回放授权共用同一个连接令牌）在 trade.gaijin.net 页面读取上面这个 Token，交给 `GET/POST /api/market/sync`（Bearer 连接令牌，校验见 replay-session.ts `syncGate`；不受程序 API 密钥限制）。服务器先用新 Token 查一次 `cln_market_info`，通过才保存（`source: helper`），被拒绝时不覆盖旧 Token，且一分钟内不再尝试。GET 返回到期时间和抓取状态（不含 Token），助手据此在到期前约 36 小时于后台打开一次市场页面换取新 Token（6 小时内最多一次，停抓后每半小时），拿不到新 Token 且旧的已过期时提醒管理员重新登录市场。账号登录本身（验证码、双重验证）不自动化。

## 商品类型

每轮抓取时从商品的 `tags`（`type:skin`、`country:usa`、`vehicleType:tank`）取出类型、国家和适用载具，保存在 `MARKET_TOKEN_FILE` 同目录的 `market-kinds.json`（重启后下一轮之前也能筛选），不进数据库。页面按类型（载具合为一类）、涂装和挂件再按陆战 / 空战 / 直升机 / 海战、以及国家筛选，选择保存在浏览器里。

## 数据库

表结构见 `services/accounts/market-schema.sql`（运行账户没有建表权限，由管理员执行）：

- `market_items`：商品（appid + hash_name 唯一），名称、颜色、图标、首次 / 最近出现时间。
- `market_ticks`：报价变化记录，只在最低卖价、最高求购价或挂单数变化时写一行（商品下架时写一行无价记录）。
- `market_runs`：每轮的商品数、指数和涨跌家数。

## 页面接口

页面自己使用，不对外提供：

- `GET /api/market/overview`：游戏、抓取状态、指数历史。
- `GET /api/market/items`：所有商品的最新价格、24 小时 / 7 天涨跌和走势小图（每轮缓存），以及商品类型 `type`（tank、aircraft、helicopter、ship、skin、decal、attachable、chest、key、profile_icon）、国家 `country` 和涂装 / 挂件适用的载具 `vehicleType`。
- `GET /api/market/item?id=&bucket=`：一件商品的价格走势（按 15 分钟、1 小时、4 小时或 1 天取点，页面按所选范围决定）。
- `GET /api/market/icon?id=`：商品缩略图（96×72 WebP）。服务器只从 Gaijin 的四个图片域名（见 `src/self-host/market-icons.ts` 的 `HOSTS`）取原图，缩小后存在 `MARKET_ICON_DIR`（默认 `/var/lib/wt-site/market-icons`）。列表里的商品取不到图片时返回占位图（200，缓存一小时），一小时内不再重试；不存在的编号返回 404。
