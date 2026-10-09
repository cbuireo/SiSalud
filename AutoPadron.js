// librerias necesarias
const fs = require('fs');
const csv = require('fast-csv');
const { Client } = require('pg'); // 💡 Cambiado a PostgreSQL para tu nueva infraestructura
const { chromium } = require('playwright');
const path = require('path');
// Función para guardar errores en un archivo de texto plano
function guardarErrorLog(mensaje) {
  const rutaLog = path.join(__dirname, 'errores.txt');
  const timestamp = new Date().toLocaleString('es-AR', { timeZone: 'America/Buenos_Aires' });
  const lineaLog = `[${timestamp}] ${mensaje}\n`;
  
  // Escribe la línea al final del archivo de forma síncrona para asegurar el registro inmediato
  fs.appendFileSync(rutaLog, lineaLog, 'utf8');
}

function formatearFechaParaSQL(fechaStr) {
  if (!fechaStr || fechaStr.trim() === '' || (fechaStr.includes('/') && fechaStr.replace(/[\/\s:]/g, '') === '0000')) return null;
  
  const fechaLimpia = fechaStr.trim().split(' ')[0];
  const partes = fechaLimpia.split(/[\/-]/);
  
  if (partes.length === 3) {
    const dia = partes[0].padStart(2, '0');
    const mes = partes[1].padStart(2, '0');
    const anio = partes[2];
    if (anio.length === 4) return `${anio}-${mes}-${dia}`;
  }
  return null;
}

(async () => {
  let rutaDestino = ''; 
  
  // 1. Iniciar el navegador en modo visible
  const browser = await chromium.launch({ 
    headless: false, // Mantener en false para ver la ventana en VS Code
    slowMo: 100 
  });
  
  const context = await browser.newContext();
  const page = await context.newPage();

  try {
    console.log('Navegador iniciado. Yendo a la página de login...');

    // 2. Navegar a la URL del sitio
    await page.goto('https://login.sisaludevo1.com.ar/sisaludevo/servlet/sisalud');

    // 3. Completar el formulario de inicio de sesión
    await page.locator('#W0026vUSUARIOYLOCATARIO').fill('BUIREOC@OSPAT');
    await page.locator('#W0026vPASS').fill('Dodgegtx1971.!');

    console.log('Credenciales ingresadas. Haciendo clic en iniciar sesión...');

    // 4. Hacer clic en el botón de ingresar
    await page.locator('input[name="W0026BUTTON2"]').click();

    // 5. Esperar a que cargue el Home
    await page.waitForLoadState('networkidle'); 



    // ==========================================================================
    // 6. NAVEGACIÓN EN CASCADA (Con clic inicial en Afiliados)
    // ==========================================================================
    console.log('Login completado. Iniciando flujo de menús...');

    // --------------------------------------------------------------------------
    // PASO 6.1: Hacer CLIC real en el menú principal "Afiliados"
    // --------------------------------------------------------------------------
    const menuAfiliados = page.locator('a[href="./wwafiliado"], td.ThemeClassicMainItemText:has-text("Afiliados")').first();
    await menuAfiliados.waitFor({ state: 'visible', timeout: 10000 });
    
    console.log('Haciendo clic físico en "Afiliados" para forzar el despliegue...');
    // Cambiamos hover por click forzado para asegurar que se abra la primera lista correcta
    await menuAfiliados.click({ force: true }); 
    await page.waitForTimeout(1500); // Pausa para que el DOM dibuje las sub-opciones verticales

    // --------------------------------------------------------------------------
    // PASO 6.2: Buscar e interactuar con "Comunicación" usando tu ruta exacta
    // --------------------------------------------------------------------------
    console.log('Buscando el botón "Comunicación" en la lista desplegada...');
    
    const xpathComunicacion = 'xpath=/html/body/form/table/tbody/tr[4]/td/table/tbody/tr[1]/td[1]/table/tbody/tr[2]/td[1]/table/tbody/tr[1]/td/table/tbody/tr[2]/td/div/div/table/tbody/tr[7]/td[2]';
    const celdaComunicacion = page.locator(xpathComunicacion);
    
    // Esperamos a que la celda de Comunicación aparezca en esta lista
    await celdaComunicacion.waitFor({ state: 'visible', timeout: 5000 });
    
    console.log('Posando el mouse sobre "Comunicación" para abrir la segunda lista...');
    // Aquí sí hacemos hover para que se abra la lista secundaria flotante al costado
    await celdaComunicacion.click({ force: true }); 
    await page.waitForTimeout(1500); 

       // --------------------------------------------------------------------------
    // PASO 6.3: Selección del Filtro "Padrón Afiliados" y Descarga
    // --------------------------------------------------------------------------
    console.log('Pantalla de filtros cargada. Buscando el menú desplegable...');

    // Localizamos el elemento <select> que contiene la opción del Padrón
    // Buscamos cualquier select que tenga adentro la opción con valor "PA"
    const selectorFiltro = page.locator('select:has(option[value="PA"])');
    await selectorFiltro.waitFor({ state: 'visible', timeout: 10000 });

    console.log('Seleccionando "Padrón Afiliados" del combo de opciones...');
    // 💡 Seleccionamos de forma directa usando su atributo value="PA"
    await selectorFiltro.selectOption('PA');
    await page.waitForTimeout(1500); // Pausa breve por si la web recarga algo al cambiar de opción

    // --------------------------------------------------------------------------
    // PASO 6.4: Ejecutar Búsqueda y Capturar la Descarga del CSV
    // --------------------------------------------------------------------------
    console.log('Presionando el botón de búsqueda/filtrado en la pantalla del Padrón...');
    // Ajustá el nombre si el botón de búsqueda se llama distinto en esta pantalla
    await page.locator('input[name="SEARCHBUTTON"]').click({ force: true }); 
    await page.waitForLoadState('networkidle');

    console.log('Preparando la captura del evento de descarga del archivo...');
    await page.waitForTimeout(2000);

    // Declaramos la promesa de descarga ANTES de hacer el clic final
    const downloadPromise = page.waitForEvent('download', { timeout: 0 });

    console.log('Haciendo clic en el ícono de exportación (#IMAGE3)...');
    // Si el ícono de exportar a Excel/CSV en esta pantalla tiene otro ID, cambialo acá
    await page.locator('input[name="vDOWNLOAD_0001"]').click({force: true});

    // Esperamos que el navegador complete la descarga física del archivo
    const download = await downloadPromise;
    
    // Armamos la carpeta local de descargas si no existía
    const carpetaDescargas = path.join(__dirname, 'descargas');
    if (!fs.existsSync(carpetaDescargas)) {
      fs.mkdirSync(carpetaDescargas);
    }

    // Guardamos la ruta absoluta real
    rutaDestino = path.join(carpetaDescargas, download.suggestedFilename());
    await download.saveAs(rutaDestino);
    
    console.log(`\n¡Archivo de Padrón guardado con éxito en disco!: ${rutaDestino}`);

    // Ejecuta el procesamiento y carga del CSV a PostgreSQL
    await procesarCsvPostgres(rutaDestino);

  } catch (error) {
    console.error('Error general del flujo del Padrón:', error);
  } finally {
    await browser.close();
    console.log('Navegador cerrado.');
  }
})();

// ==========================================================================
// 7. FUNCIÓN DE PROCESAMIENTO DEL PADRÓN E INSERCIÓN A POSTGRESQL
// ==========================================================================
async function procesarCsvPostgres(archivoRuta) {
  return new Promise((resolve, reject) => {
    
    // Configuración de conexión para PostgreSQL (ajustar variables si es necesario)
    const configPostgres = {
      user: 'ospatadmin',
      password: '0$p@t2027;!',
      host: '10.100.52.10', 
      database: 'ospatdb',
      port: 5432,
    };

    const filasPadron = [];

    // Función auxiliar para sanitizar fechas YYYY-MM-DD
    function limpiarFechaPadron(fechaStr) {
      if (!fechaStr || fechaStr.trim() === '' || fechaStr.includes('0000-00-00')) return null;
      return fechaStr.trim();
    }

    // Leemos el stream del archivo descartando la primera fila de texto informativo
    fs.createReadStream(archivoRuta)
      .pipe(csv.parse({ 
        delimiter: ';', 
        skipRows: 1, // Descarta la fila 1: "Padrón de Afiliados - Periodo: ..."
        headers: false 
      }))
      .on('data', (row) => {
        // Validamos que la fila tenga columnas y descartamos el encabezado y las líneas finales de totales
        if (row && row.length >= 2 && row[0] !== 'Origen' && !row[0].toLowerCase().includes('total')) {
          filasPadron.push(row);
        }
      })
      .on('error', (err) => {
        console.error('Error al parsear el archivo CSV de Padrón:', err.message);
        reject(err);
      })
      .on('end', async () => {
        console.log(`\nCSV parseado de forma posicional. Filas válidas detectadas: ${filasPadron.length}`);
        
        const clientePg = new Client(configPostgres);

        try {
          await clientePg.connect();
          console.log('¡Conectado a PostgreSQL con éxito para el Padrón!');

          console.log('Vaciando la tabla raw_sisalud_dev.padron mediante TRUNCATE...');
          await clientePg.query('TRUNCATE TABLE raw_sisalud_dev.padron;');
          console.log('Tabla vaciada con éxito.');


          let insertadosConExito = 0;

           // 💡 Consulta parametrizada actualizada: Agregada tu columna al principio (\$1)
          const queryFinalPadron = `
            INSERT INTO raw_sisalud_dev.padron (
              _fila_origen, origen, nro_afiliado, orden, apellido_y_nombre, sexo, fecha_nacimiento, edad, estado_civil, 
              tipo_documento, nro_documento, cuil, nacionalidad, domicilio, localidad, codigo_postal, telefono, mail,mail_app, 
              parentesco, cuit_titular, cuit_empleador, tipo_relacion_laboral, discapacitado, tipo_iva, "plan", categoria, 
              fecha_inicio_prestaciones, fecha_alta_plan, fecha_alta_sss, promotor, provincia, activo_sindicato, activo_mutual,
               gerenciadora, delegacion
            ) VALUES (
              $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, 
              $20, $21, $22, $23, $24, $25, $26, $27, $28, $29, $30, $31, $32, $33, $34, $35, $36
            );
          `;

          for (const fila of filasPadron) {
            
            // Sanitización estricta de numéricos
            const vNroAfiliado   = fila[1] ? parseInt(fila[1].toString().replace(/[^0-9]/g, ''), 10) : null;
            const vOrden         = fila[2] ? parseInt(fila[2].toString().replace(/[^0-9]/g, ''), 10) : null;
            const vEdad          = fila[6] ? parseInt(fila[6].toString().replace(/[^0-9]/g, ''), 10) : null;
            const vNroDoc        = fila[9] ? parseInt(fila[9].toString().replace(/[^0-9]/g, ''), 10) : null;
            const vCuil          = fila[10] ? parseInt(fila[10].toString().replace(/[^0-9]/g, ''), 10) : null;
            const vCuitTitular   = fila[19] ? parseInt(fila[19].toString().replace(/[^0-9]/g, ''), 10) : null;
            const vCuitEmpleador = fila[20] ? parseInt(fila[20].toString().replace(/[^0-9]/g, ''), 10) : null;

            // Mapeo ordenado del 1 al 36. 
            // 💡 Modificá "columna_fija" arriba por el nombre real que le pusiste en tu base de datos.
            const valoresPadron = [
              1,                          // \$1  <-- 💡 Tu nueva columna que siempre viaja con valor 1
              fila[0]  ? fila[0].trim()  : null, // \$2  origen
              vNroAfiliado,                     // \$3  nro_afiliado
              vOrden,                           // \$4  orden
              fila[3]  ? fila[3].trim()  : null, // \$5  apellido_nombre
              fila[4]  ? fila[4].trim()  : null, // \$6  sexo
              limpiarFechaPadron(fila[5]),      // \$7  fecha_nac
              vEdad,                            // \$8  edad
              fila[7]  ? fila[7].trim()  : null, // \$9  estado_civil
              fila[8]  ? fila[8].trim()  : null, // \$10 tipo_doc
              vNroDoc,                          // \$11 nro_doc
              vCuil,                            // \$12 cuil
              fila[11] ? fila[11].trim() : null, // \$13 nacionalidad
              fila[12] ? fila[12].trim() : null, // \$14 domicilio
              fila[13] ? fila[13].trim() : null, // \$15 localidad
              fila[14] ? fila[14].trim() : null, // \$16 codigo_postal
              fila[15] ? fila[15].trim() : null, // \$17 telefono
              fila[16] ? fila[16].trim() : null, // \$18 mail
              fila[17] ? fila[17].trim() : null, // \$19 mail_app
              fila[18] ? fila[18].trim() : null, // \$20 parentesco
              vCuitTitular,                     // \$21 cuit_titular
              vCuitEmpleador,                   // \$22 cuit_empleador
              fila[21] ? fila[21].trim() : null, // \$23 tipo_relacion_laboral
              fila[22] ? fila[22].trim() : null, // \$24 discapacitado
              fila[23] ? fila[23].trim() : null, // \$25 tipo_iva
              fila[24] ? fila[24].trim() : null, // \$26 plan
              fila[25] ? fila[25].trim() : null, // \$27 categoria
              limpiarFechaPadron(fila[26]),     // \$28 fecha_inicio_prestaciones
              limpiarFechaPadron(fila[27]),     // \$29 fecha_alta_plan
              limpiarFechaPadron(fila[28]),     // \$30 fecha_alta_sss
              fila[29] ? fila[29].trim() : null, // \$31 promotor
              fila[30] ? fila[30].trim() : null, // \$32 provincia
              fila[31] ? fila[31].trim() : null, // \$33 activo_sindicato
              fila[32] ? fila[32].trim() : null, // \$34 activo_mutual
              fila[33] ? fila[33].trim() : null, // \$35 gerenciadora
              fila[34] ? fila[34].trim() : null  // \$36 delegacion
            ];

            try {
              await clientePg.query(queryFinalPadron, valoresPadron);
              insertadosConExito++;
              console.log(`[OK] Guardado Afiliado: ${fila[3]?.trim()} (DNI: ${vNroDoc})`);
            } catch (rowError) {
              console.error(`[ERROR FILA] No se pudo guardar DNI ${vNroDoc || 'Desconocido'}. Motivo: ${rowError.message}`);
              guardarErrorLog(`[ERROR FILA] No se pudo guardar DNI ${vNroDoc || 'Desconocido'}. Motivo: ${rowError.message}`);
            }
          }

          console.log(`\nProceso finalizado. Registros guardados con éxito: ${insertadosConExito}/${filasPadron.length}`);

          // Eliminamos el archivo temporal si toda la inserción fue correcta
          if (insertadosConExito === filasPadron.length && filasPadron.length > 0) {
            console.log('Eliminando archivo CSV temporal del padrón...');
            if (fs.existsSync(archivoRuta)) {
              fs.unlinkSync(archivoRuta);
              console.log('Archivo temporal removido.');
            }
          }

        } catch (sqlError) {
          console.error('Error general de base de datos en Postgres:', sqlError.message);
        } finally {
          await clientePg.end();
          console.log('Conexión a PostgreSQL cerrada de forma limpia.');
          resolve();
        }
      });
  });
}