#!/bin/bash
export HOME=/root
export PATH="/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin"

echo "💾 [$(date)] - Iniciando el grupo de INSERCIÓN en la Base de Datos..."
node AutoPadron.js
node AutoPadronInactivos.js
node AutoAuditoriaMedica.js
echo "💾 [$(date)] - Inserción en Postgres finalizada."
