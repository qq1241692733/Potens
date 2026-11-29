# MLflow tracking server, built from PyPI instead of pulled from ghcr.
#
# The published image (ghcr.io/mlflow/mlflow) is the canonical choice, but on a
# mainland China host the pull regularly stalls for tens of minutes and times
# out. Building from the same release on the PyPI mirror takes a couple of
# minutes and produces the same server; the version is pinned in the overlay so
# the client (mlflow-tracing) and the server stay in the same minor line.
FROM python:3.12-slim

ARG PIP_INDEX_URL=https://pypi.tuna.tsinghua.edu.cn/simple
ARG MLFLOW_VERSION=3.18.0

ENV PYTHONUNBUFFERED=1 \
    PYTHONDONTWRITEBYTECODE=1 \
    PIP_NO_CACHE_DIR=1 \
    MLFLOW_VERSION=${MLFLOW_VERSION}

RUN apt-get update \
    && apt-get install -y --no-install-recommends curl \
    && rm -rf /var/lib/apt/lists/*

# `mlflow` alone is the tracking server; the extras (gateway, genai, tracing)
# pull provider SDKs this deployment does not need.
RUN pip install --no-cache-dir -i "${PIP_INDEX_URL}" "mlflow==${MLFLOW_VERSION}"

WORKDIR /mlflow

EXPOSE 5000

CMD ["mlflow", "server", "--host=0.0.0.0", "--port=5000"]
