# Tripley's nightly database backup (Railway "backup" service, a cron job).
# Build context: the repository root. pg_dump comes from PostgreSQL 17's client
# tools: it can dump the database server's version or any older one.
FROM node:22.22.1-alpine3.22

RUN apk add --no-cache postgresql17-client

WORKDIR /app
COPY scripts/backup.cjs scripts/s3.cjs ./scripts/
# Only Node's own modules: no npm install.
USER node
CMD ["node", "scripts/backup.cjs"]
