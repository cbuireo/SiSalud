//librerias necesarias
const fs = require('fs');
const csv = require('fast-csv');
const sql = require('mssql'); // Importamos el conector de SQL Server
const { chromium } = require('playwright');
const path = require('path');

function formatearFechaParaSQL(fechaStr) {
  if (!fechaStr || fechaStr.trim() === '' || fechaStr.includes('/') && fechaStr.replace(/[\/\s:]/g, '') === '0000') return null;
  
  // Si viene con hora (ej: '01/07/2026 00:00'), nos quedamos solo con la fecha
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
  // Declaramos la variable RutaDestino acá arriba para que TODO el script tenga acceso a ella
  let rutaDestino = ''; 
  // 1. Iniciar el navegador en modo visible (headless: false)
  // En Linux, esto abrirá una ventana de Chromium real en tu entorno gráfico (headless: false). Si estás en un servidor sin entorno gráfico, deberías usar headless: true.
  //Para que no muestre la ventana del navegador, cambiamos a headless: true
  const browser = await chromium.launch({ 
    headless: true,
    slowMo: 100 // Agrega una pequeña pausa entre acciones para que puedas ver el proceso
  });
  
  const context = await browser.newContext();
  const page = await context.newPage();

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
   console.log('Login completado al módulo de Auditoría Médica. Esperando a que cargue la página...');

  //clic en Auditoría Médica
  await page.locator('a:has-text("Auditoría Médica")').click();

  // Esperar a que el módulo cargue por completo
  await page.waitForLoadState('networkidle');
  
  console.log('¡Ingreso al módulo de Auditoría Médica!');
   
  console.log('Yendo al menú de Autorización...');

  // 1. Apuntamos a la celda específica que dice "Autorización"
  const menuAutorizacion = page.locator('td.ThemeClassicMainItemText:has-text("Autorización")');

  // 2. Pasamos el mouse por encima para activar el menú desplegable
  await menuAutorizacion.hover();
  
  // 3. Esperamos un instante corto para que el menú visual responda en pantalla
  await page.waitForTimeout(2000);

  // 4. Hacemos clic en el elemento
  await menuAutorizacion.click();

  console.log('Menú de Autorización seleccionado, aplicando filtros de fecha...');
 
  // Definimos las fechas que queremos consultar

  // 1. Obtener la fecha de ayer
  const hoy = new Date();
  const ayer = new Date(hoy);
  ayer.setDate(hoy.getDate() - 1); // Restamos exactamente 1 día

  // 2. Formatear la fecha a DD/MM/AAAA asegurando los dos dígitos
  const dia = String(ayer.getDate()).padStart(2, '0');
  const mes = String(ayer.getMonth() + 1).padStart(2, '0'); // Los meses van de 0 a 11
  const anio = ayer.getFullYear();

  const fechaAyer = `${dia}/${mes}/${anio}`;
  
  console.log(`Fecha calculada (Ayer): ${fechaAyer}`);
  
  const fechaDesde = fechaAyer; // Usamos la fecha de ayer como "Desde"
  const fechaHasta = fechaAyer; // Usamos la fecha de ayer como "Hasta"

  // 1. Completar fecha "Desde"
  const inputDesde = page.locator('#vFROMAUTORIZACIONEMISIONFECHA');
  await inputDesde.click();
  // Borramos el valor que viene por defecto seleccionando todo el texto
  await page.keyboard.press('Control+A');
  await page.keyboard.press('Backspace');
  await inputDesde.fill(fechaDesde);
  // Presionamos Tab para que actúe la validación interna de GeneXus (onblur)
  await page.keyboard.press('Tab');

  // 2. Completar fecha "Hasta"
  const inputHasta = page.locator('#vTOAUTORIZACIONEMISIONFECHA');
  await inputHasta.click();
  await page.keyboard.press('Control+A');
  await page.keyboard.press('Backspace');
  await inputHasta.fill(fechaHasta);
  await page.keyboard.press('Tab');

  console.log(`Filtros aplicados: Desde ${fechaDesde} Hasta ${fechaHasta} y haciendo clic en el botón Buscar...`);
  
   // Hacemos clic usando el nombre único del botón
  await page.locator('input[name="SEARCHBUTTON"]').click();

  // Esperamos a que la red deje de procesar datos (la grilla de GeneXus cargando los resultados)
  await page.waitForLoadState('networkidle');
 
  console.log('Resultados cargados, procediendo a descargar el reporte...');
  await page.waitForTimeout(2000);

 // 1. Configuramos la promesa de descarga clásica
  const downloadPromise = page.waitForEvent('download', { timeout: 0 });

  // 2. Hacemos clic en el botón de exportación
  await page.locator('#IMAGE3').click();
  console.log('Botón presionado. Forzando espera de respuesta del servidor...');

  // 3. AGREGADO CLAVE: Esperamos a que la red se quede completamente en silencio.
  // Esto obliga a Playwright a esperar que el servidor termine de enviar el flujo de datos del Excel/CSV.
  await page.waitForLoadState('networkidle');

  try {
    // 4. Esperamos a obtener el archivo procesado
    const download = await downloadPromise;
    
    // 5. Guardamos el archivo de forma local 
    rutaDestino = path.join(__dirname, 'descargas', download.suggestedFilename());
    await download.saveAs(rutaDestino);
    
    console.log(`Reporte guardado con éxito en: ${rutaDestino}`);
  } catch (error) {
    console.log('la descarga falló...');
  }

// ==========================================
  // SUBIR CSV A SQL SERVER
  // ==========================================
  
  // 1. Configuración de conexión a SQL Server
  const configConfiguracionSQL = {
    user: 'metricas',
    password: '0$p@t26!',
    server: '192.168.0.8', 
    database: 'metricas',
    options: {
      encrypt: false, 
      trustServerCertificate: true 
    }
  };
  const filasACargar = [];
  //const hoy = new Date();
  const fechaProcesoActual = hoy.toISOString().split('T')[0]; // Formato YYYY-MM-DD

  // 1. LEER EL CSV POR POSICIÓN NUMÉRICA (headers: false)
  fs.createReadStream(rutaDestino)
    .pipe(csv.parse({ 
      delimiter: ';', 
      skipRows: 21, // Saltamos las 20 líneas de basura y la línea 21 de títulos
      headers: false // 💡 OBLIGAMOS a fast-csv a leer por posiciones [0, 1, 2...] en lugar de nombres
    }))
    .on('data', (row) => {
      // 'row' ahora es un array clásico de JavaScript: [ '11127', '20315523452', '0', 'LOBOS RUBEN ANTONIO', ... ]
      filasACargar.push(row);
    })
    .on('error', (csvError) => {
      console.error('Error al procesar el archivo CSV:', csvError);
    })
    .on('end', async () => {
      console.log(`\nCSV parseado por posición. Registros en memoria: ${filasACargar.length}.`);
      console.log('Conectando a SQL Server para inserción posicional estricta...');
let pool;
      try {
        pool = await sql.connect(configConfiguracionSQL);
        console.log('¡Conectado a SQL Server con éxito!');

        let insertadosConExito = 0;

        for (const fila of filasACargar) {
          const request = pool.request();
          
          // 1. Extraemos y limpiamos los valores numéricos problemáticos de forma directa
          const vFechaProceso = fechaProcesoActual; // Hoy (DATE)
          const vAutorizacionNumero = fila[0] ? fila[0].toString().replace(/[^0-9]/g, '') : 'NULL';
          const vAfiliadoNumero = fila[1] ? fila[1].toString().replace(/[^0-9]/g, '') : 'NULL';
          const vAfiliadoOrden = fila[2] ? fila[2].toString().replace(/[^0-9]/g, '') : 'NULL';
          const vDocumentoNumero = fila[4] ? fila[4].toString().replace(/[^0-9]/g, '') : 'NULL';

          // 2. Extraemos el resto de parámetros (Texto y Fechas) usando request.input tradicional
          request.input('FechaProceso', sql.Date, vFechaProceso);
          request.input('Nombre', sql.VarChar(255), fila[3] || null);
          request.input('Emision', sql.Date, formatearFechaParaSQL(fila[5]));
          request.input('TipoAutorizacion', sql.VarChar(255), fila[6] || null);
          request.input('CentroAtencion', sql.VarChar(255), fila[7] || null);
          request.input('Diagnostico', sql.VarChar(255), fila[8] || null);
          request.input('MedicoSolicitante', sql.VarChar(255), fila[9] || null);
          request.input('Solicitante', sql.VarChar(255), fila[10] || null);
          request.input('Efector', sql.VarChar(255), fila[11] || null);
          request.input('MedicoEfector', sql.VarChar(255), fila[12] || null);
          request.input('ImporteCoseguro', sql.Decimal(20, 2), fila[13] ? parseFloat(fila[13]) : null);
          request.input('ViadeAtencion', sql.VarChar(255), fila[14] || null);
          request.input('Realizacion', sql.VarChar(255), fila[15] || null);
          request.input('Estado', sql.VarChar(50), fila[16] || null);
          request.input('EsExtracapita', sql.VarChar(10), fila[17] || null);
          request.input('UsuarioAlta', sql.VarChar(255), fila[18] || null);
          request.input('Auditor', sql.VarChar(255), fila[19] || null);
          request.input('FechaAuditoria', sql.Date, formatearFechaParaSQL(fila[20]));
          request.input('ObservacionAuditoria', sql.VarChar(1000), fila[21] || null);
          request.input('ObservacionInterna', sql.VarChar(1000), fila[22] || null);
          request.input('ObservacionParaImpresion', sql.VarChar(1000), fila[23] || null);
          request.input('IntCodigo', sql.VarChar(255), fila[24] || null);
          request.input('IntEfector', sql.VarChar(255), fila[25] || null);
          request.input('IntIngFEstimada', sql.Date, formatearFechaParaSQL(fila[26]));
          request.input('IntIngFReal', sql.Date, formatearFechaParaSQL(fila[27]));
          request.input('IntEgrFEstimada', sql.Date, formatearFechaParaSQL(fila[28]));
          request.input('IntEgrFReal', sql.Date, formatearFechaParaSQL(fila[29]));
          request.input('DiagnosticoIngreso', sql.VarChar(1000), fila[30] || null);
          request.input('DiagnosticoEgreso', sql.VarChar(1000), fila[31] || null);
          request.input('DiagnosticoDetallado', sql.VarChar(1000), fila[32] || null);
          request.input('ColumnaExtra', sql.VarChar(1000), fila[33] || null);

          // 3. Consulta estructurada directa inyectando los enteros largos en formato texto nativo
          const queryFinal = `
            INSERT INTO sisalud_Autorizaciones (
              FechaProceso, AutorizacionNumero, AfiliadoNumero, AfiliadoOrden, Nombre, DocumentoNumero, 
              Emision, TipoAutorizacion, CentroAtencion, Diagnostico, MedicoSolicitante, Solicitante, 
              Efector, MedicoEfector, ImporteCoseguro, ViadeAtencion, Realizacion, Estado, EsExtracapita, 
              UsuarioAlta, Auditor, FechaAuditoria, ObservacionAuditoria, ObservacionInterna, ObservacionParaImpresion, 
              IntCodigo, IntEfector, IntIngFEstimada, IntIngFReal, IntEgrFEstimada, IntEgrFReal, 
              DiagnosticoIngreso, DiagnosticoEgreso, DiagnosticoDetallado, ColumnaExtra
            ) VALUES (
              @FechaProceso, 
              ${vAutorizacionNumero === '' ? 'NULL' : vAutorizacionNumero}, 
              ${vAfiliadoNumero === '' ? 'NULL' : vAfiliadoNumero}, 
              ${vAfiliadoOrden === '' ? 'NULL' : vAfiliadoOrden}, 
              @Nombre, 
              ${vDocumentoNumero === '' ? 'NULL' : vDocumentoNumero}, 
              @Emision, @TipoAutorizacion, @CentroAtencion, @Diagnostico, @MedicoSolicitante, @Solicitante, 
              @Efector, @MedicoEfector, @ImporteCoseguro, @ViadeAtencion, @Realizacion, @Estado, @EsExtracapita, 
              @UsuarioAlta, @Auditor, @FechaAuditoria, @ObservacionAuditoria, @ObservacionInterna, @ObservacionParaImpresion, 
              @IntCodigo, @IntEfector, @IntIngFEstimada, @IntIngFReal, @IntEgrFEstimada, @IntEgrFReal, 
              @DiagnosticoIngreso, @DiagnosticoEgreso, @DiagnosticoDetallado, @ColumnaExtra
            );
          `;

          try {
            const resultado = await request.query(queryFinal);
            if (resultado.rowsAffected && resultado.rowsAffected > 0) {
              insertadosConExito++;
              console.log(`[OK] Insertado en la BD: ${fila[3]} (DNI: ${vDocumentoNumero})`);
            }
          } catch (rowError) {
            console.error(`[ERROR EN FILA] Error al guardar a ${fila[3]}. Motivo:`, rowError.message);
          }
        }

        console.log(`\nProcesamiento terminado. Registros guardados con éxito: ${insertadosConExito}/${filasACargar.length}`);
        await sql.close();

        // 4. Eliminación física si la inserción fue correcta
        if (insertadosConExito == filasACargar.length) {
          console.log('Eliminando archivo CSV temporal...');
          fs.unlinkSync(rutaDestino);
          console.log('Archivo eliminado con éxito.');
        }

      } catch (sqlError) {
        console.error('Error general en base de datos:', sqlError.message);
        try { await sql.close(); } catch(e){}
      }

      await browser.close();
    });
})();
  
 /*
  } catch (error) {
    console.error('Error durante la descarga u obtención del archivo:', error);
    await browser.close();
  }

 
  console.log('Abriendo el menú de Informes...');
  
 // 1. Apuntamos al elemento que contiene el texto "Informes" para hacer el paso a paso de hover y click
  const menuInformes = page.locator('td.ThemeClassicMainItemText:has-text("Informes")');

  // 2. Pasamos el mouse por encima de forma física para activar el 'onmouseover'
  await menuInformes.hover();
  
  // 3. Hacemos una pausa corta para que el script espere a que el menú visual se despliegue
  await page.waitForTimeout(1000);

  // 4. Hacemos el clic definitivo
  await menuInformes.click();

  // Mantenemos el navegador abierto unos segundos para que ver el resultado antes de cerrar
  await page.waitForTimeout(15000);
  await browser.close();
*/
  
