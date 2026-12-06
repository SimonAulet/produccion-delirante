# Pedidos

Abrí `index.html` con Firefox. Los cambios se guardan en ese navegador para esa ubicación del archivo.

## Cargar un pedido

1. Hacé clic en **+ Cargar pedido** y poné un nombre.
2. Escribí parte del nombre del café o blend. Elegí la sugerencia con **Tab** o un clic e ingresá los kg. Otro **Tab** abre el siguiente renglón.
3. Terminá con **Agregar pedido**. Si repetís un producto, sus cantidades se suman en la grilla al regenerar.

Abrí un pedido de la lista para ver sus renglones. Usá **Editar pedido → Guardar pedido** para cambiarlo o **Borrar** para eliminarlo. **Limpiar pedidos** borra toda la lista tras confirmar.

## Actualizar la grilla y el stock

- Abrí **Ver totales**. Cargá el **Stock actual** por producto en kg de tostado y, si corresponde, el **Stock necesario** que querés conservar tras cubrir los pedidos. Una celda vacía vale cero.
- Podés editar celdas, pegar bloques de números o usar **+ Agregar columna vacía**. La **×** quita una columna de la grilla.
- **Totales de pedidos desactualizados** aparece cuando agregás, editás o borrás un pedido guardado. Los cambios directos en la grilla se reflejan en el cálculo de tueste.
- Usá **regenerar** en ese aviso o **Tueste → Ver cálculo de tueste → Regenerar**. Ambas acciones reemplazan las columnas y cantidades editadas a mano por los pedidos guardados, y vuelven a proponer las bachas.

En la barra superior, **Kg a tostar** es la diferencia entre los kg pedidos y el stock actual total, con un mínimo de cero.

## Respaldo

**Exportar respaldo** descarga un archivo JSON. Para recuperarlo, usá **Importar**, elegí el archivo y confirmá el reemplazo de la planificación actual.
