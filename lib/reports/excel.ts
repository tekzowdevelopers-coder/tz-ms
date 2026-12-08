import "server-only";
import ExcelJS from "exceljs";

export type Column = { header: string; key: string; width?: number; money?: boolean; date?: boolean };

/** Builds a styled workbook: one sheet per entry, navy header row, ₹ number format for money columns. */
export async function workbook(sheets: { name: string; columns: Column[]; rows: Record<string, unknown>[]; title?: string }[]) {
  const wb = new ExcelJS.Workbook();
  wb.creator = "Tekzow STEMHub";
  wb.created = new Date();
  for (const s of sheets) {
    const ws = wb.addWorksheet(s.name.slice(0, 31), { views: [{ state: "frozen", ySplit: s.title ? 2 : 1 }] });
    if (s.title) {
      ws.addRow([s.title]).font = { bold: true, size: 13, color: { argb: "FF111E46" } };
    }
    const header = ws.addRow(s.columns.map((c) => c.header));
    header.font = { bold: true, color: { argb: "FFFFFFFF" } };
    header.eachCell((cell) => {
      cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF111E46" } };
      cell.alignment = { vertical: "middle" };
    });
    for (const r of s.rows) ws.addRow(s.columns.map((c) => r[c.key] ?? ""));
    s.columns.forEach((c, i) => {
      const col = ws.getColumn(i + 1);
      col.width = c.width ?? Math.max(12, c.header.length + 2);
      if (c.money) col.numFmt = '"₹"#,##0.00';
      if (c.date) col.numFmt = "dd-mmm-yyyy";
    });
    ws.autoFilter = { from: { row: s.title ? 2 : 1, column: 1 }, to: { row: s.title ? 2 : 1, column: s.columns.length } };
  }
  return Buffer.from(await wb.xlsx.writeBuffer());
}

export function xlsxResponse(buf: Buffer, filename: string) {
  return new Response(new Uint8Array(buf), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Cache-Control": "private, no-store",
    },
  });
}
