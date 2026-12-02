# Bitácora de actividades y horas

Interfaz en React, compilada con Vite, y API protegida con Netlify Functions y Firebase Admin.

Aplicación web para registrar jornadas por consultor, fecha, cliente, proyecto o requerimiento, país, actividad, descripción y horas de inicio y fin. El tiempo trabajado se calcula automáticamente; si la hora final es anterior a la inicial, se toma como una jornada que cruza la medianoche. La interfaz incluye un recordatorio de periodicidad, correo de envío, jornada según el cliente y uso de una plantilla por periodo. El selector conserva las actividades existentes y agrega Analisis, Diseño, Programación, Pruebas Unitarias, Puesta en Marcha, Administrativo Nova, Vacaciones, Reunión seguimiento, Traslado, Reunión, Preparar ambiente pruebas, Documentación, Correcciones Pruebas de Aceptación, Feriado, Permiso, Capacitacion, Revision Sistema, Carga Datos, Compilacion Formas y Fin de Semana. El campo Proyecto / Requerimiento sugiere Migracion Coopeande 1.6, Administrativo Nova y Otros NovaComp, y permite escribir otros nombres.

Los registros se guardan en `registros/{id}` en Cloud Firestore. Cada actividad conserva los nombres legibles y contiene referencias `consultorId`, `clienteId` y `proyectoId` a las colecciones `consultores`, `clientes` y `proyectos`. Los proyectos se identifican en el ámbito de su cliente, por lo que un mismo nombre puede usarse con distintos clientes. Las referencias usan IDs deterministas derivados de nombres normalizados; son hashes seudónimos, no una medida de anonimización. La tabla muestra por defecto los registros del día actual y permite consultar otros días o meses, buscar, editar y eliminar actividades. Al elegir un mes con registros, se habilita **Exportar Excel** para descargar la consulta mensual como `.xlsx` con el diseño de la plantilla Bitácora - Novacomp. El resumen del archivo muestra el consultor y los valores fijos **Cliente: BCT** y **País de Residencia: Colombia**; las columnas de cada registro conservan sus propios valores. La hoja reserva al menos 22 filas y deja las vacías con el horario de plantilla (08:00–17:30, 9,50 horas).

La aplicación usa Firebase Authentication con correo y contraseña. El backend verifica los ID tokens con Firebase Admin y restringe el acceso a las direcciones incluidas en `FIREBASE_ALLOWED_EMAILS`.

## Diagrama de funcionamiento

```mermaid
flowchart TD
    U[Usuario] --> UI[Interfaz React y Vite]
    UI -->|Correo y contraseña| Auth[Firebase Authentication]
    Auth -->|ID token| UI
    UI -->|Solicitud API con token Bearer| NF[Netlify Function]
    NF --> Verify[Firebase Admin verifica el token]
    Verify --> Allowed{Correo incluido en FIREBASE_ALLOWED_EMAILS}
    Allowed -->|No| Denied[Respuesta 401 o 403]
    Allowed -->|Sí| API[Procesamiento de la solicitud]
    API -->|Crear, listar, editar o eliminar| Records[(Firestore: registros)]
    Records --> Refs[(Firestore: consultores, clientes y proyectos)]
    API -->|Exportar mes| Excel[ExcelJS genera archivo .xlsx]
    Excel --> UI
    API --> UI
```

La interfaz se adapta a móviles, tabletas y escritorio. En pantallas estrechas, los filtros y formularios se reorganizan y la tabla conserva el desplazamiento horizontal. Al abrir o recargar la página, Firebase restaura primero la sesión para evitar mostrar brevemente el formulario de acceso a usuarios autenticados. El pie de página incluye la atribución «Desarrollado por Ing Héctor E Ramirez».

## Requisitos

- Node.js 22 o posterior
- Un proyecto de Firebase con Cloud Firestore habilitado
- Firebase Authentication con el proveedor **Correo electrónico/contraseña**
- Una cuenta de servicio de Firebase

## Configurar e iniciar localmente

En la carpeta del proyecto, copia `.env.example` como `.env`.

### Credenciales de servidor

Desde el JSON de cuenta de servicio descargado de Firebase, copia estos campos:

| Campo del JSON | Variable |
| --- | --- |
| `project_id` | `FIREBASE_PROJECT_ID` |
| `client_email` | `FIREBASE_CLIENT_EMAIL` |
| `private_key` | `FIREBASE_PRIVATE_KEY` |

Pega `private_key` entre comillas dobles y conserva los `\n`. No publiques `.env` ni la clave JSON: el Admin SDK tiene acceso privilegiado y no está sujeto a las reglas de Firestore.

### Configuración web y usuarios autorizados

En Firebase Console, registra una aplicación web y copia su configuración en las variables `VITE_`:

| Campo de Firebase | Variable |
| --- | --- |
| `apiKey` | `VITE_FIREBASE_API_KEY` |
| `appId` | `VITE_FIREBASE_APP_ID` |
| `authDomain` | `VITE_FIREBASE_AUTH_DOMAIN` |
| `projectId` | `VITE_FIREBASE_PROJECT_ID` |
| `storageBucket` (opcional) | `VITE_FIREBASE_STORAGE_BUCKET` |
| `messagingSenderId` (opcional) | `VITE_FIREBASE_MESSAGING_SENDER_ID` |

`VITE_FIREBASE_AUTH_DOMAIN` es opcional; si se omite, se usa `<project-id>.firebaseapp.com`. Las variables `VITE_` se incorporan al JavaScript que recibe el navegador, así que solo deben contener configuración pública de Firebase Web, nunca la clave privada de Firebase Admin.

En Firebase Console, habilita **Authentication > Correo electrónico/contraseña** y crea las cuentas autorizadas. Agrega sus correos, separados por comas, en `FIREBASE_ALLOWED_EMAILS`. La aplicación no ofrece registro público y el backend rechaza cualquier cuenta fuera de esa lista.

Agrega `localhost` a los dominios autorizados de Firebase Authentication para probar localmente. Para compilar y servir la aplicación:

```powershell
npm start
```

Abre [http://localhost:3000](http://localhost:3000). Para desarrollo con recarga en caliente, ejecuta `npm run api` en una terminal y `npm run dev` en otra; Vite abrirá [http://localhost:5173](http://localhost:5173) y enviará las solicitudes `/api` al servidor local.

### Migrar los registros existentes a referencias

Los registros que ya están en `registros` siguen siendo compatibles y no se cambian automáticamente al desplegar. La migración agrega los campos de referencia y crea los documentos relacionados sin eliminar ni cambiar los campos actuales. Configura primero las credenciales de Firebase Admin en `.env`; el comando inicial solo simula y muestra cantidades, sin escribir datos:

```powershell
npm run migrate:references
```

Revisa el resultado y ejecuta la migración explícita para guardar los cambios:

```powershell
npm run migrate:references -- --apply
```

La migración se puede repetir si se interrumpe: procesa registros por páginas y conserva intactos los campos existentes. No la ejecutes simultáneamente con otros procesos de importación masiva.

## Desplegar en Netlify

Netlify compila React/Vite y publica `dist/`; las rutas de la API se ejecutan mediante Netlify Functions, configuradas en `netlify.toml`.

1. Importa el repositorio en Netlify y selecciona la rama que quieras desplegar.
2. En Environment variables, define las variables `VITE_FIREBASE_API_KEY`, `VITE_FIREBASE_PROJECT_ID`, `VITE_FIREBASE_APP_ID` y `VITE_FIREBASE_AUTH_DOMAIN` (opcional) con alcance **Builds**. `VITE_FIREBASE_STORAGE_BUCKET` y `VITE_FIREBASE_MESSAGING_SENDER_ID` también son opcionales. Asegúrate de que estén disponibles para el contexto de despliegue correspondiente, por ejemplo, **Branch deploy** para la rama `development`.
3. Define `FIREBASE_PROJECT_ID`, `FIREBASE_CLIENT_EMAIL`, `FIREBASE_PRIVATE_KEY` y `FIREBASE_ALLOWED_EMAILS` con alcance **Functions**. `FIREBASE_PROJECT_ID` es la configuración del servidor; el cliente usa `VITE_FIREBASE_PROJECT_ID`.
4. En Firebase Authentication, agrega el dominio de Netlify a los dominios autorizados. Crea las cuentas en Firebase Console y agrega sus correos a `FIREBASE_ALLOWED_EMAILS`.
5. Despliega el sitio y accede por HTTPS. Si cambias variables de entorno, vuelve a desplegar para que el sitio y las funciones reciban los valores actualizados.

No agregues `VITE_` a variables privadas. No subas `.env` ni credenciales de servidor al repositorio.

Los registros que existieran en `data/registros.json` no se importan automáticamente a Firestore. El archivo local no se modifica; migra sus datos antes de cambiar de entorno si los necesitas.

## API

- `GET /api/registros`: listar registros.
- `GET /api/registros/exportar?mes=AAAA-MM`: descargar la consulta mensual como un libro Excel `.xlsx`.
- `POST /api/registros`: crear un registro.
- `PUT /api/registros/:id`: actualizar un registro.
- `DELETE /api/registros/:id`: eliminar un registro.

Todas las rutas requieren un token de Firebase Authentication válido y el correo debe estar incluido en `FIREBASE_ALLOWED_EMAILS`.

Los campos de entrada son `consultor`, `fecha` (`YYYY-MM-DD`), `cliente`, `proyecto`, `pais`, `actividad`, `descripcion`, `horaInicio` y `horaFin` (`HH:mm`). El campo `tiempo` se calcula y se almacena en horas decimales.
