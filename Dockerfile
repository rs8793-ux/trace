# The public Trace server for Fly.io: the API, the recognition engine (OCR and image matching) and the starting library.
# The web page itself is published on GitHub Pages and talks to this server.
# API keys are never part of the image: they are set as Fly secrets (see "Run Trace for everyone" in README.md).
FROM node:24-bookworm-slim

RUN apt-get update \
 && apt-get install -y --no-install-recommends python3 python3-venv ffmpeg libglib2.0-0 libgomp1 ca-certificates \
 && rm -rf /var/lib/apt/lists/*

WORKDIR /app

# Recognition engine in its own Python environment, with the OCR models copied in so nothing downloads at run time.
COPY recognition/requirements-lock.txt recognition/
RUN python3 -m venv /opt/trace-python \
 && /opt/trace-python/bin/pip install --no-cache-dir -r recognition/requirements-lock.txt
COPY deploy/ocr-models/ /tmp/ocr-models/
RUN cp /tmp/ocr-models/* "$(/opt/trace-python/bin/python -c 'import os, rapidocr; print(os.path.dirname(rapidocr.__file__))')/models/" \
 && rm -rf /tmp/ocr-models

# The server needs only zod from npm.
RUN printf '{"name":"trace-server","private":true,"type":"module"}\n' > package.json \
 && npm install --omit=dev --no-audit --no-fund zod@3.25.76 \
 && npm cache clean --force

COPY lib/ lib/
COPY server/ server/
COPY recognition/engine.mjs recognition/analyze.py recognition/image_tool.py recognition/
COPY deploy/start.sh deploy/seed.tar.gz deploy/

ENV NODE_ENV=production \
    TRACE_PUBLIC=1 \
    TRACE_PYTHON=/opt/trace-python/bin/python \
    PORT=8080
EXPOSE 8080
CMD ["sh", "deploy/start.sh"]
