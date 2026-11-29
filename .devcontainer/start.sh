#!/usr/bin/env bash
# Runs every time the codespace starts: prepare the database (demo data on first run) and start
# the app on port 4000, which serves both the API and the web app. Log: /tmp/biz-erp.log
set -e
cd "$(dirname "$0")/../apps/api"
export NODE_ENV=production WEB_DIST_DIR=../web/dist
setsid nohup sh -c 'node dist/bootstrap.js && exec node dist/server.js' > /tmp/biz-erp.log 2>&1 < /dev/null &
echo "Biz ERP is starting on port ${PORT:-4000}. Log: /tmp/biz-erp.log"
