# Small image for the identity gateway only.
#
# Deliberately NOT the main application image: the gateway needs FastAPI,
# httpx and bcrypt (~120 MB), while the app image carries the whole product.
# Building this one takes seconds and never touches the app's build cache —
# which matters on the single-CVM deployment, where a full image rebuild has
# already proven capable of starving the host.
FROM python:3.12-slim

# Same mirror override the main Dockerfile exposes; on a mainland host the
# default PyPI endpoint is slow enough that the build looks hung.
ARG PIP_INDEX_URL=https://pypi.tuna.tsinghua.edu.cn/simple

ENV PYTHONUNBUFFERED=1 \
    PYTHONDONTWRITEBYTECODE=1 \
    PIP_NO_CACHE_DIR=1

RUN pip install --no-cache-dir -i "${PIP_INDEX_URL}" \
        "fastapi>=0.115,<1" \
        "uvicorn[standard]>=0.30,<1" \
        "httpx>=0.27,<1" \
        "bcrypt>=4.1,<6" \
        "python-multipart>=0.0.9,<0.1"

WORKDIR /app
COPY ops/__init__.py /app/ops/__init__.py
COPY ops/mlflow/__init__.py /app/ops/mlflow/__init__.py
COPY ops/mlflow/gateway /app/ops/mlflow/gateway

# Accounts are read at request time from the mounted data tree, never copied.
EXPOSE 5001

HEALTHCHECK --interval=15s --timeout=5s --start-period=10s --retries=3 \
    CMD python -c "import urllib.request,sys; sys.exit(0 if urllib.request.urlopen('http://127.0.0.1:5001/health', timeout=3).status == 200 else 1)"

CMD ["uvicorn", "ops.mlflow.gateway.app:app", "--host", "0.0.0.0", "--port", "5001", "--proxy-headers"]
