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

async function ticketPdf(title) {
  const pdf = await PDFDocument.create();
  pdf.setTitle(title);
  pdf.catalog.getOrCreateViewerPreferences().setPrintScaling(PrintScaling.None);
  pdf.registerFontkit(fontkit);
  const bold = await pdf.embedFont(boldFont, {subset: true});
  const regular = await pdf.embedFont(regularFont, {subset: true});
  return {pdf, bold, regular};
}

export async function createRoastLabelsPdf(labels) {
  const {pdf, bold, regular} = await ticketPdf('Etiquetas de café tostado');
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
  if (!text.trim()) return [];
  const measure = line => font.widthOfTextAtSize(line, size);
  return breakTextIntoLines(text, [' '], width, measure).flatMap(line => {
    const trimmed = line.trim();
    return measure(trimmed) <= width ? [trimmed] : breakTextIntoLines(trimmed, [''], width, measure);
  });
}

function drawPortioningLabelField(page, text, font, size, left, top, maxLines) {
  const width = mm(labelWidth - 6);
  const content = text.replace(/\s+/g, ' ').trim();
  let lines = ticketLines(content, font, size, width);
  while (lines.length > maxLines) {
    size *= 0.9;
    lines = ticketLines(content, font, size, width);
  }
  lines.forEach((line, index) =>
    drawLine(page, line, font, size, left, 3, top + index * (size + 1.5) / mm(1))
  );
}

export async function createPortioningLabelsPdf(labels) {
  const {pdf, bold, regular} = await ticketPdf('Etiquetas de fraccionado');
  for (let i = 0; i < labels.length; i += columns) {
    const page = pdf.addPage([mm(pageWidth), mm(labelHeight)]);
    labels.slice(i, i + columns).forEach(({name, coffee, weight}, column) => {
      const left = margin + column * (labelWidth + gap);
      drawPortioningLabelField(page, name, regular, 11, left, 5, 2);
      drawPortioningLabelField(page, coffee, bold, 14, left, 14.5, 2);
      drawPortioningLabelField(page, `${weight} kg`, bold, 20, left, 27, 1);
    });
  }
  return pdf.save();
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

function addTicketPage(pdf, height, frameTop = 12) {
  const page = pdf.addPage([mm(ticketWidth), mm(height)]);
  page.drawRectangle({
    x: mm(2), y: mm(1), width: mm(ticketWidth - 4), height: mm(height - frameTop - 1),
    borderWidth: 0.6, borderColor: black, borderDashArray: [mm(1.7), mm(1.2)],
  });
  return page;
}

function ticketDate(date) {
  return `Fecha: ${date.split('-').reverse().join('/')}`;
}

export async function createOrdersPdf({date, orders, title = 'Pedidos'}) {
  const {pdf, bold, regular} = await ticketPdf(title);
  const contentWidth = mm(ticketRight - ticketLeft);
  const unitWidth = Math.min(mm(19), orders.flatMap(({lines}) => lines).reduce((width, {unit}) =>
    Math.max(width, bold.widthOfTextAtSize(unit, 13)), mm(7)));
  const unitLeft = ticketRight - unitWidth / mm(1);
  const quantityRight = unitLeft - 1.3;
  const itemAndQuantityWidth = mm(quantityRight - ticketLeft - 3);
  const dateText = ticketDate(date);
  for (const {name, lines} of orders) {
    const heading = ticketLines(name, bold, 15, contentWidth);
    const headingOffset = 6 * Math.max(0, heading.length - 1);
    const headerTop = 23 + headingOffset;
    const quantityWidth = Math.min(mm(28), itemAndQuantityWidth - mm(20),
      lines.reduce((width, {quantity}) => Math.max(width, bold.widthOfTextAtSize(quantity, 13)), mm(14.7)));
    const itemWidth = itemAndQuantityWidth - quantityWidth;
    let nextRow = headerTop + 8;
    const rows = lines.map(({name, quantity, unit}) => {
      const items = ticketLines(name, regular, 12, itemWidth);
      const quantities = ticketLines(quantity, bold, 13, quantityWidth);
      const units = ticketLines(unit, bold, 13, unitWidth);
      const unitOffset = Math.max(0, quantities.length - 1);
      const top = nextRow;
      nextRow += 7 + 5 * (Math.max(1, items.length, quantities.length, unitOffset + units.length) - 1);
      return {items, quantities, units, unitOffset, top};
    });
    const height = nextRow + 3;
    const page = addTicketPage(pdf, height, 12 + headingOffset);
    heading.forEach((line, index) => ticketText(page, line, bold, 15, ticketWidth / 2, 9 + 6 * index, 0.5));
    ticketText(page, dateText, regular, 11, ticketLeft, 16.5 + headingOffset);
    ticketText(page, 'Ítem', bold, 10, ticketLeft, headerTop);
    ticketText(page, 'Cantidad', bold, 10, ticketRight, headerTop, 1);
    ticketRule(page, headerTop + 2);
    for (const {items, quantities, units, unitOffset, top} of rows) {
      items.forEach((line, index) => ticketText(page, line, regular, 12, ticketLeft, top + index * 5));
      quantities.forEach((line, index) => ticketText(page, line, bold, 13, quantityRight, top + index * 5, 1));
      units.forEach((line, index) => ticketText(page, line, bold, 13, unitLeft, top + (unitOffset + index) * 5));
    }
  }
  return pdf.save();
}

export async function createPortioningOrdersPdf(orders) {
  const {pdf, bold, regular} = await ticketPdf('Pedidos de fraccionado');
  const contentWidth = mm(ticketRight - ticketLeft);
  const spacing = mm(1.5);
  const dateWidth = mm(17);
  const lotLeft = ticketLeft + 3;
  const kilos = new Intl.NumberFormat('es-AR', {maximumSignificantDigits: 12});
  const normalSize = 9;
  const weightText = weight => `${kilos.format(weight)}\u00a0kg`;
  function cell(text, font, width) {
    const measured = font.widthOfTextAtSize(text, normalSize);
    const size = measured > width ? Math.max(7, normalSize * width / measured) : normalSize;
    const fits = measured * size / normalSize <= width + 1e-6;
    return {font, size, lines: fits ? [text] : ticketLines(text, font, size, width)};
  }

  for (const {name, date, lines} of orders) {
    const heading = ticketLines(name, bold, 15, contentWidth);
    const offset = Math.max(0, heading.length - 1) * 6;
    const frameTop = 20 + offset;
    const weightWidth = Math.min(mm(18), lines.flatMap(({lots}) => lots).reduce((width, {weight}) =>
      Math.max(width, bold.widthOfTextAtSize(weightText(weight), normalSize)), mm(10)));
    const dateLeft = ticketRight - (weightWidth + spacing + dateWidth) / mm(1);
    const lotWidth = mm(dateLeft - lotLeft) - spacing;
    let nextRow = frameTop + 5.5;
    const groups = lines.map(({name, lots}) => {
      const top = nextRow;
      const total = weightText(lots.reduce((sum, {weight}) => sum + weight, 0));
      const names = ticketLines(name, bold, 12, contentWidth - bold.widthOfTextAtSize(total, 12) - spacing);
      nextRow += 5 + 4.4 * (Math.max(1, names.length) - 1);
      const rows = lots.map(({date, number, weight}) => {
        const cells = [
          {...cell(`L:\u00a0${number || '-'}`, regular, lotWidth), x: lotLeft},
          {...cell(date ? date.split('-').reverse().join('/') : '-', regular, dateWidth), x: dateLeft},
          {...cell(weightText(weight), regular, weightWidth), x: ticketRight, align: 1},
        ];
        const top = nextRow;
        nextRow += 4.5 + 3.6 * (Math.max(...cells.map(({lines}) => lines.length)) - 1);
        return {cells, top};
      });
      nextRow += 2.5;
      return {names, total, top, rows};
    });
    const page = addTicketPage(pdf, nextRow, frameTop);
    heading.forEach((line, index) => ticketText(page, line, bold, 15, ticketWidth / 2, 9 + index * 6, 0.5));
    if (date) ticketText(page, ticketDate(date), regular, 11, ticketLeft, 16 + offset);
    for (const {names, total, top, rows} of groups) {
      names.forEach((line, index) => ticketText(page, line, bold, 12, ticketLeft, top + index * 4.4));
      ticketText(page, total, bold, 12, ticketRight, top, 1);
      for (const row of rows) {
        for (const {x, align, font, size, lines} of row.cells) {
          lines.forEach((line, index) => ticketText(page, line, font, size, x, row.top + index * 3.6, align));
        }
      }
    }
  }
  return pdf.save();
}

export async function createRoastProductionPdf({date, lot, rows}) {
  const {pdf, bold, regular} = await ticketPdf('Producción a realizar');
  const contentWidth = mm(ticketRight - ticketLeft);
  const lotLines = ticketLines(`Lote: ${lot}`, regular, 11, contentWidth);
  const headerOffset = 5 * (lotLines.length - 1);
  let nextRow = 37 + headerOffset;
  const printRows = rows.map(({coffee, batch, batches}) => {
    const count = String(batches);
    const countSpace = Math.max(mm(10), bold.widthOfTextAtSize(count, 13) + mm(3));
    const description = batch === null ? coffee : `${coffee} (${batchKg.format(batch)} kg)`;
    const lines = ticketLines(description, regular, 12, contentWidth - countSpace);
    const top = nextRow;
    nextRow += 7 + 5 * (lines.length - 1);
    return {count, lines, top};
  });
  const totalTop = nextRow + 3;
  const height = totalTop + 11;
  const page = addTicketPage(pdf, height);
  ticketText(page, 'PRODUCCIÓN', bold, 15, ticketWidth / 2, 9, 0.5);
  ticketText(page, ticketDate(date), regular, 11, ticketLeft, 16.5);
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
