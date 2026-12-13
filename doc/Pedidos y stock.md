# Pedidos y stock

Las tres pestañas comparten el resumen superior, que muestra la cantidad de pedidos, los kg pedidos, los kg en stock y los **Kg a tostar**. Este último valor resta el stock actual total a los kg pedidos, con un mínimo de cero.

El servidor local guarda la planificación en su base D1. **Exportar respaldo** descarga una copia en JSON de la planificación actual. **Importar** recupera una copia y reemplaza la planificación actual tras confirmar.

La planificación abre en la jornada de hoy según la hora de Buenos Aires. Al cambiar de fecha, o al confirmar **Reiniciar producción**, la jornada anterior queda disponible en **Historial**. La nueva jornada empieza con los pedidos vacíos, el stock actual en cero, los lotes con la fecha de hoy y el número vacío, y el plan de tueste regenerado con el stock necesario vigente. Al avanzar a otra jornada se descartan las ediciones de formularios que todavía estén sin guardar.

Los casilleros decimales aceptan punto o coma. Al salir del campo, `12,5` queda escrito como `12.5`, y `23.` o `23,` quedan como `23`. Los valores inválidos se marcan en rojo con el aviso **Formato inválido**. Los casilleros de la grilla guardan los cambios válidos al salir del campo.

## Pedidos y stock

La lista muestra el nombre y el peso total en kg de cada pedido. **Cargar pedido** abre el editor y **Agregar pedido** guarda el pedido en la lista. Elegí un producto de **Configuración → Productos**. Para el granel activo, ingresá kg con punto o coma si hace falta. Para bolsas y productos de **No-café**, ingresá unidades enteras. Los productos de **No-café** aparecen en la ficha del pedido y aportan cero kg a Totales y Tueste. El buscador muestra sugerencias que se pueden elegir con **Tab** o con un clic. Desde el campo de cantidad, **Tab** abre otro renglón.

Al abrir un pedido guardado se ven los productos con su cantidad y las opciones **Editar pedido** y **Borrar**. **Guardar pedido** aplica las ediciones al pedido abierto. **Limpiar pedidos** borra toda la lista tras confirmar. Los pedidos anteriores al catálogo de fraccionados se muestran como granel con los kg que tenían guardados.

**Actualizar stock** abre la misma carga que en **Stock actual**. **Imprimir pedidos** e **Imprimir etiquetas** abren el aviso **Falta implementar**.

**Ver totales** muestra los blends primero, una columna por pedido y ambos stocks por café o blend. La grilla expresa todo en kg. Por ejemplo, tres bolsas de 250 g cuentan como 0,75 kg de su café o blend. Las cantidades se pueden editar o pegar desde una planilla. Una celda vacía vale cero. **+ Agregar columna vacía** agrega una columna manual y **×** quita la columna correspondiente. Las ediciones directas en la grilla actualizan el cálculo de tueste.

Al agregar, editar o borrar pedidos guardados, aparece el aviso **Totales de pedidos desactualizados** y se marcan en amarillo **Pedidos y stock** y **Tueste**. **Regenerar**, tanto en el aviso como en la grilla, reconstruye las columnas a partir de los pedidos guardados y suma sus kg por café o blend. Reemplaza las ediciones manuales de la grilla y conserva ambos stocks. **Tueste** sigue marcado hasta regenerar las bachas en **Plan de tueste**.

## Stock actual

La pestaña muestra los kg de café tostado disponibles por producto. Editar una celda fija el saldo de ese producto y lo guarda automáticamente. Una celda vacía vale cero. **Vaciar** deja en cero todos los saldos de esta pestaña.

**Actualizar stock** abre un buscador de cafés y blends. **Guardar** reemplaza todo el stock actual con las cantidades ingresadas en kg. Si Brasil aparece en dos renglones de 3 kg y 5 kg, queda en **8 kg**. Los cafés y blends omitidos quedan en cero. Guardar la carga vacía deja todo el stock actual en cero.

El botón **+**, junto al saldo de cada producto, aplica un ajuste a ese saldo. Si Brasil tiene 12 kg, un ajuste de `1.3` lo deja en 13,3 kg y uno de `-2` lo deja en 10 kg. **Stock actual** admite saldos negativos. Si el saldo queda en `-3`, el cálculo de tueste incluye 3 kg para cubrir ese faltante.

## Stock necesario

La pestaña muestra los kg que se quieren conservar por producto después de cubrir los pedidos. Editar una celda fija ese objetivo y lo guarda automáticamente. Una celda vacía vale cero. **Vaciar** deja en cero todos los objetivos de esta pestaña.

En **Ver totales**, la grilla compara el stock actual de cada producto con la suma de los pedidos y el stock necesario. **Falta producir** muestra cuántos kg faltan para cubrir esa suma. **Excedente** muestra cuántos kg quedan por encima.
