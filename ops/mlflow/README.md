# MLflow Observability（路径 A：零代码入侵）

把后端每一次 LLM 调用（OpenAI / Anthropic 兼容 SDK）的 trace 上报到
MLflow 服务器，**不修改任何业务代码**。

---

## Windows 本地部署（非 Docker）

这一节是 Windows 上的完整步骤，按顺序做即可。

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

## Docker 部署（⚠️ 尚未就绪）

**这条路目前走不通，先别照下面做。** 仓库里缺少三个必要文件：

1. `docker-compose.mlflow.yml` —— README 下文引用了它，但文件不存在
2. `pyproject.toml` 里的 `observability` extra —— 不存在
3. `sitecustomize.py:58` 提示用户设 `DEEPTUTOR_EXTRAS=observability`，但因为
   第 2 条缺失，`scripts/install_extras.py:122` 会判为 Unknown extra，
   打印一行警告后**静默跳过**（你以为装了，其实没装）

设计意图（缺的 1、2 项补齐后应该长这样）：

```
docker-compose.mlflow.yml（叠加文件）
  ├─ 环境变量 DEEPTUTOR_EXTRAS=observability
  │    → 容器启动时安装 mlflow-tracing
  ├─ 单文件挂载 ./ops/mlflow/sitecustomize.py → /app/sitecustomize.py（只读）
  │    → /app 已在后端 PYTHONPATH 上（Dockerfile supervisord 配置）
  └─ MLFLOW_TRACKING_URI / USERNAME / PASSWORD → 指向 MLflow 服务器
```

> 为什么不直接设容器级 `PYTHONPATH`？Dockerfile 里 supervisord 的
> `[program:backend] environment=PYTHONPATH="/app"` 会覆盖容器级
> PYTHONPATH，所以只能挂载到 `/app`。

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

**4. 异步开关的变量名对不上（待修）**

`sitecustomize.py:66` 设的是 `MLFLOW_ENABLE_ASYNC_LOGGING`，但按 MLflow
源码那是 **Run 日志**的开关；trace 的是
`MLFLOW_ENABLE_ASYNC_TRACE_LOGGING`（默认已开）。当前结果碰巧正确
（trace 异步本来就是默认），但代码与注释不符，排查问题时容易误导。

**5. trace 内含消息原文**

生产环境若涉及敏感数据，先在 MLflow 服务器侧控制访问权限，或开启采样。
