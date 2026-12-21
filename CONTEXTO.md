# Contexto del proyecto: SiSaludInformesAuditoriaMedica ("raw sisalud")

> Archivo de contexto para Claude / el equipo. Generado el 21/12/2026 a partir del código en
> `Z:\SiSaludInformesAuditoriaMedica` (rama git `Padron`, remoto `Sisalud` → github.com/cbuireo/SiSalud).
> **No contiene credenciales** a propósito. Actualizado el 21/12/2026 con la refactorización (config central + transacciones + tabla de errores).

## 1. Qué es

Automatización con **Node.js + Playwright (Chromium headless)** que entra al sistema web **SiSalud Evo**
(`https://login.sisaludevo1.com.ar/sisaludevo/servlet/sisalud`, aplicación GeneXus), genera tres informes,
los descarga como CSV (separador `;`) y los carga en **PostgreSQL** (`ospatdb` en `10.100.52.10:5432`,
esquema `raw_sisalud_dev`). Corre dentro de un contenedor Docker con `cron`.

| Informe | Tabla destino | Menú en SiSalud | Tipo de generación |
|---|---|---|---|
| Auditoría Médica (autorizaciones) | `raw_sisalud_dev.auditoria_medica` (30 cols) | Auditoría Médica → Informes (`InformeAuditoriaMedica`) | Rango de fechas: desde **13/04/2026 fijo** hasta hoy |
| Padrón de afiliados activos | `raw_sisalud_dev.padron` (36 cols) | Afiliados → Comunicación (tipo `PA`) | Período `YYYYMM` del mes actual |
| Padrón de afiliados inactivos | `raw_sisalud_dev.padron_inactivos` (35 cols) | Afiliados → Comunicación (tipo `X1`) | Período `YYYYMM` del mes actual |

## 2. Flujo diario (crontab, TZ America/Argentina/Buenos_Aires)

| Hora | Script | Qué hace |
|---|---|---|
| 21:00 | `borra.sh` | Borra en la web los informes generados el día anterior (grilla de GeneXus) |
| 21:30 | `genera.sh` | Pide a SiSalud que genere los informes nuevos (proceso asíncrono del lado del servidor) |
| 22:00 | `inserta.sh` | Descarga el CSV de la fila 1 de cada grilla, `TRUNCATE` de la tabla e `INSERT` fila por fila |

Todo loguea a `/var/log/cron.log`; los errores por fila van a `/app/errores.txt` (dentro del contenedor).

## 3. Archivos

| Archivo | Rol |
|---|---|
| `AutoAuditoriaMedicaBorra.js` / `AutoPadronBorra.js` / `AutoPadronBorraInactivos.js` | Login → menú → loop que hace clic en el botón "eliminar" de la fila 1 aceptando el `confirm()` hasta que la grilla queda vacía |
| `AutoAuditoriaMedicaGenera.js` / `AutoPadronGenera.js` / `AutoPadronGeneraInactivos.js` | Login → menú → botón "Generar/Insertar" → completa el popup/iframe (`#gxp0_ifrm`) con fechas o período → Confirmar |
| `AutoAuditoriaMedica.js` / `AutoPadron.js` / `AutoPadronInactivos.js` | Login → menú → descarga CSV de la fila 1 → `procesarCsvPostgres()` (parseo posicional con fast-csv + TRUNCATE + INSERT parametrizado) |
| `config.json` | **Único lugar** con URL de SiSalud, usuario/clave web, servidor/base/usuario/clave de PostgreSQL, esquema, tabla de errores, timeouts y fecha desde de auditoría. No se sube a git. |
| `config.example.json` | Plantilla sin claves de `config.json` |
| `config.js` | Lee y valida `config.json` (o el que indique la variable `SISALUD_CONFIG`) y aplica valores por defecto |
| `comun.js` | Funciones compartidas: navegador, login, guardar descarga, leer CSV, `cargarEnTransaccion()`, `registrarError()` |
| `sql/01_crear_tabla_errores.sql` | DDL de `raw_sisalud_dev.errores_proceso` + consultas útiles + depuración a 60 días |
| `Automatizacion.js` | **Legado**: versión anterior que cargaba autorizaciones del día anterior a SQL Server (`metricas`, tabla `sisalud_Autorizaciones`, librería `mssql` que ya no está en package.json). No se usa en cron. |
| `borra.sh`, `genera.sh`, `inserta.sh` | Wrappers que llama cron |
| `crontab` | Programación (se copia a `/etc/crontab` y se instala con `crontab`) |
| `Dockerfile` | Imagen `mcr.microsoft.com/playwright:v1.49.0-noble` + cron + postgresql-client |
| `docker-compose.yml` | Servicio `ospat_playwright_cron` / contenedor `ospat_automation_container`, volumen `./descargas_locales:/app/descargas` |
| `package.json` | `playwright ^1.63`, `pg ^8.23`, `fast-csv ^5` |

### Selectores clave (GeneXus, frágiles ante cambios del sitio)
- Login: `#W0026vUSUARIOYLOCATARIO`, `#W0026vPASS`, `input[name="W0026BUTTON2"]`
- Menú Auditoría: `a[href="./wwautorizacion"]`; Informes por XPath absoluto (`.../tr[15]`)
- Menú Afiliados: `a[href="./wwafiliado"]`; Comunicación por XPath absoluto (`.../tr[7]/td[2]`)
- Auditoría: generar `W0036IMAGE1`, descargar `W0036W0010vDESCARGARINFORME_0001`, borrar `W0036W0010vELIMINARINFORME_0001`
- Padrón: generar `INSERT`, buscar `SEARCHBUTTON`, descargar `vDOWNLOAD_0001`, borrar `vDELETE_0001`
- Popup de generación: `#gxp0_ifrm`; campos `#vFECHADESDE`, `#vFECHAHASTA`, `#vTIPOPROCESO`, `#vPERIODO`

### Formato CSV
- Auditoría: 3 filas de encabezado (`skipRows: 3`), se descartan filas con ≤10 columnas o "Cantidad Registros". Fechas `dd/mm/yyyy` → `yyyy-mm-dd`.
- Padrón: 1 fila informativa (`skipRows: 1`), se descarta la fila "Origen" y la de totales. Fechas ya vienen `yyyy-mm-dd`.

## 4. Carga en transacción y tabla de errores (desde 21/12/2026)

- Cada script de inserción hace `BEGIN → TRUNCATE → INSERT de todas las filas → COMMIT`.
  Si **una** fila falla: `ROLLBACK` (la tabla conserva la carga anterior), se registra el error y el CSV queda en `descargas/` para revisarlo.
  Si el CSV no trae filas no se toca la tabla.
- Todos los scripts (borra/genera/inserta) registran sus errores con `registrarError(proceso, etapa, error, detalle)` en
  `raw_sisalud_dev.errores_proceso`: `id`, `fecha_hora`, `proceso`, `etapa`, `mensaje_error`, `detalle` (jsonb: archivo, tabla,
  fila_numero, total_filas, registro identificatorio, codigo_pg, columna). Si la base no responde, respaldo en `descargas/errores.txt`.
- Nombres de proceso: `AuditoriaMedica-Borra|Genera|Inserta`, `Padron-Borra|Genera|Inserta`, `PadronInactivos-Borra|Genera|Inserta`.
- Los scripts terminan con exit code 1 si hubo error.
- La descarga espera como máximo `timeouts.descargaMs` (10 min); el borrado corta a los `limites.maxBorradosPorCorrida` (200).

## 5. Problemas detectados (revisión 21/12/2026)

> Estado: 1 ✅ corregido (inserta.sh ahora llama a AutoAuditoriaMedica.js / AutoPadron.js / AutoPadronInactivos.js; confirmado por cron.log del 20/12 con MODULE_NOT_FOUND).
> 2 ✅ timeout configurable. 4 ✅ transacción. 5 ⚠️ credenciales movidas a config.json, pero siguen en el historial de GitHub y en `Automatizacion.js` (legado): rotarlas.
> 6 ✅ tabla de errores. 8 ✅ el CSV sólo se borra si entró todo. 9 ✅ tope de borrados. 10 ✅ exit code. Además se corrigió en padrón inactivos el tipo de `cuit_titular`, `tipo_relacion_laboral` (quedaba NaN) y la limpieza de `fecha_inicio_prestaciones`.
> 11, 12, 13 ✅ (21/12): compose con Dockerfile en línea corregido e idéntico a `Dockerfile`, `npm ci` + Chromium de Playwright 1.63, crontab instalado sólo con `crontab`, `.dockerignore`, `config.json` montado como volumen, `docker logs` muestra cron.log. Pasos de despliegue en `DEPLOY.md`.
> Pendientes: 3 (rango creciente de auditoría), 7 (decimales "1,00"→100), 14.

### Críticos
1. **`inserta.sh` llama a scripts que no existen**: `AutoAuditoriaMedicaInserta.js`, `AutoPadronInserta.js`,
   `AutoPadronInsertaInactivos.js`. Nunca estuvieron en el repo (los de carga se llaman `AutoAuditoriaMedica.js`,
   `AutoPadron.js`, `AutoPadronInactivos.js`). Se modificó en el último commit (rebase). Si el contenedor se
   construyó con esta versión, no se inserta nada.
2. **Descarga que puede colgarse para siempre**: `page.waitForEvent('download', { timeout: 0 })`. Si la fila 1
   todavía no tiene el archivo listo, el proceso de Node queda colgado indefinidamente (y se acumulan procesos día a día).
3. **Ventana de 30 min entre generar y descargar con un rango que crece todos los días**: el informe de
   auditoría va desde el 13/04/2026 fijo hasta hoy (~8 meses). Si SiSalud tarda más de 30 min en generarlo,
   a las 22:00 no hay archivo. El padrón es de un solo mes, por eso es más rápido y no falla.
4. **TRUNCATE sin transacción**: si todos los INSERT fallan la tabla queda vacía hasta el día siguiente.
5. **Credenciales en el código fuente** (SiSalud, PostgreSQL y SQL Server en `Automatizacion.js`) y subidas a GitHub.

### Importantes
6. Errores por fila de auditoría sólo van a `errores.txt` (no a la consola/cron.log), y `errores.txt` no está en el volumen montado → se pierde al recrear el contenedor.
7. `extraerEntero` elimina todo lo que no sea dígito: `"1,00"` → `100` en cantidades; números de afiliado de 11 dígitos desbordan si la columna es `integer`.
8. `AutoAuditoriaMedica.js` borra el CSV si al menos 1 fila entró (el padrón sólo si entraron todas): se pierde la evidencia de cargas parciales.
9. Loop de borrado sin límite: si el clic en eliminar no borra (fila en proceso, error del sitio), queda en loop infinito.
10. Los scripts siempre terminan con exit code 0 aunque fallen; no hay alerta.
11. `docker-compose.yml` tiene `dockerfile_inline` con `FROM ://microsoft.com` (inválido) y sin `npx playwright install`; el `Dockerfile` sí está bien.
12. `crontab` copiado a `/etc/crontab` no tiene columna de usuario (el formato de sistema la requiere); funciona sólo por el `crontab /etc/crontab` posterior.
13. Imagen base Playwright 1.49 vs librería ^1.63 (se compensa con `npx playwright install`, pero conviene alinear).
14. Código triplicado (login, navegación, parseo): cualquier cambio del sitio hay que hacerlo en 9 archivos.

## 6. Comandos útiles de diagnóstico
```bash
docker exec ospat_automation_container ls -la /app            # ¿existen los *Inserta.js?
docker exec ospat_automation_container tail -n 300 /var/log/cron.log
docker exec ospat_automation_container cat /app/errores.txt
docker exec ospat_automation_container ps aux | grep node     # procesos colgados de días anteriores
docker exec -it ospat_automation_container node /app/AutoAuditoriaMedica.js   # corrida manual
```
```sql
SELECT fecha_hora, proceso, etapa, mensaje_error, detalle FROM raw_sisalud_dev.errores_proceso ORDER BY fecha_hora DESC LIMIT 20;
SELECT count(*), max(fecha_carga) FROM raw_sisalud_dev.auditoria_medica;
SELECT column_name, data_type FROM information_schema.columns
 WHERE table_schema='raw_sisalud_dev' AND table_name='auditoria_medica' ORDER BY ordinal_position;
```

## 7. Convenciones
- Comentarios y logs en español, con emojis en los .sh.
- Desarrollo en VS Code; se prueba con `headless: false` antes de pasar a headless en el contenedor.
- Columna `_fila_origen` siempre = 1.
