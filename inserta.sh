#!/bin/bash
export HOME=/home/buireoc@OSPAT.ORG/Documentos/SiSaludInformesAuditoriaMedica
export PATH="/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin"
export PLAYWRIGHT_BROWSERS_PATH=/ms-playwright
cd /app

echo "💾 [$(date)] - Iniciando INSERCIÓN desde CRON..."
node AutoAuditoriaMedicaInserta.js >> /var/log/cron.log 2>&1
node AutoPadronInserta.js >> /var/log/cron.log 2>&1
node AutoPadronInsertaInactivos.js >> /var/log/cron.log 2>&1
echo "💾 [$(date)] - Inserción en Postgres finalizada."
