// services/excelGenerator.js — renders any report from reportService (same data as the screen).
// A Summary sheet plus one sheet per table. Numbers stay numeric; money cells use 2 decimals.
const excel = require('excel4node');
const { periodText } = require('./reportFormat');

const sheetName = (title, used) => {
  let name = title.replace(/[\\/?*[\]:]/g, ' ').slice(0, 28).trim() || 'Sheet';
  let n = 2;
  while (used.has(name)) name = `${name.slice(0, 25)} ${n++}`;
  used.add(name);
  return name;
};

class ExcelGenerator {
  static generate(report) {
    const wb = new excel.Workbook();
    const bold = wb.createStyle({ font: { bold: true } });
    const title = wb.createStyle({ font: { bold: true, size: 14 } });
    const money = wb.createStyle({ numberFormat: '#,##0.00' });
    const used = new Set();

    const summary = wb.addWorksheet(sheetName('Summary', used));
    summary.cell(1, 1).string(report.title).style(title);
    summary.cell(2, 1).string(periodText(report));
    summary.cell(3, 1).string(`Generated ${report.generatedAt.replace('T', ' ').slice(0, 16)} UTC`);
    summary.cell(4, 1).string('Currency');
    summary.cell(4, 2).string(report.currency);
    let r = 6;
    for (const s of report.summary) {
      summary.cell(r, 1).string(s.label).style(bold);
      this._cell(summary, r, 2, s.value, s.type, money);
      r += 1;
    }
    if (report.notes.length) {
      r += 1;
      summary.cell(r, 1).string('Notes').style(bold);
      for (const n of report.notes) summary.cell(++r, 1).string(n);
    }
    summary.column(1).setWidth(45);
    summary.column(2).setWidth(20);

    for (const table of report.tables) {
      const ws = wb.addWorksheet(sheetName(table.title, used));
      ws.cell(1, 1).string(table.title).style(title);
      table.columns.forEach((c, i) => {
        ws.cell(3, i + 1).string(c.type === 'money' ? `${c.label} (${report.currency})` : c.label).style(bold);
        ws.column(i + 1).setWidth(c.type === 'text' ? 28 : 16);
      });
      if (table.rows.length === 0) ws.cell(4, 1).string('No records for this selection.');
      table.rows.forEach((row, ri) => {
        table.columns.forEach((c, ci) => this._cell(ws, ri + 4, ci + 1, row[c.key], c.type, money));
      });
    }
    return wb;
  }

  static _cell(ws, row, col, value, type, moneyStyle) {
    if (value === null || value === undefined || value === '') {
      if (type === 'money') ws.cell(row, col).string('n/a');
      return;
    }
    if (type === 'money') ws.cell(row, col).number(Number(value)).style(moneyStyle);
    else if (type === 'number') ws.cell(row, col).number(Number(value));
    else ws.cell(row, col).string(String(value));
  }

  static toBuffer(report) {
    return this.generate(report).writeToBuffer();
  }
}

module.exports = ExcelGenerator;
