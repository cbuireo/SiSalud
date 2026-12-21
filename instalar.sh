#!/usr/bin/env bash
# ==========================================================================
# Instalador / actualizador de la automatización SiSalud (raw sisalud)
# Ubuntu Server 24.04 LTS
#
# Hace todo solo:
#   1. Instala paquetes base, Docker Engine y el plugin Compose
#   2. Clona el repositorio de GitHub (o lo actualiza si ya existe)
#   3. Crea config.json (preguntando los datos, o copiándolo de un archivo)
#   4. Verifica conectividad con SiSalud y PostgreSQL
#   5. (Opcional) crea la tabla de errores en la base
#   6. Construye la imagen y levanta el contenedor con cron
#
# Uso (en un servidor nuevo):
#   curl -fsSL https://raw.githubusercontent.com/cbuireo/SiSalud/Padron/instalar.sh -o instalar.sh
#   sudo bash instalar.sh
#
# Volver a ejecutarlo = actualizar (git pull + rebuild). config.json no se toca.
#
# Variables opcionales (se pasan así: sudo BRANCH=main bash instalar.sh):
#   REPO_URL             Repositorio          (default https://github.com/cbuireo/SiSalud.git)
#   BRANCH               Rama                 (default Padron)
#   DEST                 Carpeta de instalación (default /opt/sisalud)
#   GITHUB_TOKEN         Token de GitHub (sólo si el repo es privado; no se guarda en disco)
#   CONFIG_ORIGEN        Ruta a un config.json ya armado para copiar (modo no interactivo)
#   CREAR_TABLA_ERRORES  si | no              (default: pregunta; "no" si no hay terminal)
# ==========================================================================
set -Eeuo pipefail

REPO_URL="${REPO_URL:-https://github.com/cbuireo/SiSalud.git}"
BRANCH="${BRANCH:-Padron}"
DEST="${DEST:-/opt/sisalud}"
GITHUB_TOKEN="${GITHUB_TOKEN:-}"
CONFIG_ORIGEN="${CONFIG_ORIGEN:-}"
CREAR_TABLA_ERRORES="${CREAR_TABLA_ERRORES:-}"
CONTENEDOR="ospat_automation_container"

# --------------------------------------------------------------------------
# Utilidades
# --------------------------------------------------------------------------
verde()    { printf '\033[1;32m%s\033[0m\n' "$*"; }
amarillo() { printf '\033[1;33m%s\033[0m\n' "$*"; }
rojo()     { printf '\033[1;31m%s\033[0m\n' "$*" >&2; }
paso()     { echo; verde "==> $*"; }
falla()    { rojo "ERROR: $*"; exit 1; }
trap 'rojo "El instalador se detuvo en la línea $LINENO (comando: $BASH_COMMAND)"' ERR

# ¿Hay una terminal para preguntar? (funciona también con "curl ... | sudo bash")
HAY_TTY=no
if [[ -r /dev/tty ]] && { : < /dev/tty; } 2>/dev/null; then HAY_TTY=si; fi

preguntar() {   # preguntar "Texto" "default" [secreto]
  local texto="$1" def="${2:-}" secreto="${3:-}" resp
  if [[ "$secreto" == "secreto" ]]; then
    read -r -s -p "$texto${def:+ [dejar vacío = mantener]}: " resp < /dev/tty; echo > /dev/tty
  else
    read -r -p "$texto${def:+ [$def]}: " resp < /dev/tty
  fi
  printf '%s' "${resp:-$def}"
}

git_con_token() {   # git autenticado sin guardar el token en .git/config
  if [[ -n "$GITHUB_TOKEN" ]]; then
    local basic
    basic=$(printf 'x-access-token:%s' "$GITHUB_TOKEN" | base64 -w0)
    git -c http.extraHeader="Authorization: Basic $basic" "$@"
  else
    git "$@"
  fi
}

# --------------------------------------------------------------------------
# 0. Controles previos
# --------------------------------------------------------------------------
paso "Controles previos"
[[ $EUID -eq 0 ]] || falla "Ejecutar con sudo: sudo bash instalar.sh"
# shellcheck disable=SC1091
. /etc/os-release
if [[ "${ID:-}" != "ubuntu" ]]; then falla "Este instalador es para Ubuntu (detectado: ${PRETTY_NAME:-desconocido})"; fi
if [[ "${VERSION_ID:-}" != "24.04" ]]; then amarillo "Aviso: pensado para Ubuntu 24.04, detectado ${VERSION_ID:-?}. Continúo igual."; fi
echo "Repositorio: $REPO_URL (rama $BRANCH) → $DEST"

# --------------------------------------------------------------------------
# 1. Paquetes base y Docker
# --------------------------------------------------------------------------
paso "Paquetes base"
export DEBIAN_FRONTEND=noninteractive
apt-get update -qq
apt-get install -y -qq ca-certificates curl git gnupg python3 postgresql-client > /dev/null

paso "Docker Engine + Compose"
if command -v docker > /dev/null && docker compose version > /dev/null 2>&1; then
  echo "Docker ya instalado: $(docker --version)"
else
  install -m 0755 -d /etc/apt/keyrings
  curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
  chmod a+r /etc/apt/keyrings/docker.asc
  echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/ubuntu ${VERSION_CODENAME} stable" \
    > /etc/apt/sources.list.d/docker.list
  apt-get update -qq
  apt-get install -y -qq docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin > /dev/null
  echo "Instalado: $(docker --version)"
fi
systemctl enable --now docker > /dev/null
# Permitir usar docker sin sudo al usuario que llamó al instalador
if [[ -n "${SUDO_USER:-}" && "$SUDO_USER" != "root" ]]; then
  usermod -aG docker "$SUDO_USER" || true
fi

# --------------------------------------------------------------------------
# 2. Código desde GitHub
# --------------------------------------------------------------------------
paso "Código fuente"
if [[ -d "$DEST/.git" ]]; then
  echo "Ya existe $DEST: actualizando..."
  git config --global --add safe.directory "$DEST" 2>/dev/null || true
  if [[ -n "$(git -C "$DEST" status --porcelain --untracked-files=no)" ]]; then
    amarillo "Hay archivos modificados a mano en $DEST:"
    git -C "$DEST" status --short --untracked-files=no
    falla "Resolvelos (git -C $DEST stash / checkout) y volvé a ejecutar. config.json no cuenta, está en .gitignore."
  fi
  git_con_token -C "$DEST" fetch --quiet origin "$BRANCH"
  git -C "$DEST" checkout --quiet "$BRANCH"
  git_con_token -C "$DEST" pull --quiet --ff-only origin "$BRANCH"
else
  mkdir -p "$(dirname "$DEST")"
  git_con_token clone --quiet --branch "$BRANCH" "$REPO_URL" "$DEST" \
    || falla "No se pudo clonar. Si el repo es privado: sudo GITHUB_TOKEN=<token de solo lectura> bash instalar.sh"
fi
echo "Versión: $(git -C "$DEST" log -1 --format='%h %ad %s' --date=short)"
cd "$DEST"

for f in docker-compose.yml config.example.json crontab borra.sh genera.sh inserta.sh comun.js config.js; do
  [[ -f "$f" ]] || falla "Falta $f en el repositorio (¿se subieron los últimos cambios a la rama $BRANCH?)"
done

# --------------------------------------------------------------------------
# 3. config.json
# --------------------------------------------------------------------------
paso "Configuración (config.json)"
[[ -d config.json ]] && rmdir config.json 2>/dev/null   # restos de un 'up' sin el archivo
if [[ -f config.json ]]; then
  echo "config.json ya existe: se mantiene."
elif [[ -n "$CONFIG_ORIGEN" ]]; then
  [[ -f "$CONFIG_ORIGEN" ]] || falla "CONFIG_ORIGEN=$CONFIG_ORIGEN no existe"
  cp "$CONFIG_ORIGEN" config.json
  echo "Copiado desde $CONFIG_ORIGEN"
elif [[ "$HAY_TTY" == "si" ]]; then
  echo "Completá los datos (Enter = valor sugerido):"
  SIS_URL=$(preguntar "URL de SiSalud" "https://login.sisaludevo1.com.ar/sisaludevo/servlet/sisalud")
  SIS_USR=$(preguntar "Usuario SiSalud (USUARIO@LOCATARIO)" "")
  SIS_PWD=$(preguntar "Clave SiSalud" "" secreto)
  PG_HOST=$(preguntar "Servidor PostgreSQL" "10.100.52.10")
  PG_PORT=$(preguntar "Puerto PostgreSQL" "5432")
  PG_DB=$(preguntar "Base de datos" "ospatdb")
  PG_USR=$(preguntar "Usuario PostgreSQL" "ospatadmin")
  PG_PWD=$(preguntar "Clave PostgreSQL" "" secreto)
  PG_ESQ=$(preguntar "Esquema destino" "raw_sisalud_dev")
  SIS_URL="$SIS_URL" SIS_USR="$SIS_USR" SIS_PWD="$SIS_PWD" PG_HOST="$PG_HOST" PG_PORT="$PG_PORT" \
  PG_DB="$PG_DB" PG_USR="$PG_USR" PG_PWD="$PG_PWD" PG_ESQ="$PG_ESQ" python3 - <<'PY'
import json, os
c = json.load(open('config.example.json', encoding='utf-8-sig'))
e = os.environ
c['_comentario'] = 'Configuración central de la automatización SiSalud. NO subir a git.'
c['sisalud'].update(url=e['SIS_URL'], usuario=e['SIS_USR'], password=e['SIS_PWD'])
c['postgres'].update(host=e['PG_HOST'], port=int(e['PG_PORT']), database=e['PG_DB'],
                     user=e['PG_USR'], password=e['PG_PWD'], esquema=e['PG_ESQ'])
json.dump(c, open('config.json', 'w', encoding='utf-8'), indent=2, ensure_ascii=False)
PY
  echo "config.json creado."
else
  falla "No existe $DEST/config.json y no hay terminal para preguntar. Copialo ahí o usá CONFIG_ORIGEN=/ruta/config.json"
fi
chmod 600 config.json
mkdir -p descargas_locales

# Datos de config.json para los pasos siguientes
eval "$(python3 - <<'PY'
import json, shlex
c = json.load(open('config.json', encoding='utf-8-sig'))
pg = c['postgres']
for k, v in {'CFG_URL': c['sisalud']['url'], 'CFG_PGHOST': pg['host'], 'CFG_PGPORT': pg.get('port', 5432),
             'CFG_PGDB': pg['database'], 'CFG_PGUSER': pg['user'], 'CFG_PGPASS': pg['password'],
             'CFG_ESQ': pg['esquema'], 'CFG_TERR': pg.get('tablaErrores', 'errores_proceso')}.items():
    print(f'{k}={shlex.quote(str(v))}')
PY
)"

# --------------------------------------------------------------------------
# 4. Conectividad
# --------------------------------------------------------------------------
paso "Conectividad"
if curl -sS -o /dev/null -m 20 "$CFG_URL"; then
  echo "SiSalud: OK"
else
  amarillo "SiSalud no responde desde este servidor ($CFG_URL). Revisar firewall/proxy."
fi
BASE_OK=no
if pg_isready -q -h "$CFG_PGHOST" -p "$CFG_PGPORT" -t 10; then
  if PGPASSWORD="$CFG_PGPASS" psql -h "$CFG_PGHOST" -p "$CFG_PGPORT" -U "$CFG_PGUSER" -d "$CFG_PGDB" -tAc "select 1" > /dev/null 2>&1; then
    echo "PostgreSQL: OK (login correcto)"; BASE_OK=si
  else
    amarillo "PostgreSQL responde pero el usuario/clave/base de config.json no son válidos."
  fi
else
  amarillo "PostgreSQL $CFG_PGHOST:$CFG_PGPORT no responde desde este servidor."
fi

# --------------------------------------------------------------------------
# 5. Tabla de errores (opcional)
# --------------------------------------------------------------------------
if [[ -z "$CREAR_TABLA_ERRORES" ]]; then
  if [[ "$HAY_TTY" == "si" && "$BASE_OK" == "si" ]]; then
    CREAR_TABLA_ERRORES=$(preguntar "¿Crear (si no existe) la tabla ${CFG_ESQ}.${CFG_TERR}? si/no" "si")
  else
    CREAR_TABLA_ERRORES=no
  fi
fi
if [[ "$CREAR_TABLA_ERRORES" == "si" ]]; then
  paso "Tabla de errores"
  [[ "$BASE_OK" == "si" ]] || falla "No hay conexión a la base para crear la tabla de errores"
  sed -e "s/raw_sisalud_dev\.errores_proceso/${CFG_ESQ}.${CFG_TERR}/g" \
      -e "s/raw_sisalud_dev\./${CFG_ESQ}./g" \
      -e "s/ix_errores_proceso/ix_${CFG_TERR}/g" sql/01_crear_tabla_errores.sql \
    | PGPASSWORD="$CFG_PGPASS" psql -q -v ON_ERROR_STOP=1 -h "$CFG_PGHOST" -p "$CFG_PGPORT" -U "$CFG_PGUSER" -d "$CFG_PGDB"
  echo "Tabla ${CFG_ESQ}.${CFG_TERR} lista."
fi
unset CFG_PGPASS

# --------------------------------------------------------------------------
# 6. Construir y levantar
# --------------------------------------------------------------------------
paso "Construyendo la imagen (la primera vez tarda varios minutos)"
docker compose build --pull
paso "Levantando el contenedor"
docker compose up -d --remove-orphans

paso "Verificaciones"
sleep 3
docker compose ps
echo "Hora del contenedor: $(docker exec "$CONTENEDOR" date)"
docker exec "$CONTENEDOR" node -e "require('/app/config'); console.log('config.json: OK')"
docker exec "$CONTENEDOR" node -e "require('playwright').chromium.launch().then(b=>{console.log('Chromium: OK');return b.close()})"
echo "Tareas programadas:"
docker exec "$CONTENEDOR" crontab -l | grep -v '^\s*#' | grep -v '^\s*$'

paso "Listo"
cat <<EOF
Instalado en $DEST (rama $BRANCH).

  Ver logs en vivo:        docker logs -f $CONTENEDOR
  Correr un paso a mano:   docker exec $CONTENEDOR bash /app/borra.sh   (genera.sh / inserta.sh)
  Cambiar credenciales:    sudo nano $DEST/config.json && cd $DEST && docker compose restart
  Actualizar desde GitHub: sudo bash $DEST/instalar.sh
EOF
