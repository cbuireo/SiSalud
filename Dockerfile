FROM ://microsoft.com

# Instalar dependencias del sistema operativo (Cron y cliente Postgres)
RUN apt-get update && apt-get install -y cron postgresql-client && rm -rf /var/lib/apt/lists/*

# Definir directorio de trabajo aislado
WORKDIR /app

# Copiar archivos de empaquetado para instalar librerías de forma nativa en Linux
COPY package*.json ./
RUN npm install

# Descargar e instalar los binarios exactos de Chromium con sus dependencias
RUN npx playwright install --with-deps chromium

# Copiar el resto del código fuente del proyecto
COPY . .

# Otorgamos permisos estrictos de ejecución a los scripts de automatización
RUN chmod +x /app/borra.sh /app/genera.sh /app/inserta.sh

# 💡 SOLUCIÓN CRON: Copiamos la configuración directamente al archivo crontab del sistema
COPY crontab /etc/crontab

# Aplicamos los permisos requeridos por el demonio de Linux sobre el archivo de tareas
RUN chmod 0644 /etc/crontab && crontab /etc/crontab

# Crear el archivo de log para que cron pueda escribir en él
RUN touch /var/log/cron.log

# 💡 COMANDO DE ARRANQUE FORZADO: Iniciamos el servicio cron de forma nativa en primer plano 
# limpiando variables previas y redirigiendo la salida
CMD ["cron", "-f", "-L", "1"]