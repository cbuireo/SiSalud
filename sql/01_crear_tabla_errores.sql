-- ==========================================================================
-- Tabla de errores de la automatización SiSalud (raw sisalud)
-- Ejecutar una sola vez en ospatdb con un usuario que tenga permisos de DDL.
-- Si cambiás el esquema o el nombre, actualizá postgres.esquema /
-- postgres.tablaErrores en config.json.
-- ==========================================================================

CREATE TABLE IF NOT EXISTS raw_sisalud_dev.errores_proceso (
    id             bigserial    PRIMARY KEY,
    fecha_hora     timestamptz  NOT NULL DEFAULT now(),   -- cuándo falló
    proceso        varchar(100) NOT NULL,                 -- ej. AuditoriaMedica-Inserta, Padron-Genera
    etapa          varchar(50),                           -- login | navegacion | generacion | borrado | descarga | parseo | conexion_bd | insercion
    mensaje_error  text         NOT NULL,                 -- mensaje de error tal cual
    detalle        jsonb                                  -- archivo, n° de fila, registro que falló, código de error PG, etc.
);

COMMENT ON TABLE  raw_sisalud_dev.errores_proceso IS 'Errores de los procesos Playwright/Node de carga desde SiSalud';
COMMENT ON COLUMN raw_sisalud_dev.errores_proceso.etapa   IS 'Paso del proceso en el que ocurrió el error';
COMMENT ON COLUMN raw_sisalud_dev.errores_proceso.detalle IS 'JSON con archivo, fila_numero, total_filas, registro, codigo_pg, columna';

CREATE INDEX IF NOT EXISTS ix_errores_proceso_fecha
    ON raw_sisalud_dev.errores_proceso (fecha_hora DESC);
CREATE INDEX IF NOT EXISTS ix_errores_proceso_proceso_fecha
    ON raw_sisalud_dev.errores_proceso (proceso, fecha_hora DESC);

-- Si los scripts se conectan con un usuario distinto del dueño de la tabla:
-- GRANT INSERT, SELECT ON raw_sisalud_dev.errores_proceso TO <usuario_app>;
-- GRANT USAGE ON SEQUENCE raw_sisalud_dev.errores_proceso_id_seq TO <usuario_app>;


-- ==========================================================================
-- Consultas útiles
-- ==========================================================================

-- Últimos errores
-- SELECT fecha_hora, proceso, etapa, mensaje_error, detalle
--   FROM raw_sisalud_dev.errores_proceso
--  ORDER BY fecha_hora DESC
--  LIMIT 50;

-- Qué fila de la autorización hizo fallar la carga
-- SELECT fecha_hora, mensaje_error,
--        detalle->>'fila_numero'  AS fila,
--        detalle->'registro'      AS registro,
--        detalle->>'codigo_pg'    AS codigo_pg
--   FROM raw_sisalud_dev.errores_proceso
--  WHERE proceso = 'AuditoriaMedica-Inserta'
--  ORDER BY fecha_hora DESC;

-- Depuración según la política de retención de 60 días
-- DELETE FROM raw_sisalud_dev.errores_proceso
--  WHERE fecha_hora < now() - interval '60 days';
