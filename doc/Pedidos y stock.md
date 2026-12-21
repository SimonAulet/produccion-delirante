# Pedidos y stock

**Pedidos y stock**, **Stock inicial** y **Stock tostador** comparten el resumen superior. La cantidad y los kg de pedidos incluyen **Stock tostador**. **Kg a tostar** muestra cuántos kg tostados faltan según el cálculo por café de la grilla.

El servidor local guarda la planificación en su base D1. **Exportar respaldo** descarga una copia en JSON de la planificación actual. **Importar** recupera una copia y reemplaza la planificación actual tras confirmar.

La planificación abre en la jornada de hoy según la hora de Buenos Aires. Al cambiar de fecha o confirmar **Reiniciar producción**, la jornada anterior queda disponible en **Historial**. La nueva jornada conserva el pedido **Stock tostador**, empieza con el stock inicial en cero y regenera el plan de tueste. Los lotes quedan con la fecha de hoy y el número vacío. Al avanzar a otra jornada se descartan las ediciones de formularios que todavía estén sin guardar.

Los casilleros decimales aceptan punto o coma. Al salir del campo, `12,5` queda escrito como `12.5`, y `23.` o `23,` quedan como `23`. Los valores inválidos se marcan en rojo con el aviso **Formato inválido**. Los casilleros de la grilla guardan los cambios válidos al salir del campo.

## Pedidos y stock

La lista muestra el nombre y el peso total en kg de cada pedido. **Cargar pedido** abre el editor y **Agregar pedido** guarda el pedido en la lista. Elegí un producto de **Configuración → Productos**. Para el granel activo, ingresá kg con punto o coma si hace falta. Para bolsas y productos de **No-café**, ingresá unidades enteras. Los productos de **No-café** aparecen en la ficha del pedido y aportan cero kg a Totales y Tueste. El buscador muestra sugerencias que se pueden elegir con **Tab** o con un clic. Desde el campo de cantidad, **Tab** abre otro renglón.

Al abrir un pedido guardado se ven los productos con su cantidad y las opciones **Editar pedido** y **Borrar**. **Guardar pedido** aplica las ediciones al pedido abierto. **Limpiar pedidos** conserva **Stock tostador** y borra los demás pedidos tras confirmar. Los pedidos anteriores al catálogo de fraccionados se muestran como granel con los kg que tenían guardados.

**Actualizar stock inicial** abre la misma carga que en **Stock inicial**. **Imprimir pedidos** descarga el PDF de la lista que figura en **Impresión**.

**Ver totales** muestra los blends en las primeras filas. En cada fila, **Stock necesario directo** suma los kg pedidos, incluido **Stock tostador**. **Stock necesario blends** muestra los kg de ese café que requiere el faltante de los blends. **Falta producir** y **Excedente** comparan ambas necesidades con el stock inicial. Las columnas de pedidos quedan a la derecha, con su propio desplazamiento horizontal. En pantallas angostas se muestran debajo del bloque de cálculos.

Las cantidades se pueden editar o pegar desde una planilla. Una celda vacía vale cero. Tres bolsas de 250 g cuentan como 0,75 kg de su café o blend. **+ Agregar columna vacía** agrega una columna manual y **×** quita la columna correspondiente. Las ediciones directas en la grilla actualizan el cálculo de tueste.

Al agregar, editar o borrar pedidos guardados, aparece el aviso **Totales de pedidos desactualizados** y se marcan en amarillo **Pedidos y stock** y **Tueste**. **Regenerar**, tanto en el aviso como en la grilla, reconstruye las columnas a partir de los pedidos guardados y suma sus kg por café o blend. También vuelve a armar la lista de **Impresión**. Conserva **Stock inicial** y **Stock tostador**. **Tueste** sigue marcado hasta regenerar las bachas en **Plan de tueste**.

## Portal Mayorista

En el servidor local, **Pedidos y stock → Portal Mayorista** abre una muestra con pedidos ficticios. Hacé clic en la fila de **#348** para abrir el detalle de Nemo Café. La ventanita muestra **Blend Delirante 3 kg** y **8 unidades**, igual que un pedido propio. Tildá los pedidos listos y usá **Importar seleccionados** para agregarlos a la jornada activa. Después, usá **Regenerar** desde **Pedidos y stock** para actualizar los totales y la impresión.

En **Configuración** podés agregar y borrar productos y presentaciones del registro mayorista. Si borrás una entrada que aparece en un pedido del portal, ese renglón queda **Sin vincular**. Podés volver a vincularlo desde el pedido.

La configuración también incluye equivalencias de muestra para tres presentaciones de **Blend de la Casa**, un café de Brasil, un descafeinado y vasos. **Origen de temporada · 500 g** queda sin vincular para probar el buscador. Podés editar o borrar estas entradas desde la web. El visor web muestra dos pedidos ficticios en el modo `web-demo`. Al conectar el portal real, cambiá `WHOLESALE_MODE` a `live` para usar el conector con el mismo registro de equivalencias.

Para hacer un vínculo, desplegá **Buscar en catálogo** o escribí parte del nombre para filtrar. **Agregar al catálogo** abre un formulario para crear un **Café fraccionado**, con el café o blend y su peso por unidad, o un **No-café**, con su nombre. Al guardar, el nuevo producto aparece como sugerencia para vincular. Los vínculos y el registro de importaciones se guardan en D1 entre jornadas.

Para conectar un portal, usá [el JSON de muestra](../src/portal-mayorista-muestra.json) como ejemplo del formato que devuelve [el adaptador](../src/portal-mayorista.mjs). `source` identifica la plataforma. Cada variante tiene un ID estable, producto, presentación y unidad (`bolsa`, `kg` o `unidad`). Las bolsas incluyen `weightKg`. Cada pedido trae su ID estable para detectar duplicados, el número visible tal como llega, fecha `AAAA-MM-DD`, hora `HH:MM`, cliente, estado (**Pendiente**, **Preparando** o **Despachado**), tipo y renglones con ID de variante y cantidad. La app calcula el total a preparar con las cantidades y los pesos.

En modo `live`, el conector lee la API de solo lectura del portal (`/api/public/produccion/pedidos`), que devuelve solo los pedidos de café del día en hora de Buenos Aires, sin precios ni datos de facturación. Configurá `PORTAL_MAYORISTA_URL` y el secreto `PORTAL_MAYORISTA_TOKEN`; en local van en `.dev.vars`, que Git ignora. En producción, `wrangler.jsonc` ya trae el modo `live` y la URL del portal; la clave se carga una sola vez con `npx wrangler secret put PORTAL_MAYORISTA_TOKEN --env production`. Sin esa clave, la sección muestra **Falta configurar la conexión con el Portal Mayorista.** y el resto de la aplicación sigue funcionando. Los productos reales del portal se vinculan en **Configuración**. **Actualizar** vuelve a pedir la lista y muestra la hora de la última consulta. Los pedidos ya importados aparecen como **Ya importado**.

## Impresión

En **Pedidos y stock → Impresión**, cada pedido aparece desplegado como un ticket editable. Podés cambiar su nombre, **Ítem**, **Cantidad** y **Unidad**. La cantidad y la unidad se editan por separado. Por ejemplo, si cambiás **kg** por **un.**, el PDF usa **un.** con el mismo número. La fecha del día aparece en todas las fichas.

Usá **+ Agregar pedido** para sumar un ticket, **+ Agregar ítem** para sumar un renglón y **Quitar pedido** para retirarlo de la tanda. Los cambios se guardan en la jornada y se aplican solo al PDF. **Regenerar**, en **Pedidos y stock**, reemplaza la tanda con los pedidos guardados y pone primero a **Stock tostador** si tiene cantidades cargadas.

**Imprimir pedidos** descarga un solo PDF para la Epson, con una página de 72 mm de ancho por pedido. El largo de cada página se ajusta al contenido y deja espacio al pie. Cada página lleva el nombre del pedido y la fecha del día según la hora de Buenos Aires. Los números se alinean a la derecha y las unidades (**kg** o **un.**) arrancan en una posición fija.

## Stock inicial

Cada café o blend muestra una fila editable por fecha y lote. Para sumar un lote, completá la fecha, el número y los kilos en la fila vacía. Para aplicar una diferencia al saldo de un lote, cargala en **Ajuste** y tocá **+** o **Enter**. Los kilos del stock se redondean hacia arriba a dos decimales.

**Actualizar stock inicial** abre una carga con café, fecha, lote y peso en cada renglón. Cada renglón nuevo copia la fecha y el lote del anterior. **Tab** recorre los cuatro campos. Con **Enter** podés pasar del café al peso. Desde el peso, **Tab** y **Enter** llevan al siguiente café. **Guardar** reemplaza el stock inicial con esta carga.

El stock inicial empieza en cero al abrir una nueva jornada y se conserva al usar **Regenerar**. Usá **Vaciar** para ponerlo en cero durante la jornada.

## Stock tostador

Es el primer pedido de la jornada y se carga con los valores de la jornada anterior. Para editarlo, abrilo desde la lista de pedidos, desde la pestaña **Stock tostador** o editá su columna en **Ver totales**. Los cambios se guardan al salir de la celda. Una celda vacía vale cero y la columna queda disponible para la próxima carga.
