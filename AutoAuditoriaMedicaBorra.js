// librerias necesarias: todo sale de config.json a través de comun.js
const { config, registrarError, iniciarNavegador, loginSiSalud, capturarEvidencia } = require('./comun');

const PROCESO = 'AuditoriaMedica-Borra';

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
    // PASO 6.4: Ejecutar Búsqueda y Borrado Masivo con Aceptación de Alertas
    // --------------------------------------------------------------------------
   // console.log('Presionando el botón de búsqueda/filtrado para listar registros...');
   // await page.locator('input[name="SEARCHBUTTON"]').click({ force: true }); 
    //await page.waitForLoadState('networkidle');

    etapa = 'borrado';
    console.log('Resultados cargados. Activando el interceptor de confirmaciones...');
    await page.waitForTimeout(2000);

    // 💡 ESCUCHADOR DE ALERTAS: Cada vez que aparezca el cartel de confirmación, 
    // Playwright le va a dar clic a "Aceptar" automáticamente de forma transparente.
    page.on('dialog', async dialog => {
      console.log(`[ALERTA DETECTADA] Mensaje: "${dialog.message()}". Aceptando confirmación...`);
      await dialog.accept(); // Simula hacer clic en "Aceptar" / "Sí" siempre
    });

    // Definimos el selector exacto basándonos en la grilla dinámica de GeneXus
    // Reemplazá 'vELIMINAR_0001' por el name o id real de tu botón de borrado si varía
    const botonBorrarFila1 = page.locator('input[name="W0036W0010vELIMINARINFORME_0001"], input[name="W0036W0010vELIMINARINFORME_0001"], #W0036W0010vELIMINARINFORME_0001').first();
    
    let contadorBorrados = 0;
    let registrosPendientes = true;

    while (registrosPendientes) {
      // Verificamos si el botón de la primera fila está presente e interactuable
      const existeRegistro = await botonBorrarFila1.isVisible();

      // Tope de seguridad: si un registro no se puede borrar, el loop no queda infinito
      if (existeRegistro && contadorBorrados >= config.limites.maxBorradosPorCorrida) {
        throw new Error(`Se alcanzó el máximo de ${config.limites.maxBorradosPorCorrida} borrados por corrida y la grilla sigue con registros`);
      }

      if (existeRegistro) {
        contadorBorrados++;
        console.log(`\n[PROCESO] Intentando borrar el registro número ${contadorBorrados}...`);

        // Hacemos foco y ejecutamos el clic. El interceptor de arriba se encargará del cartel.
        await botonBorrarFila1.scrollIntoViewIfNeeded();
        await botonBorrarFila1.click({ force: true });

        // Esperamos que la grilla GeneXus procese la baja y refresque la pantalla
        await page.waitForLoadState('networkidle');
        await page.waitForTimeout(1500); // Pausa de estabilidad clave para ver el proceso en desarrollo

      } else {
        registrosPendientes = false;
        console.log(`\n[FIN] ¡Se vació la lista por completo! Total de registros eliminados: ${contadorBorrados}`);
      }
    }

  } catch (error) {
    console.error('Error general durante el flujo de borrado:', error.message);
    await registrarError(PROCESO, etapa, error, await capturarEvidencia(page, PROCESO));
  } finally {
    if (browser) await browser.close();
    console.log('Navegador cerrado.'); //
  }
})();