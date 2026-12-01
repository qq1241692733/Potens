# 远程浏览器配对（服务在服务器、浏览器在你自己电脑）

适用场景：Potens 部署在服务器（容器里），你在自己电脑的 Chrome / Edge 上装
Potens Bridge 扩展，通过配对让服务器上的 Agent 操作你的浏览器。

## 为什么之前配不上

配对链接的域名决定了扩展走哪条路：

| 链接形态 | 扩展行为 |
|---|---|
| `ws://127.0.0.1:52800/#bsk-local.v1...` | 切到「本机」，连**你自己电脑**的 52800 端口 |
| `wss://你的域名/bsk/extension#...` | 走「远程」，连服务器 |

之前面板里的 daemon 还在 **local 模式**（远程设置没生效），生成的链接是第一种。
粘到扩展里，扩展照着链接切回「本机」，去连自己电脑的 52800 —— 那边没有 daemon，
于是报「配对未完成」。

服务端已加闸门：远程模式下如果 daemon 还在 local 模式，复制配对链接会直接报错
（`daemon is still in local mode`），不再给出会误导人的链接。

## 三步配好

### 1. 反代把 `/bsk/extension` 转到 daemon

daemon 在容器里监听 `0.0.0.0:52800`（远程模式），compose 已把它映射到宿主机
`127.0.0.1:52801`（`DEEPTUTOR_BSK_PORT` 可改）。

nginx（宿主机）加一段：

```nginx
location /bsk/extension {
    proxy_pass https://127.0.0.1:52801;   # daemon 侧是 TLS（非回环监听强制）
    proxy_ssl_verify off;                 # daemon 用自签证书，外层 TLS 由这里终止
    proxy_http_version 1.1;
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection "upgrade";
    proxy_set_header Host $host;
    proxy_read_timeout 3600s;
    proxy_send_timeout 3600s;
}
```

> `Upgrade` / `Connection` 两个头不能少，否则握手退化成普通 HTTP，浏览器报
> "WebSocket closed before handshake"。

**路径必须原样转发**：daemon 的端点就在 `--public-url` 给的那个路径上（实测
`/bsk/extension` 返回 401 = 端点存在但缺令牌，`/` 返回 404）。所以 `proxy_pass`
结尾**不要**加斜杠，否则前缀被剥掉、连到 404 上。

验证反代通不通（401 就是通了，不是错误）：

```bash
curl -k -o /dev/null -w "%{http_code}\n" https://127.0.0.1:52801/bsk/extension
```

### 2. 准备 daemon 用的证书（容器内）

非回环监听 bsk 强制 TLS，证书要能在**容器里**读到。把证书目录挂进容器，例如
`docker-compose.yml` 的 volumes 里加：

```yaml
      - ./ops/bsk-certs:/etc/bsk-certs:ro
```

自签一份即可（外层已有正式证书）：

```bash
mkdir -p ops/bsk-certs
openssl req -x509 -newkey rsa:2048 -nodes -days 3650 \
  -keyout ops/bsk-certs/key.pem -out ops/bsk-certs/cert.pem \
  -subj "/CN=bsk.local"
```

### 3. 面板里填三项并应用

Web 自动化 → 浏览器连接 → 连接模式选「远程」：

- **公开 WebSocket 地址**：`wss://你的域名/bsk/extension`（点「用当前地址」自动填）
- **监听地址**：`0.0.0.0`（容器里必须，且必须配 TLS）
- **TLS 证书 / 私钥**：`/etc/bsk-certs/cert.pem`、`/etc/bsk-certs/key.pem`

点「应用并重启 daemon」→ 状态应变成 server 模式 → 再点「复制配对链接」，
链接应是 `wss://你的域名/bsk/extension#...`，粘到扩展的「远程」页签保存。

## 自查清单

| 现象 | 原因 |
|---|---|
| 链接还是 `ws://127.0.0.1...` | daemon 没重启成 server 模式，或公开地址没保存 |
| 应用时报 `requires the public WebSocket URL` | 公开地址为空（旧版占位符 `example.com` 看着像已填，其实是空的） |
| 应用时报 `non-loopback listener requires TLS` | 监听填了 `0.0.0.0` 但没给证书路径 |
| 扩展「配对未完成」 | 反代没转发 `/bsk/extension`，或没带 Upgrade 头 |
| 扩展提示协议不匹配 | CLI 与扩展版本要配套（镜像锁 0.5.0 / 协议 1.9），不要单独升级 CLI |
