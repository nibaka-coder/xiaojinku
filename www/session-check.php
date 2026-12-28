<?php
// 仅部署在整站 Authelia 保护内。匿名请求由网关拦截；不接触账本、Cookie 或同步接口。
header('Cache-Control: private, no-store, max-age=0');
header('Content-Type: application/json');
if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
    http_response_code(405);
    exit;
}
$nonce = $_SERVER['HTTP_X_APP_CHECK'] ?? '';
if (!preg_match('/^[a-f0-9]{32}$/D', $nonce)) {
    http_response_code(400);
    exit;
}
echo json_encode(['check' => $nonce]);
