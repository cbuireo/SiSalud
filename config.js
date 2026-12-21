// ==========================================================================
// Carga y valida la configuración central (config.json).
// Todos los scripts toman de acá URL, credenciales y conexión a PostgreSQL,
// así los datos se cambian en un solo lugar.
//
// Por defecto lee ./config.json. Se puede apuntar a otro archivo con la
// variable de entorno SISALUD_CONFIG=/ruta/al/config.json
// ==========================================================================
const fs = require('fs');
const path = require('path');

const rutaConfig = process.env.SISALUD_CONFIG || path.join(__dirname, 'config.json');

function salirConError(mensaje) {
  console.error(`❌ [CONFIG] ${mensaje}`);
  process.exit(1);
}

if (!fs.existsSync(rutaConfig)) {
  salirConError(`No se encontró el archivo de configuración: ${rutaConfig}. Copiá config.example.json como config.json y completalo.`);
}

let config;
try {
  // Quitamos el BOM por si el archivo se editó con el Bloc de notas de Windows
  config = JSON.parse(fs.readFileSync(rutaConfig, 'utf8').replace(/^\uFEFF/, ''));
} catch (e) {
  salirConError(`config.json no es un JSON válido: ${e.message}`);
}

// --- Valores obligatorios ---
const obligatorios = [
  'sisalud.url', 'sisalud.usuario', 'sisalud.password',
  'postgres.host', 'postgres.database', 'postgres.user', 'postgres.password', 'postgres.esquema',
];
const leer = (clave) => clave.split('.').reduce((obj, parte) => (obj == null ? undefined : obj[parte]), config);
const faltantes = obligatorios.filter((clave) => leer(clave) === undefined || leer(clave) === null || leer(clave) === '');
if (faltantes.length > 0) {
  salirConError(`Faltan datos en config.json: ${faltantes.join(', ')}`);
}

// --- Valores opcionales con su valor por defecto ---
config.postgres.port ??= 5432;
config.postgres.tablaErrores ??= 'errores_proceso';
config.navegador ??= {};
config.navegador.headless ??= true;
config.navegador.slowMo ??= 100;
config.timeouts ??= {};
config.timeouts.descargaMs ??= 600000;          // 10 minutos máximo esperando un archivo
config.auditoriaMedica ??= {};
config.auditoriaMedica.fechaDesde ??= '13/04/2026';
config.limites ??= {};
config.limites.maxBorradosPorCorrida ??= 200;   // corta el loop de borrado si algo no se elimina
config.rutas ??= {};
config.rutas.descargas ??= 'descargas';
config.rutas.logErrores ??= 'descargas/errores.txt';

// --- Los nombres de esquema/tabla se usan dentro del SQL: sólo letras, números y _ ---
const identificadorValido = /^[A-Za-z_][A-Za-z0-9_]*$/;
for (const clave of ['postgres.esquema', 'postgres.tablaErrores']) {
  if (!identificadorValido.test(leer(clave))) {
    salirConError(`El valor de ${clave} ("${leer(clave)}") sólo puede tener letras, números y guión bajo.`);
  }
}

// Helper: nombre completo esquema.tabla
config.tabla = (nombre) => `${config.postgres.esquema}.${nombre}`;

module.exports = config;
