# The public Trace server on Fly.io: the API, the AI pipeline and the built web app, all on one address.
# API keys are never part of the image: they are Fly secrets (see docs/deploy.md).
FROM node:24-bookworm-slim
WORKDIR /app

# The server has no npm dependencies.
COPY server/ server/
COPY dist/ dist/
COPY public/ public/
# Reference libraries and the 3 samples; copied onto the data volume at every start
COPY data/libraries/ seed-data/libraries/
COPY data/seed-works.json seed-data/seed-works.json
# The works made on the owner's computer, unpacked once onto a new volume
COPY deploy/fly/works-snapshot.tar.gz deploy/fly/start.sh deploy/fly/

ENV NODE_ENV=production \
    TRACE_PUBLIC=1 \
    HOST=0.0.0.0 \
    PORT=8080
EXPOSE 8080
CMD ["sh", "deploy/fly/start.sh"]
