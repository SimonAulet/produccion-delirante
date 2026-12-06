# Pedidos

Abrí `index.html` con Firefox. Los cambios se guardan en ese navegador para esa ubicación del archivo.

## Cargar un pedido

1. Hacé clic en **+ Cargar pedido** y poné un nombre.
2. Escribí parte del nombre del café o blend. Elegí la sugerencia con **Tab** o un clic e ingresá los kg. Otro **Tab** abre el siguiente renglón.
3. Terminá con **Agregar pedido**. Si repetís un producto, sus cantidades se suman en la grilla al regenerar.

Abrí un pedido de la lista para ver sus renglones. Usá **Editar pedido → Guardar pedido** para cambiarlo o **Borrar** para eliminarlo. **Limpiar pedidos** borra toda la lista tras confirmar.

## Actualizar la grilla y el stock

- En **Pedidos y stock → Ver totales**, los blends aparecen arriba. Podés editar las cantidades de los pedidos, pegar bloques de números o usar **+ Agregar columna vacía**. La **×** quita una columna.
- En el menú izquierdo, abrí **Stock actual** para editar los kg que tenés de cada producto. **Ingresar stock actual** abre una carga desde cero con el mismo buscador de cafés y blends que los pedidos. Al guardar, los productos omitidos quedan en cero.
- En **Stock necesario**, editá los kg que querés conservar tras cubrir los pedidos. La planilla abre con el último valor guardado. En ambos editores, una celda vacía vale cero.
- La grilla de totales muestra ambos stocks y los conserva al regenerar los pedidos.
- **Totales de pedidos desactualizados** aparece cuando agregás, editás o borrás un pedido guardado. Los cambios directos en la grilla se reflejan en el cálculo de tueste.
- Usá **Regenerar** en el aviso o en **Ver totales**. Ambos reconstruyen la base desde los pedidos guardados y reemplazan las columnas y cantidades editadas a mano. Para actualizar las bachas a partir de esa base, usá **Tueste → Plan de tueste → Regenerar**.
- La barra lateral marca en amarillo las etapas desactualizadas. Al cambiar un pedido, se marcan **Pedidos y stock** y **Tueste**. Al regenerar la base, queda marcado **Tueste** hasta regenerar el plan.

En la barra superior, **Kg a tostar** es la diferencia entre los kg pedidos y el stock actual total, con un mínimo de cero.

## Respaldo

**Exportar respaldo** descarga un archivo JSON. Para recuperarlo, usá **Importar**, elegí el archivo y confirmá el reemplazo de la planificación actual.
