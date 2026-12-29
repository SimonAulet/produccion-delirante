# Impresora Epson TM-T20II en Ubuntu

Instalación por USB en Ubuntu 24.04 de 64 bits para imprimir tickets en la Epson TM-T20II. La bobina es de **80 mm nominales** y el cabezal puede imprimir hasta **72 mm** de ancho. En la cola de Producción, el tamaño de papel configurado es **72 × 120 mm**. [Especificaciones de Epson](https://download4.epson.biz/sec_pubs/bs/pdf/TM-T20II_trg_en_revG.pdf#page=26)

## Instalar el controlador

1. Descargá y descomprimí **TM-T20II Software & Documents Disc 8.00** (`TM-T20II_CD800.zip`). El ZIP incluye el controlador **TM/BA Series Printer Driver for Linux 2.0.3.0** en `Linux/tmt-cups/`, aunque la ficha de descarga aparece bajo Windows. [Descarga oficial](https://download-center.epson.com/download/?module_id=a094385b-18b0-4fef-98df-c4e8467c981c%3A8.00&device_id=TM-T20II&os=WIN1164&region=US&language=en) · [Contenido del ZIP](https://download3.ebz.epson.net/dsc/f/03/00/14/98/77/114134c05de92825b2260a960beb6c384872bf56/ov_TM-T20II_CD800.pdf#page=1)
2. Apagá la impresora. Si descomprimiste el ZIP en `Descargas`, ejecutá estos comandos desde una terminal.

   ```sh
   cd "$HOME/Descargas/TM-T20II_CD800/Linux/tmt-cups" &&
     tar -xzf tmx-cups-2.0.3.0.tar.gz &&
     cd tmx-cups &&
     sudo ./install.sh
   ```

3. En el menú del instalador elegí **8 — Ubuntu 14.04 x86_64 (64 bit)**. Esa opción instala los paquetes de 64 bits del controlador y funcionó en Ubuntu 24.04.
4. Encendé la impresora. En CUPS, agregá la Epson USB o abrí la cola `TM-T20II` si ya existe y elegí el controlador **EPSON TM BA Thermal (rastertotmt)**. El comando `lpinfo -m | grep -i rastertotmt` permite comprobar que quedó disponible. [Administración local de CUPS](http://localhost:631/admin/)

## Configurar la impresión

En **CUPS → Impresoras → TM-T20II → Administración → Establecer opciones predeterminadas**, buscá estos ajustes. [Cola local de la Epson](http://localhost:631/printers/TM-T20II)

| Ajuste | Valor |
| --- | --- |
| Resolución | **203 × 203 dpi** |
| Maximum Band Width | **576 puntos** |
| Tamaño de papel único y predeterminado | **72 × 120 mm**, con **0,35 mm** de margen por lado |

En el diálogo de impresión, seleccioná la Epson y usá **Tamaño real (100 %)** o **Ninguno** en **Escalado de página**. El alto de cada PDF de producción depende de su contenido.

### Firefox y el margen mínimo

En Firefox para Linux, un formato térmico marcado **sin bordes** puede terminar como **A4** al pasar por GTK. En Producción esto hacía que saliera un recorte de papel corto y en blanco, incluso usando el diálogo de impresión del sistema. Chrome imprimía el mismo PDF correctamente. La variante de **72 × 120 mm con 0,35 mm de margen por lado** funcionó en Firefox y quedó como única opción de la cola. [Reporte de Mozilla para esta Epson](https://bugzilla.mozilla.org/show_bug.cgi?id=1893870#c20) · [Diagnóstico de Firefox y GTK](https://bugzilla.mozilla.org/show_bug.cgi?id=1914238#c18)

El margen se declara en el **PPD de CUPS**, en el área imprimible (`ImageableArea`). Si Firefox sigue mostrando tamaños anteriores después de modificar la cola, cerralo por completo y volvé a abrirlo.

### Restaurar el tamaño si se reinstala la cola

Guardá una copia del PPD vigente y editá una segunda copia.

```sh
curl --fail --output TM-T20II-original.ppd http://localhost:631/printers/TM-T20II.ppd &&
  cp TM-T20II-original.ppd TM-T20II-produccion.ppd
```

En el PPD de Producción, conservá las secciones del controlador y dejá estas entradas en sus secciones respectivas. Las medidas del PPD están en puntos. El margen es de **1 punto por lado**, equivalente a unos **0,35 mm**.

```text
*DefaultPageSize: 72x120mm
*PageSize 72x120mm/Ticket 72 x 120 mm: "<</PageSize[204.0945 340.1575]/ImagingBBox null>>setpagedevice"
*DefaultPageRegion: 72x120mm
*PageRegion 72x120mm/Ticket 72 x 120 mm: "<</PageSize[204.0945 340.1575]/ImagingBBox null>>setpagedevice"
*DefaultImageableArea: 72x120mm
*ImageableArea 72x120mm/Ticket 72 x 120 mm: "1.0 1.0 203.0945 339.1575"
*DefaultPaperDimension: 72x120mm
*PaperDimension 72x120mm/Ticket 72 x 120 mm: "204.0945 340.1575"
```

Para que aparezca un solo tamaño, quitá las demás entradas de `PageSize`, `PageRegion`, `ImageableArea` y `PaperDimension` y sus traducciones de tamaño. Actualizá las traducciones de `PageSize` y `PageRegion` para que usen `72x120mm`. En el PPD de Epson corresponden a las entradas `zh_CN.PageSize` y `zh_CN.PageRegion`. Cambiá `*VariablePaperSize` a `False` y quitá el bloque de tamaños variables, identificado como `Custom page size settings`.

Validá la copia e instalala en la cola existente. La última consulta debe mostrar `PageSize/Media Size: *72x120mm`.

```sh
cupstestppd TM-T20II-produccion.ppd &&
  sudo lpadmin -p TM-T20II -P TM-T20II-produccion.ppd -o PageSize=72x120mm &&
  lpoptions -p TM-T20II -l | rg '^PageSize/'
```

El aviso de `lpadmin` sobre la futura retirada de drivers PPD es de compatibilidad. El equipo de Producción usa CUPS 2.4.7, que admite este controlador. Revisá la compatibilidad al migrar a CUPS 3. [Manual de lpadmin](https://openprinting.github.io/cups/doc/man-lpadmin.html) · [Nota de OpenPrinting](https://openprinting.github.io/cups/drivers.html)

## Cortar al final de cada página

En las opciones predeterminadas de la Epson en CUPS, seleccioná **Paper Source → Page [Feed, Cut]** para que la impresora avance el papel y haga un corte parcial después de cada página. Seleccioná también **Paper Reduction → Bottom margin** para omitir el papel en blanco que queda después del último contenido impreso.

En Producción se probó esta combinación con un PDF de tres páginas del mismo tamaño y con distinta cantidad de texto. Salieron tres tickets de distinto largo en un solo trabajo de impresión.

El 15 de diciembre de 2026 también se confirmó el corte en Firefox con un solo archivo de **dos páginas idénticas de 72 × 72 mm**, usando el formato de **72 × 120 mm** de CUPS. Para repetir la prueba, imprimí ambas páginas en el mismo trabajo.

## Comprobar con una impresión

Imprimí un PDF con un cuadrado de **10 × 10 mm** y marcas cerca de ambos lados, dentro de los **72 mm** imprimibles. En la prueba de Producción, el cuadrado salió a tamaño real y las marcas de los extremos quedaron a unos **6 mm** del borde izquierdo y **5 mm** del derecho.

- Si el cuadrado mide cerca de **9 × 9 mm**, comprobá que esté seleccionada la resolución de **203 × 203 dpi** y que el escalado del visor esté en **Ninguno**.
- Si las medidas son correctas pero falta el lado derecho, revisá **Maximum Band Width**. El valor de **512 puntos** del controlador genérico limita la imagen a unos **64 mm** a 203 dpi. **576 puntos** permiten usar los **72 mm** del cabezal. [Ficha técnica de Epson](https://files.support.epson.com/pdf/pos/bulk/tm-t20ii_trg_en_revd.pdf#page=22)
