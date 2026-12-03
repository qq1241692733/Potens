# evals/ — 离线回归评测（MLflow GenAI）

> **定位（2026-12-01）**：项目的**主质量路径**是线上人工反馈的三指标 + 批次报告
> —— 采纳率 / 检出率 / 误报率，实现见 `deeptutor/services/testcase/metrics.py`，
> 口径见根目录 README「📊 质量度量」。
>
> 本目录是**离线补充**：在改 prompt / 换模型 / 动 pipeline 之前，用固定数据集先跑一遍，
> 避免把回归问题发到线上、再靠人工评审才发现。两者分工是
> **「线上指标看真实质量，离线评测防回归」**。
>
> MLflow 在本项目中的职责仍是 **trace 记录与查询**（`ops/mlflow/`）。本目录的
> `evaluate` 结果写进同一个 tracking server，是为了让「离线分数」和「线上 trace」
> 在一个 UI 里对照，但**不作为质量结论的唯一来源**。

对**本项目自己的 AI 产出质量**做离线评测。回答的问题不是"代码有没有 bug"，
而是"AI 生成的东西对不对、全不全、有没有依据"。

> 历史：这里原来有一套 DeepEval + pytest 的示例框架（24 个文件、10 条样例数据），
> 已整体移到仓库外 `../evals` 存档。迁移原因和取舍见文末「为什么换掉 DeepEval」。

## 一、结构

```
evals/
  datasets/testcase_golden.jsonl   # 4 条：需求文本 → 测试点/用例
  datasets/chat_golden.jsonl       # 6 条：问题 → 答案（需 eval_kb）
  predict.py                       # 被测适配层：直接调 pipeline，不走 HTTP
  scorers.py                       # 确定性 scorer + LLM 裁判 + 门禁阈值
  run_eval.py                      # 入口：evaluate → 记分 → 卡阈值
  reports/                         # 每次运行的 json 快照（gitignore）
```

三层分工，**层与层不能混**：

| 层 | 谁来做 | 例子 | 能否进 CI |
|---|---|---|---|
| 确定性校验 | `scorers.py` 纯代码 | 引用是否逐字命中、枚举是否越界、步骤是否完整 | 能，零成本零方差 |
| LLM 裁判 | `coverage_judge` / `executability_judge` | 需求覆盖度、用例可执行性 | 夜间跑，不阻塞提交 |
| 聚合门禁 | `run_eval.py` 读 `*/mean` | `quote_verified_ratio ≥ 0.80` | 能 |

## 二、依赖：必须装完整 mlflow

```bash
pip install -r evals/requirements.txt     # mlflow==3.18.0
```

**这是个坑，单独说**：项目 `pyproject.toml` 的 `observability` extra 装的是
`mlflow-tracing`，那是纯追踪包 —— `import mlflow` 能过，但
`mlflow.genai` 和 `mlflow.evaluate` 都不存在（实测 `.venv` 里
`hasattr(mlflow, "evaluate") == False`）。做评测必须装完整包，版本对齐
tracking server（`ops/mlflow/server/Dockerfile` 里是 3.18.0）。

```bash
# 起 tracking server + 身份网关（沿用现有观测栈）
export POTENS_MLFLOW_SERVICE_TOKEN=$(openssl rand -hex 32)
export POTENS_MLFLOW_PUBLIC_URL=http://<host>:5001
python scripts/docker_compose.py \
  -f docker-compose.yml -f ops/mlflow/docker-compose.mlflow.yml up -d

export MLFLOW_TRACKING_URI=http://<host>:5001
```

### 本机实测踩到的四个坑（生产容器里不会全遇到）

1. **装错包**：`mlflow-tracing` 的 `import mlflow` 能过，但
   `hasattr(mlflow, "evaluate") == False`、`import mlflow.genai` 直接
   ModuleNotFoundError。判断方法就这一行。
2. **Windows 起 server 卡在 startup**：每个 worker 启动时 LiteLLM 会去
   GitHub 拉 model cost map，本机 SSL 被中断后 worker 全部停在
   `Waiting for application startup.`，端口一直不监听。加
   `LITELLM_LOCAL_MODEL_COST_MAP=True` + `--workers 1` 解决。
3. **`Path.home()` 解析失败**：在服务账号 / 沙箱里 `USERPROFILE` 为空时，
   `import mlflow` 会抛 `RuntimeError: Could not determine home directory`。
   先 `os.environ.setdefault("HOME", ...)` 再 import。
4. **本地请求被代理劫持**：环境里有 `HTTP_PROXY` 时，mlflow 客户端连
   `127.0.0.1:5001` 也会走代理，表现为连不上或 404。跑评测前清掉
   `http_proxy/https_proxy/HTTP_PROXY/HTTPS_PROXY`。

## 三、跑

```bash
# 1) 确定性套件：不需要任何 key，可以先验证链路
python -m evals.run_eval --suite testcase --max-items 1 --no-gate

# 2) 全量确定性 + 门禁
python -m evals.run_eval --suite testcase

# 3) 加 LLM 裁判（接项目自己的 OpenAI 兼容端点）
export POTENS_EVAL_JUDGE_BASE_URL=https://your-endpoint/v1
export POTENS_EVAL_JUDGE_API_KEY=sk-...
export POTENS_EVAL_JUDGE_MODEL=deepseek-chat
python -m evals.run_eval --suite testcase --llm-judge
```

判分口径：

| scorer | 类型 | 说明 |
|---|---|---|
| `quote_verified_ratio` | 确定性 | 带引用测试点中，原文逐字命中的比例。**最硬的一条**，直接读 pipeline 的 `quote_status`，不重算 |
| `quote_coverage` | 确定性 | 有多少测试点给了原文依据。防止"全都不引用"把上一条伪装成满分 |
| `taxonomy_valid` | 确定性 | 测试类别/设计方法/优先级是否落在白名单 |
| `case_schema_complete` | 确定性 | 每个 step 是否有 action + 预期结果；`metadata.issues` 是否为空 |
| `coverage_judge` | LLM | `expected_coverage` 里的关键点是否都被覆盖 |
| `executability_judge` | LLM | 换个人能不能照着执行 |

**门禁只看确定性指标**。理由：裁判有方差（同一份输出两次可能 0.7 / 0.85），
拿它当发版门会变成"重跑直到通过"。裁判分数进 UI 做趋势观测，不阻断。

## 四、UI 里看什么（这是选 MLflow 的核心理由）

1. **Experiments → `potens-evals` → Evaluations**：每次 run 一行，指标可并排对比
2. 点进 run：逐条样本的 score / rationale / 输入输出
3. 点 trace：能看到 `predict.py` 这次 pipeline 调用的完整时间线，和线上
   `ops/mlflow` 采的 trace 在**同一个 UI、同一套过滤**里 —— 这是 DeepEval
   终端报告给不了的
4. 选两个 run → Compare：prompt 改了以后，哪几个指标涨了、哪几条样本退化了

## 五、门禁接 CI

```yaml
# .github/workflows/eval-gate.yml（示例，需自备 tracking server 或本地 mlflow server）
- run: pip install -r requirements.txt -r evals/requirements.txt
- run: |
    mlflow server --backend-store-uri sqlite:///mlflow.db --port 5001 &
    sleep 5
    python -m evals.run_eval --suite testcase --tracking-uri http://127.0.0.1:5001
```

退出码：`0` 通过 / `1` 指标未达阈值 / `2` 评测本身失败（连不上 server、pipeline 抛错）。
CI 里要把 `1` 和 `2` 分开看 —— 前者是质量退化，后者是环境问题。

## 六、还要做的工作（按 ROI 排序）

**P0｜先让这条链路真的跑通一次**
- [x] 装 `mlflow==3.18.0`（已装，`mlflow.genai.evaluate` / `@scorer` 均可用）
- [x] 起 tracking server，用构造数据跑通 evaluate（指标键名确认为 `<scorer>/mean`）
- [x] 判分逻辑自测 8/8（`python -m evals.selftest`）
- [ ] 用真实 pipeline 跑一条（需要配好模型端点，会真实产生调用）
- [ ] 跑全量 4 条，截图 UI 放进面试材料

**P0｜把"评测"和"线上"接起来（最值钱）**
- [ ] `ingest_from_traces.py`：`mlflow.search_traces(filter_string="state = 'ERROR'")`
      或按用户点踩筛 → 生成 jsonl 骨架（`expectations` 留空 + `needs_label`）
- [ ] 人工补 5–10 条标准答案 → 进回归集
- [ ] 面试话术："线上出问题的 trace 不是修完就完了，要沉淀成回归用例"

**P1｜让裁判可信**
- [ ] 抽 30 条人工打分，算与 `coverage_judge` 的一致率 / Cohen's κ
- [ ] 结果写进本文件：一致率低于 0.6 的指标只观测、不门禁
- [ ] 这一条是"会用工具"和"懂评测"的分界线

**P1｜数据集扩容到 30–40 条**
- [ ] 覆盖：需求歧义、超长需求、缺字段、冲突约束、非功能需求（性能/安全）
- [ ] 加 6–8 条安全用例：prompt 注入、越权取数、要求泄露系统提示词

**P2｜成本与延迟**
- [ ] 从 trace 里取 `latency` / `token usage`，加 `p95_latency_ms`、`avg_cost_usd` 两个指标
- [ ] 这两个不进质量门禁，进性能基线

## 七、为什么换掉 DeepEval

| | DeepEval（原方案） | MLflow GenAI（现方案） |
|---|---|---|
| 结果查看 | 终端 / pytest 输出 / 自写 json | Web UI，run 可对比、trace 可点开 |
| 与线上观测 | 两套东西，要自己对 | 同一个 experiment，评测 trace 和线上 trace 并列 |
| 数据集管理 | json 文件 | UI 里可看、可版本化、可从 trace 回流 |
| 判分能力 | 指标更丰富（GEval 成熟） | 内置 judge + 自定义 scorer 够用 |
| 上手成本 | 要学一套 DSL | `evaluate(data, predict_fn, scorers)` |

**取舍要说清楚**：DeepEval 在"指标丰富度"和"replay 调阈值"上更强，
换到 MLflow 换来的是**可视化、可对比、与线上 trace 同源**。
对一个要给团队看的测试平台，后者的价值更高；如果只做单机实验，前者更顺手。
