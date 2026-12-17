#!/bin/bash
export HOME=/home/buireoc@OSPAT.ORG/Documentos/SiSaludInformesAuditoriaMedica
export PATH="/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin"
export PLAYWRIGHT_BROWSERS_PATH=/ms-playwright

cd /app

echo "⚙️ [$(date)] - Iniciando GENERACIÓN (Playwright) desde CRON..."
node AutoAuditoriaMedicaGenera.js >> /var/log/cron.log 2>&1
node AutoPadronGenera.js >> /var/log/cron.log 2>&1
node AutoPadronGeneraInactivos.js >> /var/log/cron.log 2>&1
echo "⚙️ [$(date)] - Descarga de reportes finalizada."
