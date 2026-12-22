// ==========================================================================
// Funciones compartidas por todos los scripts (login, PostgreSQL, CSV,
// registro de errores). Los datos salen de config.json vía config.js.
// ==========================================================================
const fs = require('fs');
const path = require('path');
const csv = require('fast-csv');
const { Client } = require('pg');
const { chromium } = require('playwright');
const config = require('./config');

// --------------------------------------------------------------------------
// Utilidades de formato
// --------------------------------------------------------------------------
function ahoraAR() {
  return new Date().toLocaleString('es-AR', { timeZone: 'America/Buenos_Aires' });
}

// Texto: mismo criterio que antes (vacío/undefined → null, si no se recorta)
function texto(valor) {
  return valor ? valor.toString().trim() : null;
}

// Deja sólo los dígitos; si no queda ninguno devuelve null (antes podía quedar NaN)
function extraerEntero(valor) {
  if (valor === undefined || valor === null || valor.toString().trim() === '') return null;
  const limpio = valor.toString().replace(/[^0-9]/g, '');
  return limpio ? parseInt(limpio, 10) : null;
}

// Fecha dd/mm/yyyy (con o sin hora) → yyyy-mm-dd
function fechaDMYaISO(fechaStr) {
  if (!fechaStr || fechaStr.trim() === '' || (fechaStr.includes('/') && fechaStr.replace(/[\/\s:]/g, '') === '0000')) return null;
  const partes = fechaStr.trim().split(' ')[0].split(/[\/-]/);
  if (partes.length === 3 && partes[2].length === 4) {
    return `${partes[2]}-${partes[1].padStart(2, '0')}-${partes[0].padStart(2, '0')}`;
  }
  return null;
}

// Fecha que ya viene yyyy-mm-dd: sólo limpia vacíos y 0000-00-00
function fechaISO(fechaStr) {
  if (!fechaStr || fechaStr.trim() === '' || fechaStr.includes('0000-00-00')) return null;
  return fechaStr.trim();
}

// --------------------------------------------------------------------------
// Registro de errores
// --------------------------------------------------------------------------
// Respaldo en archivo (se usa sólo si no se puede escribir en la base)
function guardarErrorLog(mensaje) {
  try {
    const rutaLog = path.resolve(__dirname, config.rutas.logErrores);
    fs.mkdirSync(path.dirname(rutaLog), { recursive: true });
    fs.appendFileSync(rutaLog, `[${ahoraAR()}] ${mensaje}\n`, 'utf8');
  } catch (e) {
    console.error(`No se pudo escribir el log de errores en disco: ${e.message}`);
  }
}

function nuevoClientePg() {
  const pg = config.postgres;
  return new Client({ host: pg.host, port: pg.port, database: pg.database, user: pg.user, password: pg.password });
}

/**
 * Registra un error en la tabla de errores (config.postgres.tablaErrores).
 * Si la base no está disponible lo deja en el archivo de log como respaldo.
 * Además marca el proceso para que termine con código de salida 1.
 *
 * @param {string} proceso  Nombre del proceso (ej. 'AuditoriaMedica-Inserta')
 * @param {string} etapa    login | navegacion | generacion | borrado | descarga | parseo | conexion_bd | insercion
 * @param {Error|string} error
 * @param {object|null} detalle  Datos extra (archivo, fila, registro...). Se guarda como JSON.
 * @param {Client|null} clienteExistente  Conexión ya abierta (fuera de transacción) para reutilizar
 */
async function registrarError(proceso, etapa, error, detalle = null, clienteExistente = null) {
  const mensaje = error && error.message ? error.message : String(error);
  console.error(`❌ [${ahoraAR()}] [${proceso}] [${etapa}] ${mensaje}`);
  process.exitCode = 1;

  let cliente = clienteExistente;
  const conexionPropia = !cliente;
  try {
    if (conexionPropia) {
      cliente = nuevoClientePg();
      await cliente.connect();
    }
    await cliente.query(
      `INSERT INTO ${config.tabla(config.postgres.tablaErrores)} (proceso, etapa, mensaje_error, detalle)
       VALUES ($1, $2, $3, $4)`,
      [proceso, etapa, mensaje, detalle ? JSON.stringify(detalle) : null]
    );
  } catch (e) {
    guardarErrorLog(`[${proceso}] [${etapa}] ${mensaje} | detalle: ${JSON.stringify(detalle)} | (no se pudo registrar en la tabla de errores: ${e.message})`);
  } finally {
    if (conexionPropia && cliente) {
      try { await cliente.end(); } catch (_) { /* ignorar */ }
    }
  }
}

// --------------------------------------------------------------------------
// Navegador y login en SiSalud
// --------------------------------------------------------------------------
async function iniciarNavegador() {
  const browser = await chromium.launch({
    headless: config.navegador.headless, // en config.json poner false para ver la ventana en VS Code
    slowMo: config.navegador.slowMo,
  });
  const context = await browser.newContext();
  const page = await context.newPage();
  return { browser, page };
}

async function loginSiSalud(page) {
  console.log('Navegador iniciado. Yendo a la página de login...');
  const respuesta = await page.goto(config.sisalud.url);

  // Si en vez del formulario de login llega otra página (bloqueo, error, aviso),
  // el error dice cuál fue en lugar de un timeout genérico.
  const campoUsuario = page.locator('#W0026vUSUARIOYLOCATARIO');
  try {
    await campoUsuario.waitFor({ state: 'visible', timeout: 30000 });
  } catch (_) {
    const titulo = await page.title().catch(() => '');
    const textoPagina = ((await page.locator('body').innerText().catch(() => '')) || '').replace(/\s+/g, ' ').slice(0, 300);
    throw new Error(`No apareció el formulario de login. HTTP ${respuesta ? respuesta.status() : 'sin respuesta'} | URL: ${page.url()} | Título: "${titulo}" | Texto: "${textoPagina}"`);
  }

  await campoUsuario.fill(config.sisalud.usuario);
  await page.locator('#W0026vPASS').fill(config.sisalud.password);

  console.log('Credenciales ingresadas. Haciendo clic en iniciar sesión...');
  await page.locator('input[name="W0026BUTTON2"]').click();

  // Esperar a que cargue el Home
  await page.waitForLoadState('networkidle');
}

/**
 * Ante un error, guarda captura de pantalla y HTML de la página en la carpeta
 * de descargas y devuelve datos para el campo "detalle" de la tabla de errores.
 */
async function capturarEvidencia(page, proceso) {
  if (!page || page.isClosed()) return {};
  const evidencia = {};
  try {
    evidencia.url = page.url();
    evidencia.titulo = await page.title();
    const carpeta = path.resolve(__dirname, config.rutas.descargas, 'errores');
    fs.mkdirSync(carpeta, { recursive: true });
    const sello = new Date().toISOString().replace(/[:.]/g, '-');
    const base = path.join(carpeta, `${proceso}_${sello}`);
    await page.screenshot({ path: `${base}.png`, fullPage: true, timeout: 10000 });
    fs.writeFileSync(`${base}.html`, await page.content(), 'utf8');
    evidencia.captura = `${base}.png`;
    evidencia.html = `${base}.html`;
  } catch (e) {
    evidencia.error_captura = e.message;
  }
  return evidencia;
}

// Guarda una descarga de Playwright en la carpeta de descargas y devuelve la ruta
async function guardarDescarga(download) {
  const carpeta = path.resolve(__dirname, config.rutas.descargas);
  fs.mkdirSync(carpeta, { recursive: true });
  const rutaDestino = path.join(carpeta, download.suggestedFilename());
  await download.saveAs(rutaDestino);
  return rutaDestino;
}

// --------------------------------------------------------------------------
// CSV
// --------------------------------------------------------------------------
/**
 * Lee un CSV separado por ';' de forma posicional (cada fila es un array).
 * @param {string} archivoRuta
 * @param {number} skipRows   Filas iniciales a descartar
 * @param {(fila: string[]) => boolean} filtro  Devuelve true si la fila es de datos
 */
function leerCsv(archivoRuta, skipRows, filtro) {
  return new Promise((resolve, reject) => {
    const filas = [];
    fs.createReadStream(archivoRuta)
      .pipe(csv.parse({ delimiter: ';', skipRows, headers: false }))
      .on('data', (fila) => { if (fila && filtro(fila)) filas.push(fila); })
      .on('error', reject)
      .on('end', () => resolve(filas));
  });
}

// --------------------------------------------------------------------------
// Carga en PostgreSQL dentro de una transacción
// --------------------------------------------------------------------------
/**
 * Vacía la tabla e inserta todas las filas en UNA transacción:
 *   BEGIN → TRUNCATE → INSERT de todas las filas → COMMIT
 * Si cualquier fila falla se hace ROLLBACK (la tabla queda con los datos del
 * día anterior) y se registra el error con el detalle de la fila que falló.
 *
 * @returns {Promise<boolean>} true si se confirmó la transacción
 */
async function cargarEnTransaccion({ proceso, tabla, columnas, filas, mapearFila, describirFila, archivo }) {
  const sqlInsert = `INSERT INTO ${tabla} (${columnas.map((c) => `"${c}"`).join(', ')})
                     VALUES (${columnas.map((_, i) => `$${i + 1}`).join(', ')})`;

  const cliente = nuevoClientePg();
  try {
    await cliente.connect();
    console.log(`¡Conectado a PostgreSQL! Destino: ${tabla}`);
  } catch (e) {
    await registrarError(proceso, 'conexion_bd', e, { archivo, tabla });
    return false;
  }

  let indice = -1;
  try {
    await cliente.query('BEGIN');
    console.log(`Transacción iniciada. Vaciando ${tabla} (TRUNCATE)...`);
    await cliente.query(`TRUNCATE TABLE ${tabla}`);

    for (indice = 0; indice < filas.length; indice++) {
      const valores = mapearFila(filas[indice]);
      if (valores.length !== columnas.length) {
        throw new Error(`La fila generó ${valores.length} valores y la tabla espera ${columnas.length}`);
      }
      await cliente.query(sqlInsert, valores);
    }

    await cliente.query('COMMIT');
    console.log(`✅ [${ahoraAR()}] ${proceso}: ${filas.length} registros cargados en ${tabla} (transacción confirmada).`);
    return true;
  } catch (e) {
    try { await cliente.query('ROLLBACK'); } catch (_) { /* la conexión pudo haberse caído */ }
    console.error(`↩️  ROLLBACK: ${tabla} queda con los datos de la carga anterior.`);

    const fila = indice >= 0 && indice < filas.length ? filas[indice] : null;
    await registrarError(proceso, 'insercion', e, {
      archivo,
      tabla,
      fila_numero: indice >= 0 ? indice + 1 : null,   // número de fila de datos (sin encabezados)
      total_filas: filas.length,
      registro: fila && describirFila ? describirFila(fila) : null,
      codigo_pg: e.code || null,                        // código de error de PostgreSQL (ej. 22003 = fuera de rango)
      columna: e.column || null,
    }, cliente);
    return false;
  } finally {
    try { await cliente.end(); } catch (_) { /* ignorar */ }
  }
}

function borrarArchivo(ruta) {
  if (ruta && fs.existsSync(ruta)) {
    fs.unlinkSync(ruta);
    console.log('Archivo CSV temporal eliminado.');
  }
}

module.exports = {
  config,
  ahoraAR,
  texto,
  extraerEntero,
  fechaDMYaISO,
  fechaISO,
  guardarErrorLog,
  registrarError,
  iniciarNavegador,
  loginSiSalud,
  capturarEvidencia,
  guardarDescarga,
  leerCsv,
  cargarEnTransaccion,
  borrarArchivo,
};
