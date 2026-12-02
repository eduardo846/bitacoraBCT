const { randomUUID } = require("node:crypto");
const { readFileSync } = require("node:fs");
const path = require("node:path");
const ExcelJS = require("exceljs");
const { cert, getApps, initializeApp } = require("firebase-admin/app");
const { getAuth } = require("firebase-admin/auth");
const { FieldPath, getFirestore } = require("firebase-admin/firestore");
const { getRecordReferences } = require("./record-identifiers");

const ACTIVITIES = new Set([
  "Analisis",
  "Diseño",
  "Programación",
  "Pruebas Unitarias",
  "Puesta en Marcha",
  "Desarrollo",
  "Reuniones",
  "Almuerzo",
  "Administrativo Nova",
  "Vacaciones",
  "Reunión seguimiento",
  "Traslado",
  "Reunión",
  "Preparar ambiente pruebas",
  "Documentación",
  "Correcciones Pruebas de Aceptación",
  "Feriado",
  "Permiso",
  "Capacitacion",
  "Revision Sistema",
  "Carga Datos",
  "Compilacion Formas",
  "Fin de Semana",
  "Cita Médica",
  "Vacaciones o Feriado",
  "Soporte",
  "Otro"
]);
let recordsCollection;

function createHttpError(message, statusCode) {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
}

function initializeFirebase() {
  if (recordsCollection) return recordsCollection;

  const projectId = process.env.FIREBASE_PROJECT_ID;
  const clientEmail = process.env.FIREBASE_CLIENT_EMAIL;
  const privateKey = process.env.FIREBASE_PRIVATE_KEY;
  if (!projectId || !clientEmail || !privateKey) {
    throw new Error("Completa FIREBASE_PROJECT_ID, FIREBASE_CLIENT_EMAIL y FIREBASE_PRIVATE_KEY en la configuración del servidor.");
  }
  if (getApps().length === 0) {
    initializeApp({
      credential: cert({
        projectId,
        clientEmail,
        privateKey: privateKey.replace(/\\n/g, "\n")
      }),
      projectId
    });
  }
  recordsCollection = getFirestore().collection("registros");
  return recordsCollection;
}

function getRecordsCollection() {
  return recordsCollection || initializeFirebase();
}

async function verifyIdToken(token) {
  const allowedEmails = (process.env.FIREBASE_ALLOWED_EMAILS || "")
    .split(",")
    .map((email) => email.trim().toLocaleLowerCase("en"))
    .filter(Boolean);
  if (allowedEmails.length === 0) {
    throw createHttpError("Configura FIREBASE_ALLOWED_EMAILS con las cuentas autorizadas.", 503);
  }

  initializeFirebase();
  let decodedToken;
  try {
    decodedToken = await getAuth().verifyIdToken(token, true);
  } catch (error) {
    if ([
      "auth/argument-error",
      "auth/invalid-id-token",
      "auth/id-token-expired",
      "auth/id-token-revoked",
      "auth/user-disabled",
      "auth/user-not-found"
    ].includes(error.code)) {
      throw createHttpError("La sesión no es válida o expiró. Inicia sesión de nuevo.", 401);
    }
    throw error;
  }

  const email = typeof decodedToken.email === "string"
    ? decodedToken.email.trim().toLocaleLowerCase("en")
    : "";
  if (!email || !allowedEmails.includes(email)) {
    throw createHttpError("Esta cuenta no está autorizada para acceder a la bitácora.", 403);
  }
  return decodedToken;
}

async function readEntries(month) {
  let query = getRecordsCollection();
  if (month) {
    const [year, monthNumber] = month.split("-").map(Number);
    const nextMonth = monthNumber === 12
      ? `${year + 1}-01-01`
      : `${year}-${String(monthNumber + 1).padStart(2, "0")}-01`;
    query = query.where("fecha", ">=", `${month}-01`).where("fecha", "<", nextMonth);
  }
  const snapshot = await query.get();
  return snapshot.docs.map((document) => ({ ...document.data(), id: document.id }));
}

function validateEntry(body) {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return { error: "El registro debe ser un objeto válido." };
  }

  const fields = {
    consultor: { max: 100, label: "El consultor" },
    cliente: { max: 100, label: "El cliente" },
    proyecto: { max: 160, label: "El proyecto o requerimiento" },
    pais: { max: 100, label: "El país" },
    descripcion: { max: 1000, label: "La descripción" }
  };
  const value = {};
  for (const [field, rules] of Object.entries(fields)) {
    const text = typeof body[field] === "string" ? body[field].trim() : "";
    if (text.length < 1 || text.length > rules.max) {
      return { error: `${rules.label} es obligatorio y debe tener hasta ${rules.max} caracteres.` };
    }
    value[field] = text;
  }

  const fecha = typeof body.fecha === "string" ? body.fecha : "";
  const parsedDate = /^\d{4}-\d{2}-\d{2}$/.test(fecha)
    ? new Date(`${fecha}T00:00:00Z`)
    : null;
  if (!parsedDate || Number.isNaN(parsedDate.getTime()) || parsedDate.toISOString().slice(0, 10) !== fecha) {
    return { error: "Indica una fecha válida." };
  }

  const actividad = typeof body.actividad === "string" ? body.actividad : "";
  if (!ACTIVITIES.has(actividad)) {
    return { error: "Selecciona una actividad válida." };
  }

  const horaInicio = typeof body.horaInicio === "string" ? body.horaInicio : "";
  const horaFin = typeof body.horaFin === "string" ? body.horaFin : "";
  const isValidTime = (time) => {
    const match = time.match(/^([01]\d|2[0-3]):([0-5]\d)$/);
    return match ? Number(match[1]) * 60 + Number(match[2]) : null;
  };
  const startMinutes = isValidTime(horaInicio);
  const endMinutes = isValidTime(horaFin);
  if (startMinutes === null || endMinutes === null) {
    return { error: "Indica horas válidas en formato de 24 horas." };
  }

  const elapsedMinutes = endMinutes >= startMinutes
    ? endMinutes - startMinutes
    : 24 * 60 - startMinutes + endMinutes;
  return {
    value: {
      ...value,
      fecha,
      actividad,
      horaInicio,
      horaFin,
      tiempo: Math.round((elapsedMinutes / 60) * 100) / 100
    }
  };
}

function getValidatedEntry(body) {
  const validated = validateEntry(body);
  if (validated.error) throw createHttpError(validated.error, 400);
  return validated.value;
}

async function createEntry(body) {
  const value = getValidatedEntry(body);
  const { ids, documents } = getRecordReferences(value);
  const entry = { id: randomUUID(), ...value, ...ids, createdAt: new Date().toISOString() };
  const firestore = getFirestore();
  const batch = firestore.batch();
  for (const document of documents) {
    batch.set(firestore.collection(document.collection).doc(document.id), document.data, { merge: true });
  }
  batch.create(getRecordsCollection().doc(entry.id), entry);
  await batch.commit();
  return entry;
}

async function updateEntry(id, body) {
  const value = getValidatedEntry(body);
  const { ids, documents } = getRecordReferences(value);
  const reference = getRecordsCollection().doc(id);
  return getFirestore().runTransaction(async (transaction) => {
    const snapshot = await transaction.get(reference);
    if (!snapshot.exists) return null;
    const entry = {
      ...snapshot.data(),
      ...value,
      ...ids,
      updatedAt: new Date().toISOString()
    };
    transaction.set(reference, entry);
    for (const document of documents) {
      transaction.set(
        getFirestore().collection(document.collection).doc(document.id),
        document.data,
        { merge: true }
      );
    }
    return { ...entry, id: snapshot.id };
  });
}

async function migrateRecordReferences({ apply = false } = {}) {
  const firestore = getFirestore();
  const collection = getRecordsCollection();
  const pageSize = 250;
  const batchSize = 450;
  let cursor = null;
  let scanned = 0;
  let updatedRecords = 0;
  let pages = 0;

  while (true) {
    let query = collection.orderBy(FieldPath.documentId()).limit(pageSize);
    if (cursor) query = query.startAfter(cursor);
    const snapshot = await query.get();
    if (snapshot.empty) break;

    pages += 1;
    scanned += snapshot.size;
    cursor = snapshot.docs[snapshot.docs.length - 1];
    const writes = new Map();

    for (const document of snapshot.docs) {
      const entry = document.data();
      const fields = ["consultor", "cliente", "proyecto"];
      const invalidFields = fields.filter((field) => typeof entry[field] !== "string" || !entry[field].trim());
      if (invalidFields.length) {
        throw new Error(`El registro ${document.id} tiene campos incompletos: ${invalidFields.join(", ")}.`);
      }

      const { ids, documents } = getRecordReferences(entry);
      if (fields.some((field) => entry[`${field}Id`] !== ids[`${field}Id`])) {
        writes.set(`registros/${document.id}`, {
          reference: document.ref,
          data: ids
        });
        updatedRecords += 1;
      }
      for (const reference of documents) {
        const path = `${reference.collection}/${reference.id}`;
        writes.set(path, {
          reference: firestore.collection(reference.collection).doc(reference.id),
          data: reference.data
        });
      }
    }

    if (apply) {
      const operations = [...writes.values()];
      for (let index = 0; index < operations.length; index += batchSize) {
        const batch = firestore.batch();
        for (const operation of operations.slice(index, index + batchSize)) {
          batch.set(operation.reference, operation.data, { merge: true });
        }
        await batch.commit();
      }
    }

    if (snapshot.size < pageSize) break;
  }

  return { apply, scanned, updatedRecords, pages };
}

async function deleteEntry(id) {
  const reference = getRecordsCollection().doc(id);
  return getFirestore().runTransaction(async (transaction) => {
    const snapshot = await transaction.get(reference);
    if (!snapshot.exists) return false;
    transaction.delete(reference);
    return true;
  });
}

function excelTime(value) {
  const [hours, minutes] = value.split(":").map(Number);
  return (hours * 60 + minutes) / 1440;
}

function summaryValue(entries, field) {
  const values = [...new Set(entries.map((entry) => entry[field]).filter(Boolean))];
  if (values.length > 1) return "Varios";
  return values[0] || "";
}

async function createMonthlyWorkbook(entries, month) {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "Bitácora";
  workbook.subject = `Registro de actividades de ${month}`;
  workbook.title = `Bitácora ${month}`;
  workbook.created = new Date();

  const sheet = workbook.addWorksheet(`Bitácora ${month}`, {
    views: [{ state: "frozen", ySplit: 9, showGridLines: false }],
    pageSetup: {
      paperSize: 9,
      orientation: "landscape",
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 0,
      margins: { left: 0.25, right: 0.25, top: 0.5, bottom: 0.5, header: 0.2, footer: 0.2 }
    }
  });
  sheet.columns = [
    { width: 4 },
    { key: "consultor", width: 18 },
    { key: "fecha", width: 16 },
    { key: "cliente", width: 13 },
    { key: "proyecto", width: 21 },
    { key: "pais", width: 14 },
    { key: "actividad", width: 33 },
    { key: "descripcion", width: 31 },
    { key: "horaInicio", width: 13 },
    { key: "horaFin", width: 10 },
    { key: "tiempo", width: 9 }
  ];

  const logoId = workbook.addImage({
    buffer: readFileSync(path.join(process.cwd(), "public", "novacomp-logo.png")),
    extension: "png"
  });
  const bannerHeights = [4, 27, 30, 27, 10];
  for (let rowNumber = 1; rowNumber <= bannerHeights.length; rowNumber += 1) {
    const row = sheet.getRow(rowNumber);
    row.height = bannerHeights[rowNumber - 1];
    for (let column = 1; column <= 11; column += 1) {
      row.getCell(column).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF4472C4" } };
    }
  }
  sheet.mergeCells("B2:C4");
  sheet.mergeCells("D3:H3");
  sheet.getCell("B2").fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFFFFFFF" } };
  sheet.addImage(logoId, {
    tl: { col: 1, row: 1, colOff: 12 * 9525, rowOff: 10 * 9525 },
    ext: { width: 199, height: 104 }
  });
  const title = sheet.getCell("D3");
  title.value = "Bitacoras";
  title.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF000000" } };
  title.font = { name: "Arial", size: 14, bold: true, color: { argb: "FFFFFFFF" } };
  title.alignment = { vertical: "middle", horizontal: "center" };

  const sortedEntries = entries
    .filter((entry) => entry.fecha.startsWith(month))
    .sort((a, b) => b.fecha.localeCompare(a.fecha) || a.horaInicio.localeCompare(b.horaInicio));
  const metadata = [
    ["B7", "Consultor", true],
    ["C7", summaryValue(sortedEntries, "consultor"), false],
    ["E7", "Cliente", true],
    ["F7", summaryValue(sortedEntries, "cliente"), false],
    ["H7", "Pais de Residencia", true],
    ["I7", summaryValue(sortedEntries, "pais"), false]
  ];
  for (const [address, value, isLabel] of metadata) {
    const cell = sheet.getCell(address);
    cell.value = value;
    cell.font = { name: "Arial", size: 10, bold: isLabel, color: { argb: "FF000000" } };
    cell.alignment = { vertical: "middle", horizontal: "center", wrapText: true };
    cell.border = {
      top: { style: "thin", color: { argb: "FF000000" } },
      bottom: { style: "thin", color: { argb: "FF000000" } },
      left: { style: "thin", color: { argb: "FF000000" } },
      right: { style: "thin", color: { argb: "FF000000" } }
    };
  }
  sheet.getRow(6).height = 9;
  sheet.getRow(7).height = 14;
  sheet.getRow(8).height = 53;

  const headers = [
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
  ];
  const header = sheet.getRow(9);
  header.values = [undefined, ...headers];
  header.height = 28;
  header.eachCell((cell) => {
    cell.font = { name: "Arial", size: 10, bold: false, color: { argb: "FFFFFFFF" } };
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF0872C5" } };
    cell.alignment = { vertical: "middle", horizontal: "center", wrapText: true };
    cell.border = {
      top: { style: "thin", color: { argb: "FF303030" } },
      bottom: { style: "thin", color: { argb: "FF303030" } },
      left: { style: "thin", color: { argb: "FF303030" } },
      right: { style: "thin", color: { argb: "FF303030" } }
    };
  });

  for (const entry of sortedEntries) {
    const row = sheet.addRow([
      undefined,
      entry.consultor,
      new Date(`${entry.fecha}T00:00:00.000Z`),
      entry.cliente,
      entry.proyecto,
      entry.pais,
      entry.actividad,
      entry.descripcion,
      excelTime(entry.horaInicio),
      excelTime(entry.horaFin),
      entry.tiempo
    ]);
    row.height = Math.max(13.5, Math.min(34, Math.ceil(entry.descripcion.length / 45) * 11));
    row.eachCell((cell) => {
      cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFFFFFFF" } };
      cell.font = { name: "Arial", size: 10, color: { argb: "FF202020" } };
      cell.alignment = { vertical: "middle", horizontal: "center", wrapText: true };
      cell.border = {
        top: { style: "thin", color: { argb: "FF4A4437" } },
        bottom: { style: "thin", color: { argb: "FF4A4437" } },
        left: { style: "thin", color: { argb: "FF4A4437" } },
        right: { style: "thin", color: { argb: "FF4A4437" } }
      };
    });
    row.getCell(3).numFmt = "d/m/yyyy";
    row.getCell(9).numFmt = "hh:mm";
    row.getCell(10).numFmt = "hh:mm";
    row.getCell(11).numFmt = "0.00";

  }

  const lastRow = Math.max(9, sheet.rowCount);
  sheet.autoFilter = { from: "B9", to: `K${lastRow}` };
  sheet.pageSetup.printArea = `A1:K${lastRow}`;
  return Buffer.from(await workbook.xlsx.writeBuffer());
}

async function exportMonthlyWorkbook(month) {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) {
    throw createHttpError("Indica el mes de consulta en formato AAAA-MM.", 400);
  }
  const entries = await readEntries(month);
  if (entries.length === 0) {
    throw createHttpError("No hay registros para el mes seleccionado.", 404);
  }
  return createMonthlyWorkbook(entries, month);
}

module.exports = {
  createEntry,
  createMonthlyWorkbook,
  deleteEntry,
  exportMonthlyWorkbook,
  initializeFirebase,
  migrateRecordReferences,
  readEntries,
  validateEntry,
  updateEntry,
  verifyIdToken
};
