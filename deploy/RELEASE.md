# WTWIKI 增量发布

在干净的 main 上执行 npm test 和 npx tsc --noEmit，确认数据版本和 deploy/catalog/revision.json 与现网匹配。普通 Data/shot 目录只包含本地可预览的子集。deploy/catalog/shot 存放生产索引，模型由独立存储提供。

1. 执行 `node tools/build-site-release.mjs`，产物保存在 artifacts/releases/<提交号>。
2. 用 `python deploy/publish.py SSH别名 现网发布目录名` 做只读预检。上传使用本机 SSH 配置，不保存凭证。
3. 同一命令加 `--apply` 发布。执行后检查 wt-site、wt-pages verify、主域与旧域公开接口，并用浏览器回归。生产版本记录保存在 /var/backups/wtwiki/<发布目录名>/release.json。

适用范围为现有 HTML 内的页面入口、涂装脚本、图标、改装同步工具和公开玩家资料适配器。保留线上多语言外壳、样式、其他后端定制、数据库和外部存储。新页面、样式改版、其他服务升级需单独审核。版本不匹配时先核对新索引与存储，避免用旧数据替换线上数据。

发布失败会自动切回原目录并还原服务文件。若事后需回滚，核对 previous 中的原目录、当前目录及最近一次发布记录，持有 /run/wt-release.lock 后恢复服务备份和 current 软链，重启 wt-site，释放锁后运行 wt-pages sync 和 wt-pages verify。