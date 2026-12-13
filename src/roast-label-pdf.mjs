import { PDFDocument, PrintScaling } from 'pdf-lib';
import fontkit from '@pdf-lib/fontkit';
import regularFont from './fonts/Roboto-Regular.ttf';
import boldFont from './fonts/Roboto-Bold.ttf';

const mm = value => value * 72 / 25.4;
const labelHeight = 30;
const labelWidth = 50;
const margin = 2;
const gap = 3;
const columns = 2;
const pageWidth = margin * 2 + labelWidth * columns + gap;

function drawLine(page, text, font, size, left, inset, baseline) {
  if (!text) return;
  page.drawText(text, {
    font,
    size,
    x: mm(left + inset),
    y: mm(labelHeight - baseline),
  });
}

export async function createRoastLabelsPdf(labels) {
  const pdf = await PDFDocument.create();
  pdf.setTitle('Etiquetas de café tostado');
  pdf.catalog.getOrCreateViewerPreferences().setPrintScaling(PrintScaling.None);
  pdf.registerFontkit(fontkit);
  const bold = await pdf.embedFont(boldFont, {subset: true});
  const regular = await pdf.embedFont(regularFont, {subset: true});

  // Posiciones del texto en milímetros, medidas desde el borde superior de la etiqueta.
  for (let i = 0; i < labels.length; i += columns) {
    const page = pdf.addPage([mm(pageWidth), mm(labelHeight)]);
    labels.slice(i, i + columns).forEach(({coffee1, coffee2, date, lot}, column) => {
      const left = margin + column * (labelWidth + gap);
      drawLine(page, coffee1, bold, 18, left, 2.85418, 8.71);
      drawLine(page, coffee2, bold, 18, left, 2.85418, 17.08);
      drawLine(page, `Fecha: ${date}`, regular, 12, left, 3.60348, 21.42);
      drawLine(page, `Lote: ${lot}`, regular, 12, left, 3.60348, 27.01);
    });
  }
  return pdf.save();
}
