# 小金库 · V3 工作约定

- 中文沟通。先核对 `git status -sb`，V3 源码在 `feature/v3-ui`，部署在 `deploy-v3`；`main` 为 v2.38 历史基线。按需读 `docs/HANDOFF.md`。
- 在 `app/` 开发，本机构建使用 `node node_modules/vite/bin/vite.js build --outDir ../../preview`，禁止覆盖 `app/dist/` 旧版基线或整目录上传预览。当前依赖可能是旧仓库的目录链接，不删除或重装该链接。测试按 `app/deploy/V3-兼容性与发布检查.md`。
- 仅用虚构账本和隔离浏览器。禁止读取真实数据、凭据、私人备份或清理 IndexedDB。对账由用户在本机执行。差异即停。保留历史 ID、顺序、投资划转及旧投资字段；不自动联动 Portfolio。
- 信用账户删除只改变有效负债，不改现金、旧流水或期初余额。禁止退回 RC1。核验首页、负债、统计、历史净资产、导入导出、同步与认证。
- 生产变更先备份，给完整命令、校验与回滚方案，用户确认后手动执行。未经授权不改网关、Authelia、域名、端口、证书或其他站点。Nginx 先 `nginx -t` 成功再 reload。阶段结束更新交接记录。
