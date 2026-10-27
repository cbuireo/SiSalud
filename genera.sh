#!/bin/bash
export HOME=/root
export PATH="/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin"

cd /app

echo "⚙️ [$(date)] - Iniciando GENERACIÓN (Playwright) desde CRON..."
/usr/local/bin/node AutoAuditoriaMedicaGenera.js >> /var/log/cron.log 2>&1
/usr/local/bin/node AutoPadronGenera.js >> /var/log/cron.log 2>&1
/usr/local/bin/node AutoPadronGeneraInactivos.js >> /var/log/cron.log 2>&1
echo "⚙️ [$(date)] - Descarga de reportes finalizada."
