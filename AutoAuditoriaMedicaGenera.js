// librerias necesarias: todo sale de config.json a través de comun.js
const { config, registrarError, iniciarNavegador, loginSiSalud, capturarEvidencia } = require('./comun');

const PROCESO = 'AuditoriaMedica-Genera';

(async () => {
  let etapa = 'inicio';
  let browser;
  let page;

  try {
    const navegador = await iniciarNavegador();
    browser = navegador.browser;
    page = navegador.page;

    // Login (URL y credenciales en config.json)
    etapa = 'login';
    await loginSiSalud(page);

    etapa = 'navegacion';



    // ==========================================================================
    // 6. NAVEGACIÓN EN CASCADA (Con clic inicial en Auditoria Médica)
    // ==========================================================================
    console.log('Login completado. Iniciando flujo de menús...');

    // --------------------------------------------------------------------------
    // PASO 6.1: Hacer CLIC real en el menú principal "Auditoria Médica"
    // --------------------------------------------------------------------------
    const menuAuditoriaMedica = page.locator('a[href="./wwautorizacion"]').first();
    await menuAuditoriaMedica.waitFor({ state: 'visible', timeout: 30000 });
    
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
    // PASO 6.4: Generación Directa y Descarga del Nuevo Archivo Padrón
    // --------------------------------------------------------------------------
    etapa = 'generacion';
    console.log('\n[PROCESO] Iniciando la generación del nuevo Padrón...');
    await page.waitForTimeout(1500);

    // 💡 Selector del botón que dispara la creación del archivo en GeneXus
    const botonGenerar = page.locator('input[name="W0036IMAGE1"]'); 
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
      
      // Esperamos que aparezca el contenedor del iframe
      const elementoIframe = page.locator('#gxp0_ifrm');
      await elementoIframe.waitFor({ state: 'visible', timeout: 15000 });
      
      // Asignamos el frameLocator como contexto de ejecución
      contextoFormulario = page.frameLocator('#gxp0_ifrm');
    }

    // --- INTERACCIÓN CON LOS NUEVOS CONTROLES DE FECHA ---
    console.log('Completando rango de fechas para el reporte de auditoría...');

    // 1. Fecha Desde: configurable en config.json (auditoriaMedica.fechaDesde)
    const inputFechaDesde = contextoFormulario.locator('#vFECHADESDE');
    await inputFechaDesde.waitFor({ state: 'visible', timeout: 10000 });
    
    const fechaDesde = config.auditoriaMedica.fechaDesde;
    console.log(`Ingresando Fecha Desde: ${fechaDesde}`);
    await inputFechaDesde.click();
    await page.keyboard.press('Control+A');
    await page.keyboard.press('Backspace');
    await inputFechaDesde.fill(fechaDesde);
    await page.keyboard.press('Tab');
    await page.waitForTimeout(500);

    // 2. Fecha Hasta: Calcular la fecha actual del sistema (Formato: DD/MM/YYYY)
    const hoy = new Date();
    const dia = String(hoy.getDate()).padStart(2, '0');
    const mes = String(hoy.getMonth() + 1).padStart(2, '0');
    const anio = hoy.getFullYear();
    const fechaHastaCalculada = `${dia}/${mes}/${anio}`;
    
    const inputFechaHasta = contextoFormulario.locator('#vFECHAHASTA');
    await inputFechaHasta.waitFor({ state: 'visible', timeout: 5000 });
    
    console.log(`Ingresando Fecha Hasta actual: ${fechaHastaCalculada}`);
    await inputFechaHasta.click();
    await page.keyboard.press('Control+A');
    await page.keyboard.press('Backspace');
    await inputFechaHasta.fill(fechaHastaCalculada);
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
    await registrarError(PROCESO, etapa, error, await capturarEvidencia(page, PROCESO));
  } finally {
    if (browser) await browser.close();
    console.log('Navegador cerrado.'); //
  }
})();