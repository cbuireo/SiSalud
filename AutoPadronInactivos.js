// ==========================================================================
// PADRÓN DE AFILIADOS INACTIVOS - INSERCIÓN
// Descarga el padrón de inactivos generado en SiSalud (tipo X1) y lo carga en
// <esquema>.padron_inactivos dentro de una transacción.
// Este CSV NO trae la columna mail_app: desde parentesco los índices corren 1 lugar.
// ==========================================================================
const {
  config, texto, extraerEntero, fechaISO, registrarError, iniciarNavegador,
  loginSiSalud, capturarEvidencia, guardarDescarga, leerCsv, cargarEnTransaccion, borrarArchivo,
} = require('./comun');

const PROCESO = 'PadronInactivos-Inserta';
const TABLA = config.tabla('padron_inactivos');
const TIPO_REPORTE = 'X1';

const COLUMNAS = [
  '_fila_origen', 'origen', 'nro_afiliado', 'orden', 'apellido_y_nombre', 'sexo', 'fecha_nacimiento', 'edad', 'estado_civil',
  'tipo_documento', 'nro_documento', 'cuil', 'nacionalidad', 'domicilio', 'localidad', 'codigo_postal', 'telefono', 'mail',
  'parentesco', 'cuit_titular', 'cuit_empleador', 'tipo_relacion_laboral', 'discapacitado', 'tipo_iva', 'plan', 'categoria',
  'fecha_inicio_prestaciones', 'fecha_alta_plan', 'fecha_alta_sss', 'promotor', 'provincia', 'activo_sindicato', 'activo_mutual',
  'gerenciadora', 'delegacion',
];

function mapearFila(fila) {
  return [
    1,                          // _fila_origen (valor fijo)
    texto(fila[0]),             // origen
    extraerEntero(fila[1]),     // nro_afiliado
    extraerEntero(fila[2]),     // orden
    texto(fila[3]),             // apellido_y_nombre
    texto(fila[4]),             // sexo
    fechaISO(fila[5]),          // fecha_nacimiento
    extraerEntero(fila[6]),     // edad
    texto(fila[7]),             // estado_civil
    texto(fila[8]),             // tipo_documento
    extraerEntero(fila[9]),     // nro_documento
    extraerEntero(fila[10]),    // cuil
    texto(fila[11]),            // nacionalidad
    texto(fila[12]),            // domicilio
    texto(fila[13]),            // localidad
    texto(fila[14]),            // codigo_postal
    texto(fila[15]),            // telefono
    texto(fila[16]),            // mail
    texto(fila[17]),            // parentesco
    extraerEntero(fila[18]),    // cuit_titular        (antes se guardaba como texto sin limpiar)
    extraerEntero(fila[19]),    // cuit_empleador
    texto(fila[20]),            // tipo_relacion_laboral (antes se convertía a número por error → NaN)
    texto(fila[21]),            // discapacitado
    texto(fila[22]),            // tipo_iva
    texto(fila[23]),            // plan
    texto(fila[24]),            // categoria
    fechaISO(fila[25]),         // fecha_inicio_prestaciones (antes no limpiaba 0000-00-00)
    fechaISO(fila[26]),         // fecha_alta_plan
    fechaISO(fila[27]),         // fecha_alta_sss
    texto(fila[28]),            // promotor
    texto(fila[29]),            // provincia
    texto(fila[30]),            // activo_sindicato
    texto(fila[31]),            // activo_mutual
    texto(fila[32]),            // gerenciadora
    texto(fila[33]),            // delegacion
  ];
}

const describirFila = (fila) => ({ nro_afiliado: texto(fila[1]), orden: texto(fila[2]), nro_documento: texto(fila[9]) });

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

    // 2. Navegación: Afiliados → Comunicación
    etapa = 'navegacion';
    console.log('Login completado. Iniciando flujo de menús...');

    const menuAfiliados = page.locator('a[href="./wwafiliado"], td.ThemeClassicMainItemText:has-text("Afiliados")').first();
    await menuAfiliados.waitFor({ state: 'visible', timeout: 10000 });
    console.log('Haciendo clic físico en "Afiliados" para forzar el despliegue...');
    await menuAfiliados.click({ force: true });
    await page.waitForTimeout(1500);

    console.log('Buscando el botón "Comunicación" en la lista desplegada...');
    const xpathComunicacion = 'xpath=/html/body/form/table/tbody/tr[4]/td/table/tbody/tr[1]/td[1]/table/tbody/tr[2]/td[1]/table/tbody/tr[1]/td/table/tbody/tr[2]/td/div/div/table/tbody/tr[7]/td[2]';
    const celdaComunicacion = page.locator(xpathComunicacion);
    await celdaComunicacion.waitFor({ state: 'visible', timeout: 5000 });
    await celdaComunicacion.click({ force: true });
    await page.waitForTimeout(1500);

    console.log(`Pantalla de filtros cargada. Seleccionando tipo "${TIPO_REPORTE}"...`);
    const selectorFiltro = page.locator(`select:has(option[value="${TIPO_REPORTE}"])`);
    await selectorFiltro.waitFor({ state: 'visible', timeout: 10000 });
    await selectorFiltro.selectOption(TIPO_REPORTE);
    await page.waitForTimeout(1500);

    console.log('Presionando el botón de búsqueda/filtrado en la pantalla del Padrón...');
    await page.locator('input[name="SEARCHBUTTON"]').click({ force: true });
    await page.waitForLoadState('networkidle');

    // 3. Descarga del CSV (con tiempo máximo: antes esperaba para siempre)
    etapa = 'descarga';
    console.log('Preparando la captura del evento de descarga del archivo...');
    await page.waitForTimeout(2000);
    const downloadPromise = page.waitForEvent('download', { timeout: config.timeouts.descargaMs });
    console.log('Haciendo clic en el ícono de exportación (vDOWNLOAD_0001)...');
    await page.locator('input[name="vDOWNLOAD_0001"]').click({ force: true });
    const download = await downloadPromise;
    rutaDestino = await guardarDescarga(download);
    console.log(`\n¡Archivo de Padrón de Inactivos guardado en disco!: ${rutaDestino}`);

    await browser.close();
    browser = null;

    // 4. Parseo: descarta la fila 1 ("Padrón de Afiliados - Periodo: ..."), la de títulos y la de totales
    etapa = 'parseo';
    const filas = await leerCsv(rutaDestino, 1, (fila) =>
      fila.length >= 2 && fila[0] !== 'Origen' && !fila[0].toLowerCase().includes('total'));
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

    if (ok) borrarArchivo(rutaDestino);
  } catch (error) {
    const evidencia = await capturarEvidencia(page, PROCESO);
    await registrarError(PROCESO, etapa, error, { ...evidencia, ...(rutaDestino ? { archivo: rutaDestino } : {}) });
  } finally {
    if (browser) await browser.close();
    console.log('Proceso finalizado.');
  }
})();
