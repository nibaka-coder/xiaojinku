# 小金库 v2.38 旧目录归档操作单

**状态：待用户在 VPS 上核对和执行。** 只处理已废弃的站内 `sync/data`，包含旧账本、历史和令牌。活动目录 `/opt/xiaojinku/data` 必须保持原样。适用基线：小金库 V3 RC2（正式标签 `v3.0.0`）。后续版本、站点路径、接口或权限变动须重新评审。

## A. 只读预检

先确认常用设备已升级、同步正常，没有未上传记录；本机导出一份完整备份，暂时停止记账和同步操作。在 VPS 的 root 终端运行。只报告状态，不回传账本、凭据或文件内容。比对对象为**旧站内目录与 v2.38 的迁移前备份**。当前 V3 账本有新记录，不能拿来替换旧快照。

```bash
bash <<'EOF'
set -euo pipefail
W=/www/wwwroot/xiaojinku.19950920.xyz
O=$W/sync/data
D=/opt/xiaojinku/data
B=/opt/sso_backup/xiaojinku_v238_to_v3rc1
A=/opt/sso_backup/xiaojinku_v238_retired
E=/www/server/panel/vhost/nginx/extension/xiaojinku.19950920.xyz/v3-sync.conf
trap 'echo "STOP: line $LINENO"' ERR
test "$(id -u)" = 0
test ! -e "$A"
test ! -L "$A"
for p in "$O" "$D" "$B/www/sync/data" /opt/sso_backup; do
    test "$(realpath -e "$p")" = "$p"
done
test "$(stat -c '%a:%U:%G' "$B")" = 700:root:root
test "$(stat -c '%a:%U:%G' "$D")" = 700:www:www
test "$(stat -c %d "$O")" = "$(stat -c %d /opt/sso_backup)"
echo "6dab47c97eeb2008abce2189b7ada6553a95df69223135b181f3193b290983d4  $W/sync/api.php" | sha256sum -c -
echo "d0d4a82416f2ea3397025f9409c9a65c160188a4de9f21a21e6c78eca4b2b39d  $W/index.html" | sha256sum -c -
cmp -s "$E" "$B/config/v3-sync.conf.prepared"
grep -Eq '^[[:space:]]*fastcgi_param XJK_DATA_DIR /opt/xiaojinku/data;' "$E"
for p in "$D" "$O"; do
    test -s "$p/xiaojinku.json"
    test -s "$p/token.txt"
    test -f "$p/.lock"
    test ! -L "$p/.lock"
done
test -z "$(find "$O" ! -type f ! -type d -print -quit)"
exec 9<"$O/.lock"
flock -x -w 10 9
diff -qr --no-dereference "$O" "$B/www/sync/data" >/dev/null
echo "ARCHIVE PRECHECK PASS"
EOF
```

未输出 `ARCHIVE PRECHECK PASS` 或有差异时立即停止。不能通过覆盖或清空文件来消除差异。预检只核对磁盘配置；结合近期实际云同步和登录状态确认正在使用站外目录。

## B. 经确认后归档

先复核 A 通过，阅读 C 的回退限制。确认仅移动旧目录后，由用户手动执行。命令在受限目录内额外保存旧目录副本，复核后执行同一文件系统内的重命名。任何异常都停止，不自动清理，保留现场。不要重复执行。

```bash
bash <<'EOF'
set -euo pipefail
umask 077
W=/www/wwwroot/xiaojinku.19950920.xyz
O=$W/sync/data
D=/opt/xiaojinku/data
B=/opt/sso_backup/xiaojinku_v238_to_v3rc1
A=/opt/sso_backup/xiaojinku_v238_retired
E=/www/server/panel/vhost/nginx/extension/xiaojinku.19950920.xyz/v3-sync.conf
trap 'echo "STOP: line $LINENO; do not retry"' ERR
test "$(id -u)" = 0
for p in "$O" "$D" "$B/www/sync/data" /opt/sso_backup; do
    test "$(realpath -e "$p")" = "$p"
done
test "$(stat -c '%a:%U:%G' "$B")" = 700:root:root
test "$(stat -c '%a:%U:%G' "$D")" = 700:www:www
test "$(stat -c %d "$O")" = "$(stat -c %d /opt/sso_backup)"
test -s "$D/xiaojinku.json"
test -s "$D/token.txt"
test -s "$O/xiaojinku.json"
test -s "$O/token.txt"
echo "6dab47c97eeb2008abce2189b7ada6553a95df69223135b181f3193b290983d4  $W/sync/api.php" | sha256sum -c -
echo "d0d4a82416f2ea3397025f9409c9a65c160188a4de9f21a21e6c78eca4b2b39d  $W/index.html" | sha256sum -c -
cmp -s "$E" "$B/config/v3-sync.conf.prepared"
grep -Eq '^[[:space:]]*fastcgi_param XJK_DATA_DIR /opt/xiaojinku/data;' "$E"
test -z "$(find "$O" ! -type f ! -type d -print -quit)"
test -f "$O/.lock"
test -f "$D/.lock"
test ! -L "$D/.lock"
exec 9<"$O/.lock"
flock -x -w 10 9
exec 8<"$D/.lock"
flock -x -w 10 8
diff -qr --no-dereference "$O" "$B/www/sync/data" >/dev/null
mkdir -m 700 "$A"
test "$(stat -c '%a:%U:%G' "$A")" = 700:root:root
cp -a "$O" "$A/before"
diff -qr --no-dereference "$O" "$A/before" >/dev/null
python3 -c 'import os,sys; os.rename(sys.argv[1],sys.argv[2])' "$O" "$A/data"
diff -qr --no-dereference "$A/data" "$A/before" >/dev/null
test ! -e "$O"
test -s "$D/xiaojinku.json"
echo "ARCHIVE PASS"
EOF
```

验证：保留现有 `/sync/data/` 拒绝规则，打开新版确认同步正常、无冲突、旧目录没有重新生成。出现异常立即暂停记账，核查接口使用的路径与当前数据；不要恢复旧协议。归档及旧快照是同机明文副本，后续另评估加密异地备份和保留期。

## C. 仅撤销目录移动

仅在确认必须恢复原路径、该路径仍为空缺、原站内访问拒绝规则正在生效并获用户确认时执行。此操作会把旧明文副本重新放回站点内，不能用于回滚账本。如旧目录已重建，先保全两个版本并调查，禁止覆盖。

```bash
bash <<'EOF'
set -euo pipefail
A=/opt/sso_backup/xiaojinku_v238_retired
S=/www/wwwroot/xiaojinku.19950920.xyz/sync
test "$(id -u)" = 0
test "$(realpath -e "$A/data")" = "$A/data"
test "$(realpath -e "$S")" = "$S"
test "$(stat -c '%a:%U:%G' "$A")" = 700:root:root
test ! -e "$S/data"
test ! -L "$S/data"
diff -qr --no-dereference "$A/data" "$A/before" >/dev/null
python3 -c 'import os,sys; os.rename(sys.argv[1],sys.argv[2])' "$A/data" "$S/data"
diff -qr --no-dereference "$S/data" "$A/before" >/dev/null
echo "DIRECTORY ROLLBACK PASS"
EOF
```
