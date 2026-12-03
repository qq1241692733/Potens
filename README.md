<div align="center">

<p><img src="assets/figs/logo/logo.svg" alt="Potens logo" height="64"></p>

# Potens · 智能体测试平台

**需求 → 测试点提取 → 人工评审 → 用例生成 → 用例库 → 自动化执行**，一条全链路可追溯的 AI 测试流水线。

> 本项目基于 [DeepTutor](https://github.com/HKUDS/DeepTutor)（HKUDS）二次开发，保留其智能学习底座（RAG 知识库、多智能体、多用户体系），在其上构建面向软件测试团队的平台能力。

[![Python 3.11+](https://img.shields.io/badge/Python-3.11%2B-3776AB?style=flat-square&logo=python&logoColor=white)](https://www.python.org/downloads/)
[![FastAPI](https://img.shields.io/badge/FastAPI-009688?style=flat-square&logo=fastapi&logoColor=white)](https://fastapi.tiangolo.com/)
[![Next.js 16](https://img.shields.io/badge/Next.js-16-000000?style=flat-square&logo=next.js&logoColor=white)](https://nextjs.org/)
[![React 19](https://img.shields.io/badge/React-19-61DAFB?style=flat-square&logo=react&logoColor=white)](https://react.dev/)
[![License](https://img.shields.io/badge/License-Apache_2.0-blue?style=flat-square)](LICENSE)

[功能](#-功能模块) · [快速开始](#-快速开始) · [测试流水线](#-测试流水线怎么跑) · [部署](#-部署) · [目录结构](#-目录结构) · [致谢](#-致谢)

</div>

---

## ✨ 功能模块

| 模块 | 说明 |
|---|---|
| **工作台** | 用例总量、待评审数、执行通过率等核心指标；按功能 / 界面 / 接口的用例类别分布 |
| **智能对话** | 多模型流式对话，支持知识库、MCP 工具、上下文用量提示与历史会话管理 |
| **测试设计** | 粘贴需求或挂载知识库 / Wiki，AI 流式提取测试点（附原文出处），也可直达用例生成 |
| **测试点评审** | 通过 / 驳回 / 编辑测试点，支持按状态、模块筛选与批量操作 |
| **用例库** | 测试点一键生成用例并自动关联出处；搜索、筛选、批量选择、CSV 导出 |
| **Web 自动化** | 脚本任务、执行记录、失败脚本分析、治理统计，支持浏览器沙箱执行 |
| **接口自动化** | AI 智能生成接口用例（含同名判重与跳过统计）、断言分布、执行记录与治理 |
| **质量度量** | 采纳率 / 检出率 / 误报率三指标，按场景下钻、跨批次趋势、拒绝原因归因与 Markdown 批次报告 |
| **知识 Wiki / 文档研读** | RAG 知识库、Wiki 阅读视图、文档共创（Co-Writer）、笔记本 |
| **资源中心** | 题库、知识库、智能体（Agents）、伙伴（Partners）、人设、技能、MCP 服务 |
| **观测** | 按账号的 LLM 调用数、token 消耗、延迟（含 P95）、错误率 |
| **多用户与管理** | 多账号配额、JWT 鉴权即时吊销、管理员后台 |

**底层能力**（继承自 DeepTutor）：多引擎 RAG（LlamaIndex / PageIndex / GraphRAG / LightRAG / FAISS）、Memory 三层记忆、可插拔模型供应商（OpenAI / Anthropic / DashScope 等）、MCP 客户端、社区技能生态（EduHub）。

## 🚀 快速开始

**环境要求**：Python 3.11–3.14、Node.js 20+

### 源码安装（推荐开发）

```bash
git clone https://github.com/qq1241692733/Potens.git
cd Potens

# 1. 后端依赖
python -m venv .venv && source .venv/bin/activate   # Windows: .\.venv\Scripts\activate
python -m pip install -e .

# 2. 前端依赖
cd web && npm ci --legacy-peer-deps && cd ..

# 3. 初始化（端口、模型供应商、可选 embedding / 搜索）
deeptutor init

# 4. 启动（后端默认 http://localhost:8001，前端默认 http://localhost:3782）
deeptutor start --dev
```

Windows 下也可直接双击 `scripts\start_backend.bat` 启动后端，前端在 `web/` 下执行 `npm run dev`。

### PyPI 安装

```bash
pip install -U deeptutor
deeptutor init     # 交互式配置
deeptutor start    # 启动后端 + 前端
```

首次启动后按初始化向导创建账号，管理员可在 **管理** 后台分配账号与配额。

### 一键启动（含 MLflow 观测链路，可选）

需要在「观测」页按账号查看 LLM 调用 trace 时，用运维脚本整组拉起 MLflow :5000 → 身份网关 :5001 → 后端 :8001 → 前端 :4001。前端默认生产模式（首次自动构建，之后秒开）；开发改代码时用 `FRONTEND_MODE=dev` 切换热更新：

```powershell
.\ops\mlflow\deeptutor-traced.ps1 start    # stop / restart / status 同理
```

详见 [ops/mlflow/README.md](ops/mlflow/README.md)。

## 🧪 测试流水线怎么跑

1. **测试设计**：填写测试目标，粘贴需求文档，或挂载知识库 / Wiki；
2. **提取测试点**：AI 先分析需求并提取带原文出处的测试点（推荐先评审，也可直接生成用例）；
3. **测试点评审**：在「测试点评审」页通过、编辑或驳回；
4. **生成用例**：勾选测试点一键生成，用例自动关联出处；
5. **质量度量**：在「质量度量」页查看本批次采纳率 / 检出率 / 误报率，按场景下钻并导出批次报告；
6. **自动化**：Web 用例进入「Web 自动化」跑脚本执行，接口用例进入「接口自动化」智能生成与执行；
7. **观测与治理**：在「观测」查看模型消耗，在治理页管理自动化资产。

## 📊 质量度量

质量度量页把人工评审变成可统计的指标，而不是主观印象。三个核心指标**共用同一分母**（本批次有效测试点，`stale=0`，已排除需求变更后失效的点）：

| 指标 | 公式 | 语义 |
|---|---|---|
| 采纳率 | `approved / N` | 人工通过、编辑后保留、人工补充，即能进入用例生成的比例 |
| 检出率 | `verified / N` | 带引用且引用能在需求原文**逐字定位**的比例 |
| 误报率 | `false_positive / N` | 人工显式判定「需求里没有这条」并填写原因的比例 |

三条口径约定：

- **误报是驳回的子集**：标记误报 = `review_status=rejected` + `review_kind=false_positive` + 必填说明，因此恒有 `误报率 ≤ 1 − 采纳率`，两个指标不会互相打架。
- **检出率与采纳率正交**：一条测试点可能「引用可定位」但「业务上不需要」，也可能是人工凭经验补的（无引用但被采纳），不能用其中一个替代另一个。
- **未评审不计入未采纳**：`pending` 单独统计；N < 10 时报告显式标注「仅作方向参考」，避免拿半成品数据下结论。

批次报告输出 Markdown（概览 / 按场景 / 拒绝原因分布 / 误报清单 / 引用缺口），可下载、可直接贴周会；评审收敛后自动重建，保证归档数据与最终指标一致。

**与 MLflow 的分工**：质量度量回答「AI 产出得好不好」，数据来自人工评审；MLflow 回答「跑得怎么样、贵不贵」，数据来自线上 LLM 调用 trace（见 `ops/mlflow/`）。一个看结果质量，一个看执行过程，不互相替代。

## 📦 部署

容器化部署使用 rootless Podman / Docker Compose，所有服务默认仅绑定回环地址：

```bash
cp .env.example .env    # 编辑端口 / 时区等
podman compose -f compose.yaml up -d
```

- `compose.yaml` — 生产形态（后端 + 前端单镜像，read-only rootfs，可选 PocketBase 侧车）
- `docker-compose.dev.yml` — 开发形态
- `docker-compose.ghcr.yml` — 直接使用 GHCR 发布镜像

端口、模型与账号等私有配置位于运行时目录 `data/user/settings/`（可用 `DEEPTUTOR_HOME` 指定）。

## 📁 目录结构

```
deeptutor/          # Python 后端：API、agents、capabilities、services、knowledge、multi_user
web/                # Next.js 16 前端：app/(workspace|admin|settings|auth) 各业务路由
scripts/            # 启动脚本与工程化工具
ops/                # 运维脚本（如本地 MLflow 多用户链路）
evals/              # MLflow GenAI 评测（数据集 / scorer / 门禁）
tests/              # 测试
docs/ docs-for-user/ # 开发者与用户文档
data/               # 运行时数据（settings、知识库、执行记录，不入库版本控制）
```

## 🧩 CLI — 智能体原生接口

除 Web 外，Potens 提供 CLI 供智能体 / 脚本调用，支持单轮与有状态多轮会话：

```bash
# 单轮，机器可读输出
deeptutor chat --once "检查这个仓库的架构" --json

# 有状态多轮：记住会话 id 继续追问
deeptutor chat --json
```

## 🤝 参与

欢迎 Issue 与 PR，见 [CONTRIBUTING.md](CONTRIBUTING.md)（分支策略与编码规范）与 [AGENTS.md](AGENTS.md)（智能体协作约定）。

## 📄 许可

[Apache-2.0](LICENSE)

## 🙏 致谢

本项目基于 [HKUDS/DeepTutor](https://github.com/HKUDS/DeepTutor) 构建，感谢其开源的智能学习底座（多智能体运行时、RAG 知识引擎、多用户体系）。测试平台层的能力（测试设计、用例库、Web / 接口自动化、治理与观测）为 Potens 二次开发新增。
