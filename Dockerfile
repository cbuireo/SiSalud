# Imagen base oficial de Playwright (Ubuntu 24.04 "noble" con Node.js)
FROM mcr.microsoft.com/playwright:v1.49.0-noble

ENV DEBIAN_FRONTEND=noninteractive \
    TZ=America/Argentina/Buenos_Aires \
    PLAYWRIGHT_BROWSERS_PATH=/ms-playwright

# Cron, cliente de Postgres (para diagnóstico) y zona horaria
RUN apt-get update \
 && apt-get install -y --no-install-recommends cron postgresql-client tzdata \
 && ln -snf /usr/share/zoneinfo/America/Argentina/Buenos_Aires /etc/localtime && echo America/Argentina/Buenos_Aires > /etc/timezone \
 && rm -rf /var/lib/apt/lists/*

WORKDIR /app

# Dependencias exactas del package-lock.json (playwright 1.63.0, pg, fast-csv)
COPY package*.json ./
RUN npm ci --omit=dev

# Chromium de la MISMA versión que la librería instalada (la imagen trae la de 1.49)
RUN npx playwright install --with-deps chromium

# Código fuente (node_modules, .git y descargas quedan afuera por .dockerignore)
COPY . .

RUN chmod +x /app/borra.sh /app/genera.sh /app/inserta.sh \
 && crontab /app/crontab \
 && touch /var/log/cron.log

# Cron en segundo plano y el log a la salida estándar para verlo con "docker logs"
CMD ["bash", "-c", "cron && exec tail -n 0 -F /var/log/cron.log"]
