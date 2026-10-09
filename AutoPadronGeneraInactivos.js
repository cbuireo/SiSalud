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
/*
       // --------------------------------------------------------------------------
    // PASO 6.3: Selección del Filtro "Padrón Afiliados Inactivos" y Descarga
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
*/
       // --------------------------------------------------------------------------
    // PASO 6.4: Generación Directa y Descarga del Nuevo Archivo Padrón
    // --------------------------------------------------------------------------
    console.log('\n[PROCESO] Iniciando la generación del nuevo Padrón...');
    await page.waitForTimeout(1500);

    // 💡 Selector del botón que dispara la creación del archivo en GeneXus
    const botonGenerar = page.locator('input[name="INSERT"]'); 
    await botonGenerar.waitFor({ state: 'visible', timeout: 10000 });
    
    console.log('Haciendo clic en el botón Generar...');
    await botonGenerar.click({ force: true });
    
       
        // --------------------------------------------------------------------------
    // PASO 6.5: Configurar Formulario Intermedio (Popup / Nueva Ventana / Iframe)
    // --------------------------------------------------------------------------
    console.log('Formulario de configuración disparado. Detectando tipo de ventana...');

    let contextoFormulario;

    // --- ESTRATEGIA A: Validar si GeneXus abrió una ventana/pestaña emergente real ---
    try {
      // Damos un margen de 3 segundos para ver si nace un popup del navegador
      const popupPromesa = page.waitForEvent('popup', { timeout: 3000 });
      contextoFormulario = await popupPromesa;
      console.log('¡Detectado popup como ventana secundaria independiente del navegador!');
    } catch (e) {
      console.log('No es una ventana externa. Procesando como popup interno de página (iframe)...');
      
      // Esperamos que aparezca el contenedor del iframe que me pasaste antes
      const elementoIframe = page.locator('#gxp0_ifrm');
      await elementoIframe.waitFor({ state: 'visible', timeout: 15000 });
      
      // Asignamos el frameLocator como contexto de ejecución
      contextoFormulario = page.frameLocator('#gxp0_ifrm');
    }

    // --- INTERACCIÓN CON LOS CONTROLES ---
    // 1. Configurar Tipo de Proceso usando el ID exacto de tu última captura: #vTIPOPROCESO
    // 💡 NOTA: En tu foto se ve que tiene una sola V al principio: id="vTIPOPROCESO"
    const selectTipoReporte = contextoFormulario.locator('#vTIPOPROCESO');
    await selectTipoReporte.waitFor({ state: 'visible', timeout: 10000 });
    
    console.log('Seleccionando Tipo de Reporte "Padrón Afiliados Inactivos" (Valor: X1)...');
    await selectTipoReporte.selectOption('X1'); 
    await page.waitForTimeout(1500); 

    // 2. Calcular y Completar el Período Actual dinámicamente (Formato: YYYYMM)
    const fechaActual = new Date();
    const anioActual = fechaActual.getFullYear();
    const mesActual = String(fechaActual.getMonth() + 1).padStart(2, '0');
    const periodoCalculado = `${anioActual}${mesActual}`; // Ej: "202610"
    
    console.log(`Completando el período calculado: ${periodoCalculado}`);
    
    // 💡 Ajustamos el ID del período basándonos en tu captura anterior (#vPERIODO o #vVPERIODO)
    const inputPeriodo = contextoFormulario.locator('#vPERIODO, #vVPERIODO').first();
    await inputPeriodo.waitFor({ state: 'visible', timeout: 5000 });
    await inputPeriodo.click();
    await page.keyboard.press('Control+A');
    await page.keyboard.press('Backspace');
    await inputPeriodo.fill(periodoCalculado);
    await page.keyboard.press('Tab');
    
    await page.waitForTimeout(1000);

    // 3. Confirmar Formulario (Botón "Confirmar" / "Aceptar" / "Procesar")
    console.log('Confirmando formulario. Presionando botón de envío...');
    const botonConfirmarForm = contextoFormulario.locator('input[name*="ENTER"], input[name*="BUTTON1"], input[value*="Confirmar"], input[value*="Aceptar"]').first();
    await botonConfirmarForm.click({ force: true });

    console.log('Procesando en el servidor... Esperando estabilización...');
    await page.waitForLoadState('networkidle');
    await page.waitForTimeout(5000); 


  } catch (error) {
    console.error('Error general durante el flujo de generación:', error.message);
    guardarErrorLog(`ERROR EN FLUJO GENERACIÓN: ${error.message}`); //
  } finally {
    await browser.close(); //
    console.log('Navegador cerrado.'); //
  }
})(); // 💡 Fin del script principal. Podés remover la función de Postgres si ya no la usás.