// services/pdfGenerator.js — renders any report from reportService (same data as the screen).
const PDFDocument = require('pdfkit');
const { formatValue, periodText } = require('./reportFormat');

const MARGIN = 40;

class PDFGenerator {
  static generate(report) {
    return new Promise((resolve, reject) => {
      try {
        const doc = new PDFDocument({ margin: MARGIN, size: 'A4', layout: 'landscape', bufferPages: true });
        const chunks = [];
        doc.on('data', (c) => chunks.push(c));
        doc.on('end', () => resolve(Buffer.concat(chunks)));
        doc.on('error', reject);

        const width = doc.page.width - MARGIN * 2;
        doc.fontSize(18).font('Helvetica-Bold').text(report.title);
        doc.fontSize(10).font('Helvetica').text(periodText(report));
        doc.text(`Generated: ${report.generatedAt.replace('T', ' ').slice(0, 16)} UTC   Currency: ${report.currency}`);
        doc.moveDown();

        doc.fontSize(12).font('Helvetica-Bold').text('Summary');
        doc.fontSize(10).font('Helvetica');
        for (const s of report.summary) doc.text(`${s.label}: ${formatValue(s.value, s.type, report.currency)}`);
        doc.moveDown();

        for (const table of report.tables) {
          this._table(doc, table, report.currency, width);
        }
        if (report.notes.length) {
          doc.fontSize(12).font('Helvetica-Bold').text('Notes');
          doc.fontSize(9).font('Helvetica');
          for (const n of report.notes) doc.text(`- ${n}`);
        }

        const range = doc.bufferedPageRange();
        for (let i = range.start; i < range.start + range.count; i += 1) {
          doc.switchToPage(i);
          doc.fontSize(8).font('Helvetica').text(`Page ${i + 1} of ${range.count}`, MARGIN, doc.page.height - MARGIN + 10, { width, align: 'center', lineBreak: false });
        }
        doc.end();
      } catch (err) {
        reject(err);
      }
    });
  }

  static _table(doc, table, currency, width) {
    const colWidth = width / table.columns.length;
    const bottom = () => doc.page.height - MARGIN - 20;
    const ensure = (h) => { if (doc.y + h > bottom()) doc.addPage(); };

    ensure(40);
    doc.fontSize(12).font('Helvetica-Bold').text(table.title, MARGIN);
    doc.moveDown(0.3);
    if (table.rows.length === 0) {
      doc.fontSize(10).font('Helvetica-Oblique').text('No records for this selection.', MARGIN);
      doc.moveDown();
      return;
    }
    const row = (cells, bold) => {
      doc.fontSize(8).font(bold ? 'Helvetica-Bold' : 'Helvetica');
      const heights = cells.map((c) => doc.heightOfString(c, { width: colWidth - 4 }));
      const h = Math.max(...heights) + 4;
      ensure(h);
      const y = doc.y;
      cells.forEach((c, i) => doc.text(c, MARGIN + i * colWidth, y, { width: colWidth - 4 }));
      doc.y = y + h;
    };
    row(table.columns.map((c) => c.label), true);
    for (const r of table.rows) row(table.columns.map((c) => formatValue(r[c.key], c.type, currency)), false);
    doc.moveDown();
  }
}

module.exports = PDFGenerator;
