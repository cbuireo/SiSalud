#!/bin/bash
export HOME=/root
export PATH="/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin"

cd /app

echo "💾 [$(date)] - Iniciando INSERCIÓN desde CRON..."
/usr/local/bin/node AutoAuditoriaMedicaInserta.js >> /var/log/cron.log 2>&1
/usr/local/bin/node AutoPadronInserta.js >> /var/log/cron.log 2>&1
/usr/local/bin/node AutoPadronInsertaInactivos.js >> /var/log/cron.log 2>&1
echo "💾 [$(date)] - Inserción en Postgres finalizada."
