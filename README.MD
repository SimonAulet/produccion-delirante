# produccion-delirante

Aplicación web para producción de Café Delirante.

## Iniciar el servidor local

En esta computadora, ejecutá `~/.local/bin/servidor_app.sh`. El servidor queda en primer plano y se detiene al cerrar la terminal o presionar **Ctrl+C**. Los datos guardados quedan en `.wrangler/state/` y se recuperan en el siguiente arranque.

También podés iniciarlo desde la carpeta del proyecto con Node.js y pnpm:

```sh
pnpm install
pnpm dev:d1
```

Abrí [la app local](http://127.0.0.1:8787). La primera jornada de una base nueva usa el catálogo y el **Stock tostador** de los datos iniciales. **Importar** permite cargar un respaldo JSON de la planificación.

La app abre la jornada de hoy según la hora de Buenos Aires. Al cambiar la fecha, cierra la jornada anterior y la incorpora a **Historial** si la producción tiene los lotes cargados. **Reiniciar producción** descarta la jornada actual y abre otra con el stock inicial en cero y **Stock tostador** habilitado y cargado desde la plantilla. Consultá el esquema en [Base de datos](doc/Base%20de%20datos.md).

La página fuente está en `src/index.html`. El arranque genera el HTML servido en `dist/client/` y usa el Worker de `src/worker.mjs` y las migraciones de `drizzle/`. Para verificar los cálculos, ejecutá `pnpm test`.

Para respaldar D1, exportá la base completa en SQL. Los pedidos, lotes y demás registros de producción se guardan en tablas vinculadas a las jornadas.

```sh
mkdir -p respaldos
pnpm exec wrangler d1 export produccion-delirante-local --local --output respaldos/produccion.sql
```

## Probar el importador con el Portal Mayorista

`pnpm dev:d1` usa la copia de pedidos guardada en la base D1 local o, si no hay una copia, los pedidos ficticios de muestra. Para consultar pedidos actualizados del portal, creá el archivo `.dev.vars.local-portal` en la carpeta del proyecto y guardá el token de lectura en esta variable.

```dotenv
PORTAL_MAYORISTA_TOKEN="tu-token-de-lectura"
```

El archivo está excluido de Git. Ejecutá `pnpm dev:portal` y abrí [la app local conectada al portal](http://127.0.0.1:8788). En **Portal Mayorista** podés consultar los pedidos y vincular productos. Las importaciones se guardan en `produccion-delirante-local-portal`, una base D1 local separada que empieza con el catálogo inicial y conserva sus propios vínculos y jornadas.
