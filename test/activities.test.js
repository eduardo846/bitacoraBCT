const test = require("node:test");
const assert = require("node:assert/strict");
const { validateEntry } = require("../lib/records");

const ACTIVITIES = [
  "Analisis",
  "Diseño",
  "Programación",
  "Pruebas Unitarias",
  "Puesta en Marcha",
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
  "Fin de Semana"
];

test("accepts each activity option from the requested list", () => {
  for (const actividad of ACTIVITIES) {
    const result = validateEntry({
      consultor: "Consultor",
      fecha: "2026-11-30",
      cliente: "BCT",
      proyecto: "Migracion Coopeande 1.6",
      pais: "Colombia",
      actividad,
      descripcion: "Actividad de prueba",
      horaInicio: "08:00",
      horaFin: "09:00"
    });

    assert.equal(result.error, undefined, actividad);
    assert.equal(result.value.actividad, actividad);
  }
});

test("rejects activities that are not configured", () => {
  const result = validateEntry({
    consultor: "Consultor",
    fecha: "2026-11-30",
    cliente: "BCT",
    proyecto: "Proyecto",
    pais: "Colombia",
    actividad: "Actividad desconocida",
    descripcion: "Actividad de prueba",
    horaInicio: "08:00",
    horaFin: "09:00"
  });

  assert.match(result.error, /actividad válida/);
});
