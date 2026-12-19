# LabNotes Web / PWA 服务端网关部署说明

`web-server/server.mjs` 是一个**零外部依赖（Node 20+ 原生运行）**的轻量网关，负责：
- 托管 Expo Web 静态构建产物（`dist/`），自动开启 Gzip 压缩与 PWA 缓存策略；
- 提供 `/api/ai/config` 与 `/api/ai/v1/chat/completions` 同源代理，把你的中转站真实 `API Key` 严格藏在服务端；
- 根据请求是否包含图片自动路由到 `UPSTREAM_TEXT_MODEL` / `UPSTREAM_VISION_MODEL`，内置单 IP 防刷限流与可选访问口令。

---

## 1. 本地构建静态产物

在项目根目录运行：

```bash
npm run web:build
```

成功后会在项目根目录生成 `dist/`（包含 `index.html`、`manifest.webmanifest`、`sw.js`、`icons/` 及 `_expo/static/`）。

---

## 2. 配置环境变量

```bash
cp web-server/.env.example web-server/.env
```

编辑 `web-server/.env`，至少填写：
- `UPSTREAM_BASE_URL`：你的中转站 OpenAI 兼容地址（同机 Docker 内网推荐 `http://new-api:3000/v1`，或公网 `https://your-relay.example.com/v1`）
- `UPSTREAM_API_KEY`：你的中转站真实密钥
- `UPSTREAM_TEXT_MODEL`：默认文本主模型
- `UPSTREAM_VISION_MODEL`：视觉识图模型（主模型支持多模态时可留空）

---

## 3. 启动方式

### 方式一：Node 直接运行（最轻量，无需装任何依赖）

```bash
npm run web:server
# 或使用 systemd / pm2 守护：node web-server/server.mjs
```

### 方式二：Docker Compose（推荐用于服务器长期运行）

将 `dist/` 与 `web-server/` 同步到服务器后：

```bash
cd web-server
docker compose up -d --build
```

验证网关健康状态：

```bash
curl http://127.0.0.1:8787/api/health
curl http://127.0.0.1:8787/api/ai/config
```

---

## 4. 接入现有 Caddy（Let's Encrypt IP 证书）

参考 `web-server/Caddyfile.example`：
- **推荐方案 A**：在 Caddy 中挂载独立端口（如 `https://<YOUR_SERVER_IP>:8443`）指向 `127.0.0.1:8787`，自动复用 Let's Encrypt 可信 IP 证书，与 443 端口原有中转站零冲突；
- **可选方案 B**：若 443 端口只需保留 `/v1/*` 给中转站，可直接把其余路径分流给 `127.0.0.1:8787`，用户无需输入端口号。
