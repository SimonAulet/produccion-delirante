# Pedidos y stock

El resumen superior reúne los pedidos, el stock inicial y el stock tostador. Cuando **Stock tostador** está habilitado, suma a la cantidad y al peso de los pedidos. **Kg a tostar** muestra cuánto café tostado falta producir.

La app abre la jornada de hoy según la hora de Buenos Aires. Al cambiar de día, la jornada anterior queda en **Historial** si tiene cargados los lotes de la producción. **Editar jornada** permite hacer correcciones y **Volver a hoy** abre la jornada actual.

**Exportar respaldo** descarga una copia de la planificación. Para recuperar una copia, **Importar** muestra una confirmación antes de reemplazar la planificación actual. **Reiniciar producción** descarta el trabajo de la jornada, pone el stock inicial en cero y carga **Stock tostador** desde la plantilla.

## Pedidos

La lista muestra el número interno, el nombre y el peso de cada pedido. **Cargar pedido** abre el formulario para elegir los productos y sus cantidades. El granel se carga en kilos, con punto o coma decimal. Las bolsas y los productos **No-café** se cargan en unidades enteras. Los productos **No-café** figuran en el pedido sin sumar kilos al plan de tueste.

El buscador muestra sugerencias al escribir. Las sugerencias se pueden elegir con **Tab** o con un clic. Desde la cantidad, **Tab** abre el siguiente renglón. **Agregar pedido** guarda el pedido y le asigna su número interno.

Para cambiar cantidades o quitar un pedido, se abre su ficha desde la lista y se usa **Editar pedido** o **Borrar**. **Limpiar pedidos** borra todos los pedidos de la jornada tras confirmar y conserva **Stock tostador**.

**Ver totales** muestra cuántos kilos necesita cada café o blend y los compara con el stock inicial. Por ejemplo, tres bolsas de 250 g suman 0,75 kg. Las cantidades de la grilla se calculan al guardar los pedidos. El plan de bachas se revisa desde **Tueste**.

## Portal Mayorista

El Portal Mayorista muestra los pedidos del portal y sus notas. Para incorporarlos a la jornada de producción, se usa **Importar seleccionados**.

### Elegir pedidos para importar

- Desde **Pedidos → Importar mayoristas** se abre una ventana con los pedidos pendientes.
- Desde **Pedidos y stock → Portal Mayorista** se ve la lista de los últimos 30 días. **Estado** permite elegir **Todos**, **Pendiente** o **Despachado**. **Actualizar** vuelve a consultar la lista.

En ambas vistas, un clic en la fila tilda o destilda un pedido listo. Un clic en el número abre su detalle y conserva la selección. Si falta vincular algún producto, la fila abre el detalle para resolverlo. Cuando la cantidad pedida no coincide con la presentación interna, el detalle muestra **Revisar cantidad**.

Cada importación agrega un pedido a la jornada, con el siguiente número interno. Su ficha conserva el número original bajo **Pedido del portal**. La columna **Importación** muestra la fecha más reciente. Si se vuelve a importar el mismo pedido, ambos quedan en la lista con números internos distintos y la misma referencia al portal.

### Vincular productos

Un vínculo indica qué producto del catálogo interno corresponde a un producto y una presentación del portal. En el detalle del pedido, los ítems sin vínculo muestran su presentación, su cantidad y el botón **Vincular**. Para elegir el producto interno, se escribe su nombre, se elige una sugerencia y se usa **Guardar vínculo**. El buscador ofrece **Café fraccionado** y **No-café**.

**Crear producto interno** permite dar de alta el producto en ese momento. Al volver a la ventana de vínculo, el producto nuevo queda seleccionado para confirmar con **Guardar vínculo**.

En **Portal Mayorista → Configuración**, los productos **Sin vincular** aparecen primero. Debajo están **Café** y **No-café**, en el orden del catálogo interno. Los vínculos se conservan entre jornadas. **Agregar producto** permite preparar un vínculo antes de recibir el primer pedido de esa presentación.

### Respaldar o trasladar los vínculos

**Exportar vínculos** descarga una copia de las equivalencias. Sirve como respaldo y también permite llevarlas de la demo a la web. **Importar vínculos** revisa la copia antes de reemplazar los vínculos actuales.

Para los productos internos que faltan, la revisión ofrece **Crear producto interno** cuando puede completarse el alta, o **Descartar vínculo**. Para crear un fraccionado, el café o blend correspondiente debe existir en el catálogo de destino.

## Impresión

**Pedidos y stock → Impresión** reúne los pedidos listos para la Epson. Cada ticket permite modificar el nombre, los ítems, las cantidades y las unidades de la impresión. Por ejemplo, cambiar la unidad de **kg** a **un.** conserva la cantidad escrita. Estas ediciones se aplican a la tanda de impresión.

**+ Agregar pedido** suma un ticket a la tanda y **+ Agregar ítem** suma un renglón. **Quitar pedido** retira el ticket de la tanda. **Restablecer** vuelve a armarla con los pedidos guardados y pone primero a **Stock tostador** si está en uso y tiene cantidades. **Imprimir pedidos** descarga un archivo para la Epson con una página por pedido.

## Stock inicial

La vista **Stock inicial** muestra los kilos disponibles por café o blend, fecha y lote. Para sumar un lote, se completan la fecha, el número y los kilos en la fila vacía. Para aumentar o reducir un saldo, se indica la diferencia en **Ajuste** y se usa **+** o **Enter**. Los saldos se redondean hacia arriba a dos decimales.

**Actualizar stock inicial** permite cargar varios lotes juntos. Cada renglón nuevo copia la fecha y el lote del anterior. **Tab** recorre los campos y **Enter** permite pasar del café al peso. Desde el peso, **Tab** o **Enter** abre el siguiente renglón. **Guardar** reemplaza el stock inicial con esta carga.

El stock inicial empieza en cero cada jornada y se conserva al usar **Regenerar**. Para volver a ponerlo en cero durante el día, se usa **Vaciar**.

## Stock tostador

**Stock tostador** es el pedido de reposición de la casa y aparece primero en la lista. Su ficha permite ajustar los kilos de reposición. **No usar** lo excluye de los totales, el tueste y el fraccionado. **Usar** vuelve a incluirlo con las cantidades guardadas.

**Usar plantilla** repone las cantidades de la plantilla y conserva el estado de uso. Al abrir una jornada nueva o reiniciar la producción, **Stock tostador** se carga desde la plantilla y queda habilitado. **Regenerar** usa las cantidades guardadas en la jornada para volver a calcular el plan de tueste.
