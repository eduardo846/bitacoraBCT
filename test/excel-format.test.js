const test = require("node:test");
const assert = require("node:assert/strict");
const ExcelJS = require("exceljs");
const { createMonthlyWorkbook } = require("../lib/records");

test("formats the monthly workbook like the Novacomp timesheet", async () => {
  const buffer = await createMonthlyWorkbook([{
    consultor: "Hector E Ramirez",
    fecha: "2026-11-23",
    cliente: "BCT",
    proyecto: "Migracion Coopeande 1.6",
    pais: "Colombia",
    actividad: "Analisis",
    descripcion: "Actividad de prueba",
    horaInicio: "08:00",
    horaFin: "17:30",
    tiempo: 9.5
  }], "2026-11");
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(buffer);
  const sheet = workbook.getWorksheet("Bitácora 2026-11");

  assert.equal(sheet.getImages().length, 1);
  assert.equal(sheet.getCell("C7").value, "Hector E Ramirez");
  assert.equal(sheet.getCell("F7").value, "BCT");
  assert.equal(sheet.getCell("I7").value, "Colombia");
  assert.deepEqual(sheet.getRow(9).values.slice(2), [
    "Consultor",
    "Fecha",
    "Cliente",
    "Proyecto / Requerimiento",
    "País",
    "Actividad",
    "Descripción",
    "Hora Inicio",
    "Hora Fin",
    "Tiempo"
  ]);
  assert.equal(sheet.getCell("G10").value, "Analisis");
  assert.equal(sheet.getCell("D10").fill.fgColor.argb, "FFFFFFFF");
  assert.equal(sheet.getCell("I10").numFmt, "h:mm");
  assert.equal(sheet.getCell("K10").value, 9.5);
  assert.equal(sheet.getRow(8).height, 53);
  assert.equal(sheet.getCell("B31").value, "");
  assert.equal(sheet.getCell("I31").value.toISOString(), "1899-12-30T08:00:00.000Z");
  assert.equal(sheet.getCell("J31").value.toISOString(), "1899-12-30T17:30:00.000Z");
  assert.equal(sheet.getCell("K31").value, 9.5);
  assert.equal(sheet.views[0].ySplit, 9);
});

test("keeps the template client and residence country for mixed entries", async () => {
  const entries = ["BCT", "Novacomp"].map((cliente, index) => ({
    consultor: `Consultor ${index + 1}`,
    fecha: `2026-11-${String(index + 1).padStart(2, "0")}`,
    cliente,
    proyecto: "Proyecto",
    pais: index === 0 ? "Costa Rica" : "Argentina",
    actividad: "Analisis",
    descripcion: "Actividad",
    horaInicio: "08:00",
    horaFin: "09:00",
    tiempo: 1
  }));
  const buffer = await createMonthlyWorkbook(entries, "2026-11");
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(buffer);
  const sheet = workbook.getWorksheet("Bitácora 2026-11");

  assert.equal(sheet.getCell("C7").value, "Varios");
  assert.equal(sheet.getCell("F7").value, "BCT");
  assert.equal(sheet.getCell("I7").value, "Colombia");
});
