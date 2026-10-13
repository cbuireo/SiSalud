#!/bin/bash
export HOME=/root
export PATH="/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin"

echo "⚙️ [$(date)] - Iniciando el grupo de GENERACIÓN (Playwright)..."
node AutoPadronGenera.js
node AutoPadronGeneraInactivos.js
node AutoAuditoriaMedicaGenera.js
echo "⚙️ [$(date)] - Descarga de reportes finalizada."
