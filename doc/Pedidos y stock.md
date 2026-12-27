# Pedidos y stock

**Pedidos y stock**, **Stock inicial** y **Stock tostador** comparten el resumen superior. La cantidad y los kg de pedidos incluyen **Stock tostador** cuando está habilitado. **Kg a tostar** muestra cuántos kg tostados faltan según el cálculo por café de la grilla.

El servidor local guarda la planificación en su base D1. **Exportar respaldo** descarga una copia en JSON de la planificación actual. **Importar** recupera una copia y reemplaza la planificación actual tras confirmar.

La planificación abre en la jornada de hoy según la hora de Buenos Aires. Al cambiar de fecha, la jornada anterior queda disponible en **Historial** si la producción tiene sus lotes cargados. Desde ahí podés abrirla con **Editar jornada** y volver con **Volver a hoy**. **Reiniciar producción** descarta la jornada actual, carga **Stock tostador** desde la plantilla y calcula un nuevo plan de tueste con el stock inicial en cero.

Los casilleros decimales aceptan punto o coma. Al salir del campo, `12,5` queda escrito como `12.5`, y `23.` o `23,` quedan como `23`. Los valores inválidos se marcan en rojo con el aviso **Formato inválido**. Los casilleros de la grilla guardan los cambios válidos al salir del campo.

## Pedidos y stock

La lista muestra el nombre y el peso total en kg de cada pedido. **Cargar pedido** abre el editor y **Agregar pedido** guarda el pedido en la lista. Elegí un producto de **Configuración → Productos**. Para el granel activo, ingresá kg con punto o coma si hace falta. Para bolsas y productos de **No-café**, ingresá unidades enteras. Los productos de **No-café** aparecen en la ficha del pedido y aportan cero kg a Totales y Tueste. El buscador muestra sugerencias que se pueden elegir con **Tab** o con un clic. Desde el campo de cantidad, **Tab** abre otro renglón.

Al abrir un pedido guardado se ven los productos con su cantidad y las opciones **Editar pedido** y **Borrar**. **Guardar pedido** aplica las ediciones al pedido abierto. **Limpiar pedidos** conserva **Stock tostador** y borra los demás pedidos tras confirmar. Los pedidos anteriores al catálogo de fraccionados se muestran como granel con los kg que tenían guardados.

**Actualizar stock inicial** abre la misma carga que en **Stock inicial**. **Imprimir pedidos** descarga el PDF de la lista que figura en **Impresión**.

**Ver totales** muestra los blends en las primeras filas. En cada fila, **Stock necesario directo** suma los kg pedidos, incluido **Stock tostador**. **Stock necesario blends** muestra los kg de ese café que requiere el faltante de los blends. **Falta producir** y **Excedente** comparan ambas necesidades con el stock inicial. Las columnas de pedidos quedan a la derecha, con su propio desplazamiento horizontal. En pantallas angostas se muestran debajo del bloque de cálculos.

La grilla es de solo lectura y se actualiza al guardar los pedidos. Tres bolsas de 250 g cuentan como 0,75 kg de su café o blend. Para cambiar cantidades, abrí el pedido correspondiente. El plan de bachas se puede revisar o regenerar desde **Tueste**.

## Portal Mayorista

En el servidor local, **Pedidos y stock → Portal Mayorista** abre una muestra con pedidos ficticios. Hacé clic en la fila de **#348** para abrir el detalle de Nemo Café. La ventanita muestra **Blend Delirante 3 kg** y **8 unidades**, igual que un pedido propio. Tildá los pedidos listos y usá **Importar seleccionados** para agregarlos a la jornada activa. Si un pedido ya se importó en otra jornada, la app pide confirmación para crear un pedido nuevo.

En **Configuración** aparecen automáticamente los productos y presentaciones que devuelve el portal. Primero aparecen los que están **Sin vincular**, después los vinculados a **Café** y luego a **No-café**, en el orden del catálogo interno. **Agregar producto** permite guardar un vínculo antes de que llegue un pedido y requiere elegir un producto del catálogo local. Los vínculos guardados siguen visibles aunque la presentación deje de llegar desde el portal.

**Exportar vínculos** descarga un JSON para respaldar las equivalencias o llevarlas de la demo a la web. **Importar vínculos** busca coincidencias en el catálogo de destino por nombre, tipo, café o blend y peso de la presentación. Si falta un producto, elegí **Crear producto interno** o **Descartar vínculo** antes de confirmar. Para crear un café fraccionado, su café o blend debe existir en el destino. Al confirmar, el resultado reemplaza las equivalencias actuales.

La configuración también incluye equivalencias de muestra para tres presentaciones de **Blend de la Casa**, un café de Brasil, un descafeinado y vasos. **Origen de temporada · 500 g** queda sin vincular para probar el buscador. Podés editar o desvincular estas equivalencias desde la web. El visor web muestra dos pedidos ficticios en el modo `web-demo`. Al conectar el portal real, cambiá `WHOLESALE_MODE` a `live` para usar el conector con las mismas equivalencias.

En el detalle de un pedido, cada producto sin vínculo muestra su presentación y cantidad. **Vincular** abre la misma ventana que **Agregar producto** en Configuración, con los datos del portal completos. Escribí en **Producto interno** para buscar en el catálogo o usá **Crear producto interno** para dar de alta un **Café fraccionado** o un **No-café**. Al crearlo desde esa ventana, queda seleccionado para que confirmes con **Guardar vínculo**. En Configuración también podés buscar o crear un producto interno desde la fila de cada presentación. Los vínculos y el registro de importaciones se guardan en D1 entre jornadas.

Para conectar un portal, usá [el JSON de muestra](../src/portal-mayorista-muestra.json) como ejemplo del formato que devuelve [el adaptador](../src/portal-mayorista.mjs). `source` identifica la plataforma. Cada variante tiene un ID estable, producto, presentación y unidad (`bolsa`, `kg` o `unidad`). Las bolsas incluyen `weightKg`. Cada pedido trae su ID estable para detectar duplicados, el número visible tal como llega, fecha `AAAA-MM-DD`, hora `HH:MM`, cliente, estado (**Pendiente**, **Preparando** o **Despachado**), tipo y renglones con ID de variante y cantidad. Puede traer `notes`, la nota que dejó el cliente, que se ve en el detalle y se guarda con el pedido al importarlo. La app calcula el total a preparar con las cantidades y los pesos.

En modo `live`, el conector lee la API de solo lectura del portal (`/api/public/produccion/pedidos`), que devuelve los pedidos de los últimos 30 días en hora de Buenos Aires, del más nuevo al más viejo. Incluye café y adicionales (azúcar, edulcorante, vasos y demás), sin precios ni datos administrativos. En las notas, el portal reemplaza importes, CUIT y teléfonos por **[dato omitido]**. La API solo admite lecturas: nada de lo que se haga en esta app modifica el portal. Los adicionales se vinculan una sola vez, como **No-café**; hasta entonces, los pedidos que los incluyen figuran **Sin vincular**. Configurá `PORTAL_MAYORISTA_URL` y el secreto `PORTAL_MAYORISTA_TOKEN`; en local van en `.dev.vars`, que Git ignora. En producción, `wrangler.jsonc` ya trae el modo `live` y la URL del portal; la clave se carga una sola vez con `npx wrangler secret put PORTAL_MAYORISTA_TOKEN --env production`. Sin esa clave, la sección muestra **Falta configurar la conexión con el Portal Mayorista.** y el resto de la aplicación sigue funcionando. Los productos reales del portal se vinculan en **Configuración**. **Actualizar** vuelve a pedir la lista y muestra la hora de la última consulta. Los pedidos ya importados aparecen como **Ya importado**.

## Impresión

En **Pedidos y stock → Impresión**, cada pedido aparece desplegado como un ticket editable. Podés cambiar su nombre, **Ítem**, **Cantidad** y **Unidad**. La cantidad y la unidad se editan por separado. Por ejemplo, si cambiás **kg** por **un.**, el PDF usa **un.** con el mismo número. La fecha del día aparece en todas las fichas.

Usá **+ Agregar pedido** para sumar un ticket, **+ Agregar ítem** para sumar un renglón y **Quitar pedido** para retirarlo de la tanda. Los cambios se guardan en la jornada y se aplican solo al PDF. **Restablecer** reemplaza la tanda con los pedidos guardados y pone primero a **Stock tostador** si tiene cantidades cargadas.

**Imprimir pedidos** descarga un solo PDF para la Epson, con una página de 72 mm de ancho por pedido. El largo de cada página se ajusta al contenido y deja espacio al pie. Cada página lleva el nombre del pedido y la fecha del día según la hora de Buenos Aires. Los números se alinean a la derecha y las unidades (**kg** o **un.**) arrancan en una posición fija.

## Stock inicial

Cada café o blend muestra una fila editable por fecha y lote. Para sumar un lote, completá la fecha, el número y los kilos en la fila vacía. Para aplicar una diferencia al saldo de un lote, cargala en **Ajuste** y tocá **+** o **Enter**. Los kilos del stock se redondean hacia arriba a dos decimales.

**Actualizar stock inicial** abre una carga con café, fecha, lote y peso en cada renglón. Cada renglón nuevo copia la fecha y el lote del anterior. **Tab** recorre los cuatro campos. Con **Enter** podés pasar del café al peso. Desde el peso, **Tab** y **Enter** llevan al siguiente café. **Guardar** reemplaza el stock inicial con esta carga.

El stock inicial empieza en cero al abrir una nueva jornada y se conserva al usar **Regenerar**. Usá **Vaciar** para ponerlo en cero durante la jornada.

## Stock tostador

Es el primer pedido de la jornada. Hacé clic en la lista para abrir el editor. **No usar** lo deja en gris, fuera de los totales, el cálculo de tueste y el fraccionado. **Usar** vuelve a incluir el pedido con los renglones guardados.

**Usar plantilla** reemplaza los renglones con los kilos guardados en **Pedidos y stock → Stock tostador** y conserva el estado de uso del pedido. Al abrir una nueva jornada o usar **Reiniciar producción**, el pedido se carga desde la plantilla y queda habilitado. **Regenerar** usa el pedido tal como está guardado para recalcular el plan de tueste.
