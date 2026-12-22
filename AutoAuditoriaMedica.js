// ==========================================================================
// AUDITORÍA MÉDICA - INSERCIÓN
// Descarga el informe de Auditoría Médica (autorizaciones) generado en SiSalud
// y lo carga en <esquema>.auditoria_medica dentro de una transacción.
// ==========================================================================
const {
  config, texto, extraerEntero, fechaDMYaISO, registrarError, iniciarNavegador,
  loginSiSalud, capturarEvidencia, guardarDescarga, leerCsv, cargarEnTransaccion, borrarArchivo,
} = require('./comun');

const PROCESO = 'AuditoriaMedica-Inserta';
const TABLA = config.tabla('auditoria_medica');

const COLUMNAS = [
  '_fila_origen', 'origen', 'nro_afiliado', 'orden_afiliado', 'nombre_apellido', 'plan', 'edad',
  'tipo_autorizacion', 'aut_numero', 'aut_estado', 'codigo', 'practica', 'estado', 'cant_solicitada',
  'cant_autorizada', 'diagnostico', 'diagnostico_detallado', 'codigo_solicitante', 'solicitante',
  'observaciones', 'observacion_impresion', 'observacion_efector', 'codigo_efector', 'efector',
  'via_atencion', 'usuario_carga', 'fecha_carga', 'auditor', 'fecha_auditoria', 'observacion_auditor',
];

// 💡 MAPEO DIRECTO POR ÍNDICES (Fila 4 del CSV es el índice posicional 0 del array)
function mapearFila(fila) {
  return [
    1,                              // _fila_origen (valor fijo)
    texto(fila[0]),                 // origen
    extraerEntero(fila[1]),         // nro_afiliado
    extraerEntero(fila[2]),         // orden_afiliado
    texto(fila[3]),                 // nombre_apellido
    texto(fila[4]),                 // plan
    extraerEntero(fila[5]),         // edad
    texto(fila[6]),                 // tipo_autorizacion
    extraerEntero(fila[7]),         // aut_numero
    texto(fila[8]),                 // aut_estado
    texto(fila[9]),                 // codigo
    texto(fila[10]),                // practica
    texto(fila[11]),                // estado
    extraerEntero(fila[12]),        // cant_solicitada
    extraerEntero(fila[13]),        // cant_autorizada
    texto(fila[14]),                // diagnostico
    texto(fila[15]),                // diagnostico_detallado
    extraerEntero(fila[16]),        // codigo_solicitante
    texto(fila[17]),                // solicitante
    texto(fila[18]),                // observaciones
    texto(fila[19]),                // observacion_impresion
    texto(fila[20]),                // observacion_efector
    extraerEntero(fila[21]),        // codigo_efector
    texto(fila[22]),                // efector
    texto(fila[23]),                // via_atencion
    texto(fila[24]),                // usuario_carga
    fechaDMYaISO(fila[25]),         // fecha_carga
    texto(fila[26]),                // auditor
    fechaDMYaISO(fila[27]),         // fecha_auditoria
    texto(fila[28]),                // observacion_auditor
  ];
}

// Datos que identifican la fila en la tabla de errores
const describirFila = (fila) => ({ aut_numero: texto(fila[7]), nro_afiliado: texto(fila[1]), practica: texto(fila[10]) });

(async () => {
  let etapa = 'inicio';
  let browser;
  let page;
  let rutaDestino = null;

  try {
    const navegador = await iniciarNavegador();
    browser = navegador.browser;
    page = navegador.page;

    // 1. Login
    etapa = 'login';
    await loginSiSalud(page);

    // 2. Navegación: Auditoría Médica → Informes
    etapa = 'navegacion';
    console.log('Login completado. Iniciando flujo de menús...');

    const menuAuditoriaMedica = page.locator('a[href="./wwautorizacion"]').first();
    await menuAuditoriaMedica.waitFor({ state: 'visible', timeout: 30000 });
    console.log('Haciendo clic físico en "Auditoria Médica" para forzar el despliegue...');
    await menuAuditoriaMedica.click({ force: true });
    await page.waitForTimeout(1500);

    console.log('Buscando el botón "Informes" en la lista desplegada...');
    const xpathInformes = 'xpath=/html/body/form/table/tbody/tr[4]/td/table/tbody/tr[1]/td[1]/table/tbody/tr[2]/td[1]/table/tbody/tr[1]/td/table/tbody/tr[2]/td/div/div/table/tbody/tr[15]';
    const celdaInformes = page.locator(xpathInformes);
    await celdaInformes.waitFor({ state: 'visible', timeout: 5000 });
    await celdaInformes.click({ force: true });
    await page.waitForTimeout(1500);

    console.log('Pantalla de filtros cargada. Seleccionando "InformeAuditoriaMedica"...');
    const selectorFiltro = page.locator('select:has(option[value="InformeAuditoriaMedica"])');
    await selectorFiltro.waitFor({ state: 'visible', timeout: 10000 });
    await selectorFiltro.selectOption('InformeAuditoriaMedica');
    await page.waitForTimeout(1500);

    // 3. Descarga del CSV (con tiempo máximo: antes esperaba para siempre)
    etapa = 'descarga';
    console.log('Preparando la captura del evento de descarga del archivo...');
    await page.waitForTimeout(2000);
    const downloadPromise = page.waitForEvent('download', { timeout: config.timeouts.descargaMs });
    console.log('Haciendo clic en el ícono de exportación (W0036W0010vDESCARGARINFORME_0001)...');
    await page.locator('input[name="W0036W0010vDESCARGARINFORME_0001"]').click({ force: true });
    const download = await downloadPromise;
    rutaDestino = await guardarDescarga(download);
    console.log(`\n¡Archivo de Auditoría Médica guardado en disco!: ${rutaDestino}`);

    await browser.close();
    browser = null;

    // 4. Parseo: 2 filas informativas + 1 de títulos; descartamos residuales y totales
    etapa = 'parseo';
    const filas = await leerCsv(rutaDestino, 3, (fila) =>
      fila.length > 10 && fila[0] && fila[0].toString().trim() !== '' && !fila[0].toString().includes('Cantidad Registros'));
    console.log(`CSV parseado. Filas válidas para insertar: ${filas.length}`);

    if (filas.length === 0) {
      await registrarError(PROCESO, 'parseo', new Error('El CSV no tiene filas procesables. No se modificó la tabla.'), { archivo: rutaDestino });
      return;
    }

    // 5. Inserción en transacción
    etapa = 'insercion';
    const ok = await cargarEnTransaccion({
      proceso: PROCESO, tabla: TABLA, columnas: COLUMNAS, filas, mapearFila, describirFila, archivo: rutaDestino,
    });

    // Sólo borramos el CSV si se cargó todo; si falló queda para revisarlo
    if (ok) borrarArchivo(rutaDestino);
  } catch (error) {
    const evidencia = await capturarEvidencia(page, PROCESO);
    await registrarError(PROCESO, etapa, error, { ...evidencia, ...(rutaDestino ? { archivo: rutaDestino } : {}) });
  } finally {
    if (browser) await browser.close();
    console.log('Proceso finalizado.');
  }
})();
