# produccion-delirante

Aplicación web para producción de Café Delirante

Abrí `index.html` con doble clic en Firefox. Contiene la aplicación y los datos iniciales de `Pedidos Mayoristas.xlsx` del 20/11/2026. Funciona sin servidor ni conexión.

Firefox guarda los cambios para la ubicación del archivo. Usá **Exportar respaldo** e **Importar** para trasladar la planificación entre ubicaciones o navegadores.

El código editable está en `src/`. Para regenerar el HTML autocontenido y verificar los cálculos, ejecutá desde esta carpeta:

```sh
node build-local.mjs
node test.mjs
```
