# MLflow Observability（路径 A：零代码入侵）

把后端每一次 LLM 调用（OpenAI / Anthropic 兼容 SDK）的 trace 上报到
MLflow 服务器，**不修改任何业务代码**。

在多用户部署里，它还会把每条 trace 归到**发起调用的账号**名下，并让 MLflow
与 Potens 共用一套账号 —— 见下一节。

---

## 多用户：与 Potens 共用一套账号

MLflow 开源版**没有用户概念**：一个服务端，所有 trace 混在一起。自带的
`--app-name basic-auth` 会另建一套账号（存在 MLflow 自己的库里），意味着
“在 Potens 注册一次、再去 MLflow 注册一次”，两边永远不会同步。本方案不用它，
而是加一层**身份网关**，直接读 Potens 的账号文件。

### 组成

| 组件 | 作用 | 是否对外 |
|---|---|---|
| `potens_tracing.py` | 解释器启动钩子：给每条 trace 打上账号标签 | 进程内 |
| `sitecustomize.py` | 打开 autolog 并加载上面的钩子 | 进程内 |
| `gateway/`（`mlflow-gateway`） | 身份网关 + 反向代理 + 按账号隔离 | 是，`:5001` |
| `mlflow` | 追踪服务器（SQLite + 本地 artifacts） | **否**，只在 docker 内网 |

### 一次调用发生了什么

```
浏览器/任务 → 后端请求上下文（ContextVar 记着当前账号）
            → mlflow.openai.autolog 创建 trace
            → 钩子在“创建 trace 的同一上下文”里写入：
                 tags.potens_user / potens_user_id / potens_role
                 metadata.mlflow.trace.user / mlflow.trace.session
            → 以服务凭据上传到 gateway
            → gateway 校验服务凭据；缺 potens_user 的记为 unknown（不静默丢）
```

读取时反过来：gateway 给**每一条** trace 查询强加
`tags.potens_user = "<当前账号>"`；按 id 直接取别人的 trace 返回 **404**
（不返回 403，避免泄露“这条 trace 存在”）。

> 为什么钩子打在 trace 创建处而不是上传处：上传默认走异步线程，请求上下文
> （ContextVar）已经丢了；创建 trace 发生在发起调用的协程里，账号才是对的。

### 账号同步

网关读的是 Potens 自己的文件，不是副本：

| 文件 | 用途 |
|---|---|
| `data/system/auth/users.json` | 账号 + bcrypt 哈希 + 角色 |
| `data/system/auth/auth_secret` | HS256 密钥，用于校验 Potens 的 JWT |
| `data/user/settings/auth.json` | `enabled` 开关 + 引导管理员（哈希在设置里） |

由此得到的行为：

- **注册即生效**：在 Potens 注册后立刻能用同一口令登录 MLflow 控制台；
- **禁用即失效**：`disabled=true` 的账号，连已签发的会话和 JWT 都会在下次请求被拒；
- **单点登录**：`/api/observability/handoff` 签发 120 秒的 Potens JWT，
  网关 `/sso?t=...` 验签后种下自己的会话 cookie，不用再输一次密码；
- **单用户模式**：`auth.enabled=false` 时网关按 `local-admin` 放行，与产品行为一致。

### 部署

```bash
cd /data/projects/deeptutor

# 1) 服务凭据（后端上传 trace 用，不是账号）
export POTENS_MLFLOW_SERVICE_TOKEN=$(openssl rand -hex 32)
# 2) 浏览器能访问到的网关地址（“完整控制台”按钮用）
export POTENS_MLFLOW_PUBLIC_URL=http://<服务器IP>:5001

# 3) 叠加启动（两台新容器，不动原有服务）
python scripts/docker_compose.py \
  -f docker-compose.yml -f ops/mlflow/docker-compose.mlflow.yml up -d
```

网关镜像只有 FastAPI/httpx/bcrypt（几十 MB），**不会触发主应用镜像重建**。
主应用侧的 `mlflow-tracing` 由 `DEEPTUTOR_EXTRAS=observability` 在容器启动时
安装（compose 已声明），所以重建容器不会丢。

### 验证

```bash
curl -s http://127.0.0.1:5001/health | python -m json.tool
# {"status":"ok","auth_enabled":true,"users":3,...}

# 用 Potens 账号取自己的 trace（Basic 认证，SDK/curl 同款）
curl -u alice:'<密码>' -X POST http://127.0.0.1:5001/api/3.0/mlflow/traces/search \
  -H 'content-type: application/json' \
  -d '{"locations":[{"type":"MLFLOW_EXPERIMENT","mlflow_experiment":{"experiment_id":"<id>"}}],"max_results":10}'
```

产品内：侧边栏 **调用观测**（`/observability`）—— 调用次数、Token、时延、
错误率、按天曲线、按账号统计（管理员），点开某一行看 span 树与输入输出。

### 运维

| 目的 | 操作 |
|---|---|
| 关闭追踪 | 叠加文件里去掉 `DEEPTUTOR_MLFLOW_ENABLED`（或设 `false`）重启后端 |
| 临时停网关 | `docker compose stop mlflow-gateway`；后端照常工作，trace 异步重试 |
| 换实验名 | `POTENS_MLFLOW_EXPERIMENT`（网关与后端必须一致） |
| 清理数据 | `data/mlflow/`（SQLite + artifacts）；停容器后整目录备份/删除 |
| 调整会话时长 | `POTENS_MLFLOW_SESSION_HOURS`（默认 24） |
| HTTPS 下登录 | `POTENS_MLFLOW_COOKIE_SECURE=true` |

### 已知边界

1. **仍是单个实验**：所有账号写进 `potens` 这一个实验，靠 tag 隔离。
   MLflow UI 里切“实验”分不开账号，按账号筛选要用 `tags.potens_user`；
   独立视图请看 `/observability`。
2. **MLflow UI 的 “User” 列显示上传者**（`svc-deeptutor`）。MLflow 把
   `mlflow.user` 定义为“谁创建了 trace”（系统账号），把
   `mlflow.trace.user` 定义为“请求属于谁”。钩子写的是后者（语义正确），
   前者由 MLflow 掌管，改不动也不该改。
3. **服务凭据可伪造归属**：它能写任意 `potens_user`，这是“一个进程服务多个
   账号”的必然代价。它只发给后端容器，不进浏览器。
4. **网关只读 `data`**：它不能改密码、不能建号 —— 账号管理仍然只有 Potens 一处。
5. **没有按账号配额/限流**：MLflow 侧不做，需要的话在网关按 tag 计数。
6. **Anthropic 流式无 trace**、裸 HTTP provider 无 trace 等 SDK 限制，与单用户
   模式相同，见文末“已知边界”。

---

## Windows 本地部署（非 Docker）

这一节是 Windows 上的完整步骤，按顺序做即可。

> ⚡ **多用户（网关）模式下不用手敲下面这些步骤**。直接一条命令拉起整条链路：
>
> ```bash
> bash ops/mlflow/deeptutor-traced.sh start
> ```
>
> PowerShell 用 `powershell -File ops\mlflow\deeptutor-traced.ps1 start`。
> 它会启动 MLflow `:5000` → 身份网关 `:5001` → 后端 `:8001` → 前端 `:4001`，
> 已运行的会自动跳过；另支持 `stop` / `status` / `restart`。
> 下面的手工步骤保留给需要单独排障的场景。

### 0. 先起一个 MLflow 服务

追踪数据需要有个地方收。本机最省事的起法（`uvx` 用隔离环境，不污染项目依赖）：

```powershell
uvx mlflow server --host 127.0.0.1 --port 5000
```

这个终端别关。浏览器打开 <http://127.0.0.1:5000> 能看到 MLflow 界面就对了。

> 如果你连的是团队已有的服务器，跳过这步，把下面 `local.env` 里的
> `MLFLOW_TRACKING_URI` 换成那台地址即可。

### 1. 把客户端装进项目 `.venv`

```powershell
cd D:\BaiduNetdiskDownload\006\2026-11-21-deeptutor\deeptutor
uv pip install --python .venv\Scripts\python.exe mlflow-tracing
```

注意三点：

- **`--python .venv\Scripts\python.exe` 不能省**。不加会装到系统 Python，
  而 `deeptutor` 跑在 `.venv` 里，装错地方等于没装。
- 用 **`uv pip install` 而不是 `uv add`**。后者会改写 `pyproject.toml` 和
  `uv.lock`（1.2 MB），把 MLflow 变成所有人的必需依赖；MLflow 是可选组件，
  不该进正式依赖树。
- 装 **`mlflow-tracing`（轻量客户端，实际拉 6 个包）而不是完整 `mlflow`**。
  两者只装一个，同时装会有 namespace/版本冲突（MLflow 官方警告）。

验证装好了：

```powershell
.venv\Scripts\python.exe -c "import mlflow; print(mlflow.__version__)"
```

### 2. 写凭据到 `ops\mlflow\local.env`

> ⚠️ **不是仓库根目录的 `.env`**。脚本只读 `ops\mlflow\local.env`
> （`deeptutor-traced.ps1:10`、`deeptutor-traced.sh:12`），而项目本身规定
> 根目录 `.env` 要被忽略（`AGENTS.md:29`：project-root `.env` files are
> intentionally ignored）。写到根目录不会生效，且不会有任何提示。

```powershell
@'
MLFLOW_TRACKING_URI=http://127.0.0.1:5000
MLFLOW_TRACKING_USERNAME=admin
MLFLOW_TRACKING_PASSWORD=local
MLFLOW_EXPERIMENT_NAME=deeptutor
'@ | Set-Content -Encoding ascii ops\mlflow\local.env
```

关于 `USERNAME` / `PASSWORD`：脚本对这两项做**硬校验**
（`deeptutor-traced.ps1:22-23`），缺了会直接报错退出。但本机刚起的 MLflow
没开认证，值随便填（发过去会被服务器忽略）。**只有连真正开了 basic auth
的服务器时才需要填真账号。**

这个文件被 `.gitignore` 的 `*.env` 规则覆盖，密码不会误提交。

### 3. 启动

**必须先 cd 到仓库根目录**（含 `pyproject.toml` 的那一层）：

```powershell
cd D:\BaiduNetdiskDownload\006\2026-11-21-deeptutor\deeptutor
```

> ⚠️ 目录有两级同名 `deeptutor`，注意区分：
>
> ```
> ...\2026-11-21-deeptutor\deeptutor\           ← 仓库根，cd 到这里（有 pyproject.toml、ops\、.venv\）
> ...\2026-11-21-deeptutor\deeptutor\deeptutor\ ← Python 包目录，不是这里
> ```

然后二选一：

```powershell
# PowerShell 原生
.\ops\mlflow\deeptutor-traced.ps1 start
```

```powershell
# 从 cmd 或其它 shell 调用
powershell -NoProfile -File 'ops\mlflow\deeptutor-traced.ps1' start
```

Git Bash 用户用 `.sh` 版：

```bash
bash ops/mlflow/deeptutor-traced.sh start
```

**为什么必须 cd 到仓库根**：脚本本身不 chdir，而 Potens 的运行时数据
根目录是按**当前工作目录**解析的（`deeptutor/runtime/home.py:42` →
`Path.cwd()`）。从别处启动会在那个目录新建一个空的 `data\`，表现为
「模型配置、知识库、聊天记录全没了」，而且**不报任何错**——最难查的那类故障。

### Windows 常见坑

| 现象 | 原因 | 解决 |
|---|---|---|
| `opsmlflowdeeptutor-traced.ps1 不存在` | 在 bash 里写 `-File ops\mlflow\...`，反斜杠被 shell 吃掉了 | 路径加引号：`-File 'ops\mlflow\deeptutor-traced.ps1'` |
| `Set-MLFLOW_TRACKING_USERNAME in ops\mlflow\local.env` | `local.env` 不存在或没这两个变量 | 回到第 2 步 |
| 配置和知识库「消失」 | 没 cd 到仓库根就启动了 | 见上，必须在仓库根启动 |
| 启动日志无 `[observability]` 行 | `.venv` 里没装 mlflow | 回到第 1 步 |
| PowerShell 报执行策略禁止脚本 | 执行策略偏严 | `powershell -NoProfile -ExecutionPolicy Bypass -File 'ops\mlflow\deeptutor-traced.ps1' start` |

### 验证

启动日志出现这一行即成功：

```
[observability] MLflow tracing -> http://127.0.0.1:5000 experiment=deeptutor
```

然后在产品里发一次对话，回 MLflow 界面 → `deeptutor` 实验 → **Traces** 标签。

### 脚本做了什么

```
读 ops\mlflow\local.env（凭据，已 gitignore）
  → 注入 DEEPTUTOR_MLFLOW_ENABLED / MLFLOW_TRACKING_* 环境变量
  → 把 ops\mlflow 前置到 PYTHONPATH（Windows 分隔符是 ;）
  → exec .venv\Scripts\deeptutor.exe（找不到则退回 PATH 上的 deeptutor）
```

Python 在解释器启动时自动 import `sitecustomize`，所以后端主进程、turn
engine、以及所有 worker 子进程（继承同一份环境变量）都会自动生效，无需
改任何业务代码。

---

## Docker 部署

用叠加文件启动，不修改基础 compose：

```bash
python scripts/docker_compose.py \
  -f docker-compose.yml -f ops/mlflow/docker-compose.mlflow.yml up -d
```

叠加文件做四件事：

```
ops/mlflow/docker-compose.mlflow.yml
  ├─ mlflow          追踪服务器（SQLite + artifacts，无宿主端口）
  ├─ mlflow-gateway  身份网关（:5001），唯一入口
  ├─ deeptutor 环境变量：
  │    DEEPTUTOR_MLFLOW_ENABLED=true
  │    MLFLOW_TRACKING_URI=http://mlflow-gateway:5001
  │    DEEPTUTOR_MLFLOW_SERVER_URL=http://mlflow:5000   （读路径）
  └─ deeptutor 挂载：
       ./ops/mlflow/sitecustomize.py  → /app/sitecustomize.py  （只读）
       ./ops/mlflow/potens_tracing.py → /app/potens_tracing.py （只读）
       → /app 已在后端 PYTHONPATH 上（Dockerfile supervisord 配置），
         Python 启动时自动 import，业务代码零改动
```

> 为什么不直接设容器级 `PYTHONPATH`？Dockerfile 里 supervisord 的
> `[program:backend] environment=PYTHONPATH="/app"` 会覆盖容器级
> PYTHONPATH，所以只能挂载到 `/app`。

> `mlflow-tracing` 由叠加文件里的 `DEEPTUTOR_EXTRAS=observability` 在容器启动时
> 安装（对应 `pyproject.toml` 的 `observability` extra）。故意没装时，
> `sitecustomize.py` 只打印一行提示并跳过，**不会影响启动**。

多用户相关的账号、隔离、运维细节见本文开头的「多用户」一节。

---

## 运维开关

| 目的 | 操作 |
|---|---|
| 临时关闭追踪 | `local.env` 里设 `DEEPTUTOR_MLFLOW_ENABLED=false`，重启 |
| 彻底移除 | 改用 `deeptutor start` 正常启动（不走 traced 脚本） |
| 降负载采样 | `MLFLOW_TRACE_SAMPLING_RATIO=0.1`（只追 10% 调用） |
| 更换实验 | 改 `MLFLOW_EXPERIMENT_NAME` 并重启 |
| 换服务器 | 改 `MLFLOW_TRACKING_URI` 并重启 |

---

## 已知边界

**1. Anthropic 的流式调用不会产生 trace**

`mlflow/anthropic/autolog.py` 里没有任何 stream 处理，官方 docstring 明写
「Streaming is not recorded」。而 Potens 的 chat 主链路是流式的
（`runtime/agentic/labeled_step.py:185`、`agents/loop/agent_loop.py:1023`
都是 `"stream": True`）。

后果：**binding 为 Anthropic 时，对话主体在 MLflow 里看不到**，只有零散的
非流式调用（`anthropic_provider.py:547` 的 `messages.create`）。OpenAI
binding 不受影响（`mlflow/openai/autolog.py` 有完整的 stream 处理）。

**2. 只覆盖官方 SDK，裸 HTTP 的 provider 无 trace**

`mlflow.openai.autolog()` 只补 `Completions / ChatCompletions / Embeddings /
Images / Responses` 这几类。走裸 `httpx` 的 provider 不在范围内：
`codebuddy`、`github_copilot`、`openai_codex`（见
`provider_core/openai_codex_provider.py:204`、
`provider_core/github_copilot_provider.py:76`）。

**3. 没有 agent 上下文**

autolog 只产出 SDK 粒度的扁平 span，**不带** agent / stage / 轮次信息，
多步 agent 链路在 UI 里串不起来。完整调用树需要「路径 B」：在
`services/llm/factory.py` 的 `_complete_with_resolved_config` / `stream`
这个唯一汇聚点外包一层 `mlflow.start_span`。

现成可用的标签：`services/llm/metrics.py:68` 的 `current_usage` ContextVar
带 `session_id` / `turn_id` / `source`(capability)；`logging/context.py`
带 `capability` / `stage`。

**4. 异步开关（已修）**

`sitecustomize.py` 原先设的是 `MLFLOW_ENABLE_ASYNC_LOGGING`，那是 **Run 日志**
的开关；trace 的是 `MLFLOW_ENABLE_ASYNC_TRACE_LOGGING`。现在设的是后者
（默认本就为 true），代码与注释一致。

**5. trace 内含消息原文**

生产环境若涉及敏感数据，先在 MLflow 服务器侧控制访问权限，或开启采样。
