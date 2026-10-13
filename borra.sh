#!/bin/bash
export HOME=/root
export PATH="/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin"

echo "🧹 [$(date)] - Iniciando el grupo de BORRADO..."
node AutoAuditoriaMedicaBorra.js
node AutoPadronBorra.js
node AutoPadronBorraInactivos.js
echo "🧹 [$(date)] - Borrado finalizado."
