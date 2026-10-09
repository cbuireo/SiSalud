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
    // 6. NAVEGACIÓN EN CASCADA (Con clic inicial en Auditoria Médica)
    // ==========================================================================
    console.log('Login completado. Iniciando flujo de menús...');

    // --------------------------------------------------------------------------
    // PASO 6.1: Hacer CLIC real en el menú principal "Auditoria Médica"
    // --------------------------------------------------------------------------
    const menuAuditoriaMedica = page.locator('a[href="./wwautorizacion"]').first();
    await menuAuditoriaMedica.waitFor({ state: 'visible', timeout: 10000 });
    
    console.log('Haciendo clic físico en "Auditoria Médica" para forzar el despliegue...');
    // Cambiamos hover por click forzado para asegurar que se abra la primera lista correcta
    await menuAuditoriaMedica.click({ force: true }); 
    await page.waitForTimeout(1500); // Pausa para que el DOM dibuje las sub-opciones verticales

    // --------------------------------------------------------------------------
    // PASO 6.2: Buscar e interactuar con "Informes" usando tu ruta exacta
    // --------------------------------------------------------------------------
    console.log('Buscando el botón "Informes" en la lista desplegada...');
    
    const xpathInformes = 'xpath=/html/body/form/table/tbody/tr[4]/td/table/tbody/tr[1]/td[1]/table/tbody/tr[2]/td[1]/table/tbody/tr[1]/td/table/tbody/tr[2]/td/div/div/table/tbody/tr[15]';
    const celdaInformes = page.locator(xpathInformes);
    
    // Esperamos a que la celda de Informes aparezca en esta lista
    await celdaInformes.waitFor({ state: 'visible', timeout: 5000 });
    
    console.log('Posando el mouse sobre "Informes" para abrir la segunda lista...');
    // Aquí sí hacemos hover para que se abra la lista secundaria flotante al costado
    await celdaInformes.click({ force: true }); 
    await page.waitForTimeout(1500); 

       // --------------------------------------------------------------------------
    // PASO 6.3: Selección del Filtro "informes" y Descarga
    // --------------------------------------------------------------------------
    console.log('Pantalla de filtros cargada. Buscando el menú desplegable...');

    // Localizamos el elemento <select> que contiene la opción de Informes
    // Buscamos cualquier select que tenga adentro la opción con valor "InformeAuditoriaMedica"
    const selectorFiltro = page.locator('select:has(option[value="InformeAuditoriaMedica"])');
    await selectorFiltro.waitFor({ state: 'visible', timeout: 10000 });

    console.log('Seleccionando "InformeAuditoriaMedica" del combo de opciones...');
    // 💡 Seleccionamos de forma directa usando su atributo value="InformeAuditoriaMedica"
    await selectorFiltro.selectOption('InformeAuditoriaMedica');
    await page.waitForTimeout(1500); // Pausa breve por si la web recarga algo al cambiar de opción

     // --------------------------------------------------------------------------
        // PASO 6.4: Ejecutar Búsqueda y Capturar la Descarga del CSV
        // --------------------------------------------------------------------------

    
        console.log('Preparando la captura del evento de descarga del archivo...');
        await page.waitForTimeout(2000);
    
        // Declaramos la promesa de descarga ANTES de hacer el clic final
        const downloadPromise = page.waitForEvent('download', { timeout: 0 });
    
        console.log('Haciendo clic en el ícono de exportación (#W0036W0010vDESCARGARINFORME_0001)...');
        // Si el ícono de exportar a Excel/CSV en esta pantalla tiene otro ID, cambialo acá
        await page.locator('input[name="W0036W0010vDESCARGARINFORME_0001"]').click({force: true});
    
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
    // 7. FUNCIÓN DE PROCESAMIENTO DE AUDITORÍA MÉDICA E INSERCIÓN A POSTGRESQL
    // ==========================================================================
    async function procesarCsvPostgres(archivoRuta) {
      return new Promise((resolve, reject) => {
        
        // Configuración de conexión para PostgreSQL
        const configPostgres = {
          user: 'ospatadmin',
          password: '0\$p@t2027;!',
          host: '10.100.52.10', 
          database: 'ospatdb',
          port: 5432,
        };
    
        const filasBuffer = [];
        const filasAuditoria = [];
    
        // Leemos el stream del archivo descartando las primeras 2 filas descriptivas
        // Los encabezados reales de la fila 3 quedan como el índice posicional 0 del parser
        fs.createReadStream(archivoRuta)
          .pipe(csv.parse({ 
            delimiter: ',', 
            skipRows: 2, 
            headers: false 
          }))
          .on('data', (row) => {
            // Guardamos las filas en un búfer temporal para poder identificar el final antes de procesar
            if (row && row.length > 0) {
              filasBuffer.push(row);
            }
          })
          .on('error', (err) => {
            console.error('Error al parsear el archivo CSV de Auditoría Médica:', err.message);
            reject(err);
          })
          .on('end', async () => {
            // Excluimos las últimas 2 filas (la fila vacía divisoria y la de "Cantidad Registros:")
            if (filasBuffer.length > 2) {
              for (let i = 0; i < filasBuffer.length - 2; i++) {
                const fila = filasBuffer[i];
                // Saltamos la fila de encabezados en caso de que se filtre textualmente
                if (fila[0] !== 'Origen' && fila[1] !== 'Nro. Afiliado') {
                  filasAuditoria.push(fila);
                }
              }
            }

            console.log(`\nCSV parseado de forma posicional. Filas válidas detectadas: ${filasAuditoria.length}`);
            
            const clientePg = new Client(configPostgres);
    
            try {
              await clientePg.connect();
              console.log('¡Conectado a PostgreSQL con éxito para Auditoría Médica!');
    
              console.log('Vaciando la tabla raw_sisalud_dev.auditoria_medica mediante TRUNCATE...');
              await clientePg.query('TRUNCATE TABLE raw_sisalud_dev.auditoria_medica;');
              console.log('Tabla vaciada con éxito.');
    
              let insertadosConExito = 0;
    
              // Consulta parametrizada con las columnas del archivo de Auditoría Médica
              const queryFinalAuditoria = `
                INSERT INTO raw_sisalud_dev.auditoria_medica (
                  origen, nro_afiliado, orden_afiliado, nombre_y_apellido, "plan", edad, tipo_autorizacion, 
                  aut_numero, aut_estado, codigo, practica, estado, cant_solicitada, cant_autorizada, 
                  diagnostico, diagnostico_detallado, codigo_solicitante, solicitante, observaciones, 
                  observacion_para_impresion, observacion_para_efector, codigo_efector, efector, 
                  via_atencion, usuario_carga, fecha_carga, auditor, fecha_auditoria, observacion_auditor
                ) VALUES (
                  $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, 
                  $20, $21, $22, $23, $24, $25, $26, $27, $28, $29
                );
              `;
    
              for (const fila of filasAuditoria) {
                
                // Sanitización y conversión de campos numéricos
                const vNroAfiliado    = fila[1]  ? parseInt(fila[1].toString().replace(/[^0-9]/g, ''), 10) : null;
                const vOrdenAfiliado  = fila[2]  ? parseInt(fila[2].toString().replace(/[^0-9]/g, ''), 10) : null;
                const vEdad           = fila[5]  ? parseInt(fila[5].toString().replace(/[^0-9]/g, ''), 10) : null;
                const vAutNumero      = fila[7]  ? parseInt(fila[7].toString().replace(/[^0-9]/g, ''), 10) : null;
                const vCantSolicitada = fila[12] ? parseInt(fila[12].toString().replace(/[^0-9]/g, ''), 10) : null;
                const vCantAutorizada = fila[13] ? parseInt(fila[13].toString().replace(/[^0-9]/g, ''), 10) : null;
                const vCodSolicitante = fila[16] ? parseInt(fila[16].toString().replace(/[^0-9]/g, ''), 10) : null;
                const vCodigoEfector  = fila[21] ? parseInt(fila[21].toString().replace(/[^0-9]/g, ''), 10) : null;
    
                // Mapeo ordenado de las 29 columnas hacia la base de datos
                const valoresAuditoria = [
                  fila[0]  ? fila[0].trim()  : null, // \$1  origen
                  vNroAfiliado,                      // \$2  nro_afiliado
                  vOrdenAfiliado,                    // \$3  orden_afiliado
                  fila[3]  ? fila[3].trim()  : null, // \$4  nombre_y_apellido
                  fila[4]  ? fila[4].trim()  : null, // \$5  plan
                  vEdad,                             // \$6  edad
                  fila[6]  ? fila[6].trim()  : null, // \$7  tipo_autorizacion
                  vAutNumero,                        // \$8  aut_numero
                  fila[8]  ? fila[8].trim()  : null, // \$9  aut_estado
                  fila[9]  ? fila[9].trim()  : null, // \$10 codigo
                  fila[10] ? fila[10].trim() : null, // \$11 practica
                  fila[11] ? fila[11].trim() : null, // \$12 estado
                  vCantSolicitada,                   // \$13 cant_solicitada
                  vCantAutorizada,                   // \$14 cant_autorizada
                  fila[14] ? fila[14].trim() : null, // \$15 diagnostico
                  fila[15] ? fila[15].trim() : null, // \$16 diagnostico_detallado
                  vCodSolicitante,                   // \$17 codigo_solicitante
                  fila[17] ? fila[17].trim() : null, // \$18 solicitante
                  fila[18] ? fila[18].trim() : null, // \$19 observaciones
                  fila[19] ? fila[19].trim() : null, // \$20 observacion_para_impresion
                  fila[20] ? fila[20].trim() : null, // \$21 observacion_para_efector
                  vCodigoEfector,                    // \$22 codigo_efector
                  fila[22] ? fila[22].trim() : null, // \$23 efector
                  fila[23] ? fila[23].trim() : null, // \$24 via_atencion
                  fila[24] ? fila[24].trim() : null, // \$25 usuario_carga
                  formatearFechaParaSQL(fila[25]),   // \$26 fecha_carga (Usa la función auxiliar de arriba)
                  fila[26] ? fila[26].trim() : null, // \$27 auditor
                  formatearFechaParaSQL(fila[27]),   // \$28 fecha_auditoria
                  fila[28] ? fila[28].trim() : null  // \$29 observacion_auditor
                ];
    
                try {
                  await clientePg.query(queryFinalAuditoria, valoresAuditoria);
                  insertadosConExito++;
                  console.log(`[OK] Guardada Autorización Nº: ${vAutNumero} (Afiliado: ${fila[3]?.trim()})`);
                } catch (rowError) {
                  console.error(`[ERROR FILA] No se pudo guardar Aut Nº ${vAutNumero || 'Desconocida'}. Motivo: ${rowError.message}`);
                  guardarErrorLog(`[ERROR FILA] No se pudo guardar Aut Nº ${vAutNumero || 'Desconocida'}. Motivo: ${rowError.message}`);
                }
              }
    
              console.log(`\nProceso finalizado. Registros guardados con éxito: ${insertadosConExito}/${filasAuditoria.length}`);
    
              // Eliminamos el archivo temporal si toda la inserción fue correcta
              if (insertadosConExito === filasAuditoria.length && filasAuditoria.length > 0) {
                console.log('Eliminando archivo CSV temporal de Auditoría Médica...');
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
