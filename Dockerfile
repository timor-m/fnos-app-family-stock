FROM node:22-bookworm-slim AS build
WORKDIR /app
COPY package*.json ./
RUN npm ci --no-audit --no-fund
COPY . .
RUN npm run build

FROM node:22-bookworm-slim AS runtime
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends python3 python3-venv libglib2.0-0 libgomp1 ca-certificates \
    && rm -rf /var/lib/apt/lists/*
COPY packages/ocr-worker/requirements-docker.txt /app/ocr-worker/requirements-docker.txt
RUN python3 -m venv /opt/ocr && /opt/ocr/bin/pip install --no-cache-dir --no-deps -r /app/ocr-worker/requirements-docker.txt
COPY --from=build /app/.server-dist /app/.server-dist
COPY --from=build /app/.ui-dist /app/.ui-dist
COPY scripts/start.mjs /app/scripts/start.mjs
COPY scripts/reset-local-admin-password.mjs /app/scripts/reset-local-admin-password.mjs
COPY template.config.json package.json /app/
COPY packages/ocr-worker /app/ocr-worker
ENV NODE_ENV=production APP_DEPLOYMENT=docker HOST=0.0.0.0 PORT=3333 \
    STORAGE_DIR=/data LOG_DIR=/data/logs OCR_ENGINE=onnxruntime \
    OCR_PYTHON_BIN=/opt/ocr/bin/python OCR_WORKER_SCRIPT=/app/ocr-worker/worker.py \
    OCR_SETUP_SCRIPT=/app/ocr-worker/setup-runtime.sh TZ=Asia/Shanghai
RUN mkdir /data && chown node:node /data
USER node
RUN /opt/ocr/bin/python /app/ocr-worker/worker.py --check
VOLUME ["/data"]
EXPOSE 3333
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:3333/app/fnos-app-family-stock/healthz').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "scripts/start.mjs"]
