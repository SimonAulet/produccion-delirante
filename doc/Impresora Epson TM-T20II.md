# Impresora Epson TM-T20II en Ubuntu

Instalación por USB en Ubuntu 24.04 de 64 bits para imprimir tickets en la Epson TM-T20II. La bobina se vende como **80 mm** y en el equipo de Producción mide aproximadamente **79 mm**. El cabezal puede imprimir hasta **72 mm** de ancho. [Especificaciones de Epson](https://download4.epson.biz/sec_pubs/bs/pdf/TM-T20II_trg_en_revG.pdf#page=26)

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
| Tamaño de papel usado en la prueba | **Personalizado, 79 × 120 mm** |

En el diálogo del visor de PDF, seleccioná la Epson y el tamaño de papel **79 × 120 mm**. En **Escalado de página**, elegí **Ninguno** o **Tamaño real (100 %)**. La prueba que funcionó usó un PDF de **72 × 120 mm** sobre ese tamaño de papel.

## Cortar al final de cada página

En las opciones predeterminadas de la Epson en CUPS, seleccioná **Paper Source → Page [Feed, Cut]** para que la impresora avance el papel y haga un corte parcial después de cada página. Seleccioná también **Paper Reduction → Bottom margin** para omitir el papel en blanco que queda después del último contenido impreso.

En Producción se probó esta combinación con un PDF de tres páginas del mismo tamaño y con distinta cantidad de texto. Salieron tres tickets de distinto largo en un solo trabajo de impresión.

## Comprobar con una impresión

Imprimí un PDF con un cuadrado de **10 × 10 mm** y marcas cerca de ambos lados, dentro de los **72 mm** imprimibles. En la prueba de Producción, el cuadrado salió a tamaño real y las marcas de los extremos quedaron a unos **6 mm** del borde izquierdo y **5 mm** del derecho.

- Si el cuadrado mide cerca de **9 × 9 mm**, comprobá que esté seleccionada la resolución de **203 × 203 dpi** y que el escalado del visor esté en **Ninguno**.
- Si las medidas son correctas pero falta el lado derecho, revisá **Maximum Band Width**. El valor de **512 puntos** del controlador genérico limita la imagen a unos **64 mm** a 203 dpi. **576 puntos** permiten usar los **72 mm** del cabezal. [Ficha técnica de Epson](https://files.support.epson.com/pdf/pos/bulk/tm-t20ii_trg_en_revd.pdf#page=22)
