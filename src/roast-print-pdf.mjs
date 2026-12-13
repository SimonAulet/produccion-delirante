import { PDFDocument, PrintScaling, breakTextIntoLines, rgb } from 'pdf-lib';
import fontkit from '@pdf-lib/fontkit';
import regularFont from './fonts/Roboto-Regular.ttf';
import boldFont from './fonts/Roboto-Bold.ttf';
import { totalRoastBatches } from './model.mjs';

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

async function roastPdf(title) {
  const pdf = await PDFDocument.create();
  pdf.setTitle(title);
  pdf.catalog.getOrCreateViewerPreferences().setPrintScaling(PrintScaling.None);
  pdf.registerFontkit(fontkit);
  const bold = await pdf.embedFont(boldFont, {subset: true});
  const regular = await pdf.embedFont(regularFont, {subset: true});
  return {pdf, bold, regular};
}

export async function createRoastLabelsPdf(labels) {
  const {pdf, bold, regular} = await roastPdf('Etiquetas de café tostado');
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

const ticketWidth = 72;
const ticketLeft = 4;
const ticketRight = 68;
const batchKg = new Intl.NumberFormat('es-AR', {useGrouping: false, maximumSignificantDigits: 21});
const black = rgb(0, 0, 0);

function ticketLines(text, font, size, width) {
  const measure = line => font.widthOfTextAtSize(line, size);
  return breakTextIntoLines(text, [' '], width, measure).flatMap(line => {
    const trimmed = line.trim();
    return measure(trimmed) <= width ? [trimmed] : breakTextIntoLines(trimmed, [''], width, measure);
  });
}

function ticketText(page, text, font, size, x, top, align = 0) {
  page.drawText(text, {
    font,
    size,
    x: mm(x) - align * font.widthOfTextAtSize(text, size),
    y: page.getHeight() - mm(top),
  });
}

function ticketRule(page, top) {
  const y = page.getHeight() - mm(top);
  page.drawLine({start: {x: mm(ticketLeft), y}, end: {x: mm(ticketRight), y}, thickness: 0.5, color: black});
}

export async function createRoastProductionPdf({date, lot, rows}) {
  const {pdf, bold, regular} = await roastPdf('Producción a realizar');
  const contentWidth = mm(ticketRight - ticketLeft);
  const lotLines = ticketLines(`Lote: ${lot}`, regular, 11, contentWidth);
  const headerOffset = 5 * (lotLines.length - 1);
  let nextRow = 37 + headerOffset;
  const printRows = rows.map(({coffee, batch, batches}) => {
    const count = String(batches);
    const countSpace = Math.max(mm(10), bold.widthOfTextAtSize(count, 13) + mm(3));
    const lines = ticketLines(`${coffee} (${batchKg.format(batch)} kg)`, regular, 12, contentWidth - countSpace);
    const top = nextRow;
    nextRow += 7 + 5 * (lines.length - 1);
    return {count, lines, top};
  });
  const totalTop = nextRow + 3;
  const height = totalTop + 11;
  const page = pdf.addPage([mm(ticketWidth), mm(height)]);

  page.drawRectangle({
    x: mm(2), y: mm(1), width: mm(ticketWidth - 4), height: mm(height - 13),
    borderWidth: 0.6, borderColor: black, borderDashArray: [mm(1.7), mm(1.2)],
  });
  ticketText(page, 'PRODUCCIÓN', bold, 15, ticketWidth / 2, 9, 0.5);
  ticketText(page, `Fecha: ${date.split('-').reverse().join('/')}`, regular, 11, ticketLeft, 16.5);
  lotLines.forEach((line, index) => ticketText(page, line, regular, 11, ticketLeft, 22 + index * 5));
  ticketText(page, 'Café', bold, 10, ticketLeft, 29 + headerOffset);
  ticketText(page, 'Bachas', bold, 10, ticketRight, 29 + headerOffset, 1);
  ticketRule(page, 31 + headerOffset);
  for (const {count, lines, top} of printRows) {
    lines.forEach((line, index) => ticketText(page, line, regular, 12, ticketLeft, top + index * 5));
    ticketText(page, count, bold, 13, ticketRight, top, 1);
  }
  ticketRule(page, totalTop - 6);
  ticketText(page, 'Total', bold, 13, ticketLeft, totalTop);
  ticketText(page, String(totalRoastBatches(rows)), bold, 13, ticketRight, totalTop, 1);
  return pdf.save();
}
