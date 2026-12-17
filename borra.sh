#!/bin/bash
export HOME=/home/buireoc@OSPAT.ORG/Documentos/SiSaludInformesAuditoriaMedica
export PATH="/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin"
export PLAYWRIGHT_BROWSERS_PATH=/ms-playwright
cd /app

echo "🧹 [$(date)] - Iniciando BORRADO desde CRON..."
node AutoAuditoriaMedicaBorra.js >> /var/log/cron.log 2>&1
node AutoPadronBorra.js >> /var/log/cron.log 2>&1
node AutoPadronBorraInactivos.js >> /var/log/cron.log 2>&1
echo "🧹 [$(date)] - Borrado finalizado."
