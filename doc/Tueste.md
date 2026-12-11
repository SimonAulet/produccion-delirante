# Tueste

1. **Ver cálculo de tueste** muestra el verde necesario y las bachas equivalentes por café a partir de la base. Refleja las ediciones hechas directamente en la grilla de Pedidos.
2. **Regenerar**, en **Plan de tueste**, reemplaza las bachas de las tarjetas con cantidades enteras redondeadas hacia arriba a partir de la base actual. Podés editar el número grande de cada tarjeta.
3. Si cambian los pedidos guardados, **Regenerar todo**, en el aviso de Tueste, reconstruye primero la base desde esos pedidos y después vuelve a proponer las bachas. Este atajo reemplaza los ajustes manuales de la grilla y de las bachas.
4. Si cambia el cálculo de un café, su tarjeta muestra **Plan para revisar**. La diferencia en kg tostados se actualiza con las bachas que habías elegido. **Regenerar**, en el aviso **Plan de tueste desactualizado**, equivale a regenerar primero en **Pedidos y stock** y después en **Tueste**. Reemplaza las ediciones manuales de la grilla y de las bachas aunque los totales de pedidos ya estén al día.
5. Usá **Imprimir tueste** para imprimir las cantidades de las tarjetas y sus diferencias.

El cálculo usa primero el stock de cada blend para cubrir sus pedidos y su stock necesario. El faltante del blend se reparte entre sus cafés según la receta. Para cada café, se suman esas cantidades, los pedidos directos y su stock necesario, y se descuenta el stock tostado disponible una sola vez.

## Lotes y fechas

**Reiniciar lotes** deja vacío el número de todos los lotes y guarda la fecha de hoy según la hora de Buenos Aires. Se conservan los nombres y las asignaciones a cafés y blends.
