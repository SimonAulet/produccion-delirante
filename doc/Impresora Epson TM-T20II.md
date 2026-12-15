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

## Firefox y Visor de documentos

Al imprimir desde el visor integrado de Firefox, la vista previa acomodó los tickets de distinto largo en páginas apaisadas de **120 × 72 mm**. Ahí ya se veían márgenes blancos grandes y algunos tickets girados. El giro persistió al pasar desde esa vista a **Imprimir usando el diálogo del sistema** y elegir **Retrato**. Firefox toma la primera página como referencia al preparar la impresión de un PDF con tamaños distintos. [Incidencia en Mozilla](https://bugzilla.mozilla.org/show_bug.cgi?id=1795252#c2)

El flujo que funcionó es descargar el PDF de Producción, abrirlo en el **Visor de documentos de GNOME (Evince)** e imprimir desde el diálogo del sistema que abre Evince. Elegí **TM-T20II**, orientación **Retrato** y escalado **Tamaño real (100 %)**. En la cola que usamos para esta prueba, CUPS ofrecía **72 × 120 mm** como tamaño de papel y tenía activados el corte por página y la reducción del margen inferior.

### Abrir el PDF en Evince desde Firefox Snap

1. Comprobá que Evince esté instalado y sea el visor predeterminado del sistema. En esta máquina el ejecutable es `/usr/bin/evince` y la aplicación registrada es `org.gnome.Evince.desktop`.

   ```sh
   command -v evince
   xdg-mime query default application/pdf
   ```

   Si da otro visor y querés a Evince como predeterminado del sistema, ejecutá `xdg-mime default org.gnome.Evince.desktop application/pdf`.
2. En Firefox, andá a **Ajustes → General → Aplicaciones**, buscá **PDF** y elegí **Usar la aplicación predeterminada del sistema**. En la versión Snap, seleccionar el ejecutable con **Otra…** guardó una ruta bajo `/run/user/1000/doc/` y falló al abrirlo. [Ayuda de Firefox](https://support.mozilla.org/es/kb/choose-your-preferred-pdf-viewer-firefox) · [Portal de documentos](https://flatpak.github.io/xdg-desktop-portal/docs/doc-org.freedesktop.portal.Documents.html)
3. Si Firefox Snap sigue mostrando el selector de aplicaciones, en esta máquina funcionó guardar la elección de Evince en el portal de la sesión. Ejecutá estos comandos con tu usuario, sin `sudo`. El primero registra la elección solo para los PDF de `snap.firefox`. El segundo permite comprobarla. [Preferencias del portal](https://github.com/flatpak/xdg-desktop-portal/wiki/The-Permission-Store#the-desktop-used-apps-table)

   ```sh
   flatpak permission-set desktop-used-apps application/pdf snap.firefox org.gnome.Evince 3 3
   flatpak permissions desktop-used-apps application/pdf
   ```

   La fila de `snap.firefox` debe mostrar `org.gnome.Evince,3,3`. Abrí el PDF desde las descargas de Firefox para comprobar que pase a Evince directamente.

## Comprobar con una impresión

Imprimí un PDF con un cuadrado de **10 × 10 mm** y marcas cerca de ambos lados, dentro de los **72 mm** imprimibles. En la prueba de Producción, el cuadrado salió a tamaño real y las marcas de los extremos quedaron a unos **6 mm** del borde izquierdo y **5 mm** del derecho.

- Si el cuadrado mide cerca de **9 × 9 mm**, comprobá que esté seleccionada la resolución de **203 × 203 dpi** y que el escalado del visor esté en **Ninguno**.
- Si las medidas son correctas pero falta el lado derecho, revisá **Maximum Band Width**. El valor de **512 puntos** del controlador genérico limita la imagen a unos **64 mm** a 203 dpi. **576 puntos** permiten usar los **72 mm** del cabezal. [Ficha técnica de Epson](https://files.support.epson.com/pdf/pos/bulk/tm-t20ii_trg_en_revd.pdf#page=22)
