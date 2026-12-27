# Configuración

## Cafés

En la subpestaña **Cafés**, usá **+ Agregar café** o editá un café del listado. Poné la **Merma** en porcentaje (por ejemplo, `14` para 14 %) y la **Carga por bacha** en kg de café verde.

## Blends

1. Usá **+ Agregar blend** o editá uno existente.
2. Pulsá **+ Agregar café a la receta**, elegí el café e ingresá su porcentaje. Usá **Quitar** para sacar un ingrediente.
3. Revisá que la receta sume **100 %**.

## Productos

- **Café granel** muestra una fila por café o blend. La vinculación se actualiza con el catálogo de **Cafés**. El nombre parte de `Bolivia Granel`, por ejemplo, y podés cambiarlo. El tilde **Activo** decide si se ofrece para pedir. Borrá un nombre personalizado para volver al nombre por defecto.
- **Café fraccionado** reúne las bolsas. Escribí el nombre, elegí el café o blend e ingresá el peso de una unidad en kg, por ejemplo `0,25` para 250 g. La lista sigue el orden de **Café granel** y, dentro de cada café o blend, muestra las presentaciones de mayor a menor peso. Se cargan inicialmente presentaciones de 250 g, 1 kg y 3 kg, con Perú Caturra y Salvador B. Lavado solo como granel. Las altas y cambios en **Cafés** mantienen el listado de bolsas que guardaste.
- **No-café** reúne productos que solo necesitan un nombre. El catálogo inicial incluye **Azucar** y **Vasos**.

Los pedidos guardan el nombre, el café o blend y el peso que se usaron al cargarlos. Podés editar o quitar una presentación del catálogo y los pedidos existentes conservan esos datos.

**Exportar productos** descarga el catálogo guardado en JSON con los tres tipos de producto.

## Lotes

En **Lotes** se agregan, renombran o quitan los lotes que se pueden asignar a cafés y blends. **General** es permanente. Los números y las fechas se cargan en **Tueste → Lotes y fechas**.

## Quitar y guardar

- Para quitar un café, sacalo primero de las recetas que lo usan. Antes de quitar un café o blend, reasigná o quitá sus fraccionados y retiralo de los pedidos activos que lo incluyan. Su fila de granel se quita automáticamente.
- **Guardar cambios** guarda las ediciones de las tres subpestañas. Si cambiaste cafés o blends, revisá las tarjetas afectadas o usá **Tueste → Plan de tueste → Regenerar** para volver a proponer las bachas con la configuración guardada.
- Usá **Descartar** para deshacer los cambios de configuración que todavía no guardaste.
