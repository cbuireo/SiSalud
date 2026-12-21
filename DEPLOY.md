# Deploy en entorno de pruebas (Ubuntu) — Automatización SiSalud

Probado sobre Ubuntu Server 22.04 / 24.04 con Docker Engine + plugin Compose v2.
El contenedor corre `cron`: 21:00 `borra.sh`, 21:30 `genera.sh`, 22:00 `inserta.sh`.

> ⚠️ **Antes de empezar: el entorno de pruebas comparte recursos con producción.**
> - Usa **la misma cuenta de SiSalud**: `borra.sh` elimina los informes de la web y `genera.sh` crea otros. Si prueba y producción corren a la misma hora, se pisan. Probá fuera de 21:00–22:30 o pausá el contenedor productivo (`docker stop ospat_automation_container` en ese servidor).
> - Si `config.json` apunta al mismo esquema (`raw_sisalud_dev`), la prueba **reemplaza las tablas** (TRUNCATE + INSERT). Para aislarla usá un esquema de prueba (paso 4).

---

## 0. Instalación automática (recomendada)

`instalar.sh` hace los pasos 2 a 6 solo en un Ubuntu Server 24.04: instala Docker, clona el repo, arma `config.json` (preguntando los datos), verifica conexión con SiSalud y PostgreSQL, crea la tabla de errores si se le indica, construye y levanta el contenedor.

```bash
curl -fsSL https://raw.githubusercontent.com/cbuireo/SiSalud/Padron/instalar.sh -o instalar.sh
sudo bash instalar.sh
```

- **Repo privado:** el `curl` de arriba no funciona sin autenticación. Usar un token de GitHub de sólo lectura (fine-grained, permiso *Contents: Read* sobre el repo):
  ```bash
  curl -fsSL -H "Authorization: Bearer <TOKEN>" https://raw.githubusercontent.com/cbuireo/SiSalud/Padron/instalar.sh -o instalar.sh
  sudo GITHUB_TOKEN=<TOKEN> bash instalar.sh
  ```
  El token se usa sólo durante la ejecución; no queda guardado en `.git/config`.
- **Sin preguntas (automatizado):** `sudo CONFIG_ORIGEN=/root/config.json CREAR_TABLA_ERRORES=si bash instalar.sh`
- **Otra rama o carpeta:** `sudo BRANCH=main DEST=/srv/sisalud bash instalar.sh`
- **Actualizar:** `sudo bash /opt/sisalud/instalar.sh` (hace `git pull` y reconstruye; `config.json` no se toca).

Los pasos 1 a 10 de abajo son el detalle manual de lo mismo, por si hay que hacer algo a mano.

## 1. Requisitos de red del servidor

| Destino | Puerto | Para qué |
|---|---|---|
| `login.sisaludevo1.com.ar` | 443 | Sitio de SiSalud |
| `10.100.52.10` (ospatdb) | 5432 | PostgreSQL |
| `mcr.microsoft.com`, `*.data.mcr.microsoft.com` | 443 | Imagen base de Playwright (sólo al construir) |
| `registry.npmjs.org` | 443 | Paquetes npm (sólo al construir) |
| `cdn.playwright.dev`, `playwright.download.prss.microsoft.com` | 443 | Descarga de Chromium (sólo al construir) |
| `archive.ubuntu.com`, `security.ubuntu.com` | 80/443 | apt (sólo al construir) |

Si hay proxy corporativo, configurarlo para Docker (`/etc/systemd/system/docker.service.d/http-proxy.conf`) y como `build args`.

## 2. Instalar Docker

```bash
sudo apt-get update
sudo apt-get install -y ca-certificates curl gnupg
sudo install -m 0755 -d /etc/apt/keyrings
curl -fsSL https://download.docker.com/linux/ubuntu/gpg | sudo gpg --dearmor -o /etc/apt/keyrings/docker.gpg
sudo chmod a+r /etc/apt/keyrings/docker.gpg
echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.gpg] \
https://download.docker.com/linux/ubuntu $(. /etc/os-release && echo $VERSION_CODENAME) stable" \
 | sudo tee /etc/apt/sources.list.d/docker.list > /dev/null
sudo apt-get update
sudo apt-get install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
sudo usermod -aG docker $USER     # cerrar sesión y volver a entrar
docker version && docker compose version
```

## 3. Copiar el proyecto

Opción A — desde git (primero hay que commitear y pushear los cambios de la rama `Padron`):
```bash
sudo mkdir -p /opt/sisalud && sudo chown $USER: /opt/sisalud
git clone -b Padron https://github.com/cbuireo/SiSalud.git /opt/sisalud
```

Opción B — copiando la carpeta (por ejemplo desde la PC con el share `Z:`):
```bash
rsync -av --exclude node_modules --exclude .git --exclude descargas_locales \
  usuario@pc:/ruta/SiSaludInformesAuditoriaMedica/ /opt/sisalud/
```

`config.json` **no está en git**: copiarlo aparte o crearlo desde la plantilla:
```bash
cd /opt/sisalud
cp config.example.json config.json     # si no lo copiaste
nano config.json                       # URL, usuario/clave SiSalud, datos de PostgreSQL
chmod 600 config.json
mkdir -p descargas_locales
```

> El volumen `./config.json:/app/config.json:ro` **requiere que el archivo exista** antes de `docker compose up`; si no, Docker crea una carpeta con ese nombre y el proceso falla.

## 4. Preparar la base de datos

Verificar conectividad desde el servidor:
```bash
sudo apt-get install -y postgresql-client
pg_isready -h 10.100.52.10 -p 5432
psql -h 10.100.52.10 -U ospatadmin -d ospatdb -c "select version();"
```

**(Recomendado para pruebas) esquema aislado** con la misma estructura de tablas:
```sql
CREATE SCHEMA IF NOT EXISTS raw_sisalud_test;
CREATE TABLE IF NOT EXISTS raw_sisalud_test.auditoria_medica (LIKE raw_sisalud_dev.auditoria_medica INCLUDING ALL);
CREATE TABLE IF NOT EXISTS raw_sisalud_test.padron           (LIKE raw_sisalud_dev.padron           INCLUDING ALL);
CREATE TABLE IF NOT EXISTS raw_sisalud_test.padron_inactivos (LIKE raw_sisalud_dev.padron_inactivos INCLUDING ALL);
```
y en `config.json` poner `"esquema": "raw_sisalud_test"`.

Crear la tabla de errores en el esquema que se use:
```bash
# esquema de producción/desarrollo
psql -h 10.100.52.10 -U ospatadmin -d ospatdb -f sql/01_crear_tabla_errores.sql
# o, para el esquema de prueba
sed 's/raw_sisalud_dev\./raw_sisalud_test./g' sql/01_crear_tabla_errores.sql \
 | psql -h 10.100.52.10 -U ospatadmin -d ospatdb
```

## 5. Construir y levantar

```bash
cd /opt/sisalud
docker compose build --no-cache
docker compose up -d
docker compose ps                      # STATUS: Up
docker logs -f ospat_automation_container   # salida de cron.log en vivo (Ctrl+C para salir)
```

## 6. Verificaciones dentro del contenedor

```bash
C=ospat_automation_container
docker exec $C date                                    # hora Argentina (-03)
docker exec $C crontab -l                              # las 3 tareas
docker exec $C node -e "require('/app/config'); console.log('config OK')"
docker exec $C node -e "require('playwright').chromium.launch().then(b=>{console.log('chromium OK');return b.close()})"
docker exec $C bash -c 'pg_isready -h 10.100.52.10 -p 5432'
docker exec $C node -e "fetch(require('/app/config').sisalud.url).then(r=>console.log('SiSalud HTTP', r.status))"
```

## 7. Prueba manual de los tres pasos

La salida de cada script va a `/var/log/cron.log`, que se ve con `docker logs -f` (dejarlo abierto en otra terminal).

```bash
docker exec $C bash /app/borra.sh       # elimina los informes en SiSalud
docker exec $C bash /app/genera.sh      # pide los informes nuevos
# esperar a que SiSalud termine de generarlos (verlo en la web: Auditoría Médica → Informes / Afiliados → Comunicación)
docker exec $C bash /app/inserta.sh     # descarga y carga en PostgreSQL
```

Resultado en la base:
```sql
SELECT count(*) FROM raw_sisalud_test.auditoria_medica;     -- o raw_sisalud_dev
SELECT count(*) FROM raw_sisalud_test.padron;
SELECT count(*) FROM raw_sisalud_test.padron_inactivos;
SELECT fecha_hora, proceso, etapa, mensaje_error, detalle
  FROM raw_sisalud_test.errores_proceso ORDER BY fecha_hora DESC LIMIT 20;
```
Respaldo si la base no respondió: `descargas_locales/errores.txt` en el host.

## 8. Probar que cron dispara solo (opcional)

```bash
C=ospat_automation_container
H=$(docker exec $C date -d '+5 min' +%H); M=$(docker exec $C date -d '+5 min' +%M)   # hora del contenedor
cat > /tmp/crontab.test <<EOF
SHELL=/bin/bash
PATH=/usr/local/sbin:/usr/local/bin:/sbin:/bin:/usr/sbin:/usr/bin
TZ=America/Argentina/Buenos_Aires
$M $H * * * /bin/bash /app/borra.sh >> /var/log/cron.log 2>&1

EOF
docker cp /tmp/crontab.test $C:/tmp/crontab.test
docker exec $C crontab /tmp/crontab.test
# ...a los 5 minutos aparece "Iniciando BORRADO desde CRON" en docker logs...
docker exec $C crontab /app/crontab    # volver al horario normal (o docker compose restart)
```

## 9. Operación diaria

| Tarea | Comando |
|---|---|
| Ver logs | `docker logs --since 24h ospat_automation_container` |
| Cambiar credenciales / base | Editar `config.json` y `docker compose restart` |
| Actualizar código | `git pull` (o rsync) y `docker compose up -d --build` |
| Correr un script a mano | `docker exec ospat_automation_container node /app/AutoPadron.js` |
| Ver procesos colgados | `docker exec ospat_automation_container ps aux \| grep node` |
| Bajar todo | `docker compose down` |

> Cada script lee `config.json` al arrancar, así que un cambio aplica en la próxima corrida. Se recomienda igual `docker compose restart`: algunos editores (vim, nano con backup) reemplazan el archivo y el montaje de un archivo único sigue viendo la versión vieja.

## 10. Problemas frecuentes

| Síntoma en el log | Causa probable |
|---|---|
| `Cannot find module '/app/...'` | `inserta.sh`/`genera.sh`/`borra.sh` llaman a un archivo que no existe |
| `Executable doesn't exist at /ms-playwright/...` | Versión de Chromium distinta a la de la librería; reconstruir con `--no-cache` |
| `[CONFIG] No se encontró el archivo de configuración` / `EISDIR` | Falta `config.json` en el host al levantar el contenedor |
| `Timeout ... waiting for locator(...)` en `login`/`navegacion` | Cambió el sitio de SiSalud o no hay salida a internet |
| `Timeout ... waiting for event "download"` | El informe todavía no estaba generado a las 22:00 |
| `connect ETIMEDOUT 10.100.52.10:5432` | Firewall / ruta hacia la base |
| `permission denied for table ...` | El usuario de `config.json` no tiene permisos en el esquema |
| Error en `errores_proceso` con `etapa = insercion` | Mirar `detalle->'registro'` y `detalle->>'codigo_pg'` para la fila que hizo fallar la carga |
