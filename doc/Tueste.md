# Tueste

1. **Ver cálculo de tueste** muestra el verde necesario y las bachas equivalentes por café a partir de la base. Refleja las ediciones hechas directamente en la grilla de Pedidos.
2. **Regenerar**, en **Plan de tueste**, reconstruye los totales y la lista de impresión de Pedidos, recalcula las bachas y vuelve a armar las impresiones de Tueste. Reemplaza las ediciones manuales de esos datos.
3. Si cambia el cálculo de un café, su tarjeta muestra **Plan para revisar**. La diferencia en kg tostados se actualiza con las bachas que habías elegido.
4. Al editar el número grande de una tarjeta, confirmá con **Enter** o salí del campo. El ticket de producción y las etiquetas se actualizan con el plan vigente. Podés descargarlos desde **Imprimir tueste** para la Epson e **Imprimir etiquetas** para la Zebra.

## Impresión

**Restablecer** reconstruye el ticket y las etiquetas a partir de las bachas del plan vigente. Toma la fecha y el número del lote **General** y reemplaza los cambios hechos en las impresiones. Las ediciones de esta pestaña se conservan al navegar o recargar la app, hasta que cambien las bachas o los datos del lote que se imprime.

**Producción** permite editar fecha y lote, y agregar, editar o quitar filas. El ticket tiene **72 mm de ancho**, muestra la carga de verde junto al café y suma las bachas al pie. El marco de rayitas marca el final para el corte de la Epson.

**Etiquetas** permite editar el texto de **Línea 1** y **Línea 2**, y agregar o quitar filas. Genera una etiqueta por bacha. El PDF usa letra de tamaño fijo y páginas de **107 × 30 mm**. Imprimilo a **Tamaño real (100 %)**.

El cálculo usa primero el stock de cada blend para cubrir sus pedidos, incluido **Stock tostador**. El faltante del blend se reparte entre sus cafés según la receta. Para cada café, se suman esas cantidades y los pedidos directos, incluido **Stock tostador**, y se descuenta el stock tostado disponible una sola vez.

## Lotes y fechas

En **Plan de tueste**, **Ingresar lote** aparece con el color de advertencia de **Regenerar** cuando el lote **General** está vacío. Una vez cargado, el botón pasa a **Actualizar lotes**. La ventana muestra los mismos lotes, números y fechas que **Lotes y fechas**. Usá **Guardar lotes** para aplicar los cambios.

Los cambios en **Lotes y fechas** se guardan automáticamente. Cuando cambia el número o la fecha que se imprime del lote **General**, se actualizan el ticket y las etiquetas con las bachas vigentes.

**Reiniciar lotes** deja vacío el número de todos los lotes y guarda la fecha de hoy según la hora de Buenos Aires. Se conservan los nombres y las asignaciones a cafés y blends.
