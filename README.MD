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

La app abre la jornada de hoy según la hora de Buenos Aires. **Reiniciar producción** guarda la jornada actual en **Historial** y abre otra con stock inicial en cero, lotes con la fecha de hoy y el número vacío, y el plan de tueste recalculado. **Stock tostador** se conserva como primer pedido. Al cambiar la fecha, se aplica ese mismo criterio para la nueva jornada.

La página fuente está en `src/index.html`. El arranque genera el HTML servido en `dist/client/` y usa el Worker de `src/worker.mjs` y las migraciones de `drizzle/`. Para verificar los cálculos, ejecutá `pnpm test`.

Para trasladar todas las jornadas de D1, exportá la tabla de jornadas en SQL. El archivo contiene los datos para cargar después de aplicar la migración en la base de destino.

```sh
pnpm exec wrangler d1 export produccion-delirante-local --local --table jornadas --no-schema --output jornadas.sql
```
