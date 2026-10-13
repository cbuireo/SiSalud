# Usamos la imagen oficial de Playwright que ya viene con Node.js y navegadores listos
FROM ://microsoft.com

# Instalar Cron y el cliente de PostgreSQL por si tus scripts necesitan ejecutar comandos psql directos
RUN apt-get update && apt-get install -y cron postgresql-client && rm -rf /var/lib/apt/lists/*

# Definir el directorio de trabajo dentro del contenedor
WORKDIR /app

# Copiar los archivos de dependencias de Node.js primero (para optimizar la cache de Docker)
COPY package*.json ./

# Instalar las librerías de tu proyecto (incluyendo fast-csv, pg, etc.)
RUN npm install

# Copiar todos tus scripts de Playwright y las automatizaciones al contenedor
COPY . .

# Dar permisos de ejecución al script principal de comandos
RUN chmod +x /app/comandos.sh

# Copiar la configuración del Cron al directorio del sistema
COPY crontab /etc/cron.d/playwright-cron

# Aplicar permisos correctos al archivo crontab y registrarlo en el sistema daemon
RUN chmod 0644 /etc/cron.d/playwright-cron && crontab /etc/cron.d/playwright-cron

# Crear el archivo de log para que cron pueda escribir en él
RUN touch /var/log/cron.log

# Comando por defecto: inicia el servicio cron en primer plano e imprime los logs continuamente
CMD ["cron", "-f"]
