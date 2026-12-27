# Base de datos de Producción

Diseño para Cloudflare D1. La jornada agrupa el trabajo del día. Los registros se vinculan por ID permanente, salvo los lotes, que se identifican por su número.

## Jornada e historial

- `jornadas` guarda ID, fecha de Buenos Aires, apertura, cierre y revisión. Puede guardar en JSON los ajustes temporales de planificación.
- **Cambio de fecha.** Al abrir la siguiente jornada, guardar la anterior tal como quedó. Los pedidos pasan a resueltos y el tueste y el fraccionado a realizados. Los estados son internos y el cierre es automático.
- **Falta de lote.** Si a una producción del día le falta el número de lote, descartar la jornada completa al cambiar de fecha. Los tipos de lote sin uso pueden quedar vacíos.
- **Reiniciar producción** descarta el trabajo actual sin generar historial. La nueva jornada abre con **Stock tostador** habilitado y cargado desde la plantilla.
- **Historial** permite editar jornadas anteriores desde la app. Una corrección se guarda en esa jornada, con sus valores históricos.

## Configuración y lotes

| Registro | Datos principales |
|---|---|
| Cafés | Nombre, merma, kg de verde por bacha y tipo de lote |
| Blends y recetas | Nombre, tipo de lote y versiones de receta con vigencia, cafés y porcentajes |
| Productos | Nombre, granel, bolsa o accesorio, café o blend asociado y peso unitario cuando corresponda |
| Tipos de lote | Uso configurable, por ejemplo Tueste Gral, Blend D! o Blend Navidad |
| Lotes | Número de texto único para siempre y clave primaria, fecha, uso y jornada de origen si se conoce |

Desactivar las referencias en desuso y conservar sus IDs. Varios cafés pueden compartir lote. Al corregir un número, actualizar sus referencias en cascada. Se puede planificar antes de cargarlo.

## Pedidos

- Cada **pedido** tiene un número interno único, consecutivo desde 1. Se asigna al guardar o importar, se conserva al cerrar la jornada y no se reutiliza. También se guardan la jornada, la fecha, el nombre, el destinatario y el estado. Stock tostador se identifica como reposición propia y queda fuera de la numeración.
- Cada **renglón** tiene ID, pedido, producto, cantidad, unidad y los datos vigentes al pedirlo (nombre, café o blend y peso unitario). **Totales** es de solo lectura y se calcula desde los pedidos. Para cambiar cantidades se edita el pedido.
- Cada plataforma mantiene sus equivalencias de productos. **Importaciones** vincula plataforma, ID externo, pedido interno y fecha. Cada reimportación crea un pedido interno con un número nuevo, incluso dentro de la misma jornada. Las importaciones anteriores conservan su referencia externa.

## Producción

| Registro | Una fila por | Datos |
|---|---|---|
| Stock inicial | Jornada, café o blend y lote | Kg disponibles al inicio |
| Tueste | Jornada, café y lote | Bachas del plan final, carga y merma de ese día, kg de verde y tostado |
| Fraccionado | Renglón de pedido y lote | Unidades o kg asignados. Cada bolsa lleva un solo lote |
| Composición de blend | Blend, lote resultante, café y lote de origen | Versión de receta y kg aportados |

El peso oficial tostado es `bachas × kg por bacha × (1 − merma)`, con la merma en fracción. Cambiar la configuración conserva los kilos históricos. Se da por vendido todo el tueste del día, incluso sin pedidos registrados. El stock inicial se carga cada día.

Cada combinación de blend y lote tiene una única composición compartida por todos los pedidos. La impresión toma los datos de trabajo y sus ediciones solo afectan la salida impresa.

## Relaciones y ampliaciones

```mermaid
flowchart LR
    A[Portales] --> I[Importaciones] --> P[Pedidos]
    D[Destinatarios] --> P --> R[Renglones]
    C[Catálogo] --> R --> F[Fraccionado]
    L[Lotes] --> T[Tueste]
    L --> S[Stock inicial] --> F
    L --> F
    L --> B[Composición de blend]
    V[Recetas versionadas] --> B
    F -.-> E[Envasado] -.-> X[Cajas] -.-> Y[Despacho]
```

A futuro se podrán incorporar locales y clientes individuales, canal de origen, estados visibles, movimientos automáticos de stock, visor de estadísticas y logística. Para el visor, distinguir kilos pedidos de kilos tostados y contemplar las reimportaciones al analizar demanda por cliente.
