#!/bin/bash
export HOME=/root
export PATH="/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin"

cd /app

echo "🧹 [$(date)] - Iniciando BORRADO desde CRON..."
/usr/local/bin/node AutoAuditoriaMedicaBorra.js >> /var/log/cron.log 2>&1
/usr/local/bin/node AutoPadronBorra.js >> /var/log/cron.log 2>&1
/usr/local/bin/node AutoPadronBorraInactivos.js >> /var/log/cron.log 2>&1
echo "🧹 [$(date)] - Borrado finalizado."
