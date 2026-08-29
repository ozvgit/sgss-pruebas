// ======================================================================
// functions/catalogoHandler.js (CÓDIGO COMPLETO Y CORREGIDO)
// ======================================================================

// --- 📦 Importaciones ---
const functions = require('firebase-functions');
const { onRequest } = require('firebase-functions/v2/https');
const admin = require('firebase-admin');
// 🚨 CORRECCIÓN 1: Eliminada la importación problemática de HttpsError
//const { json2csv } = require('json-2-csv');
const ExcelJS = require('exceljs');
const { Storage } = require('@google-cloud/storage');

// 💡 CORRECCIÓN 2: Acceso unificado a HttpsError y onCall
const HttpsError = functions.https.HttpsError;
const onCall = functions.https.onCall; 

const ROLES_ADMINISTRATIVOS = [
    '-Nvz6XHQFlF_WoInt1aM', // ID de Rol 1 (ej: 'admin')
    '-Nvz6XHQFlF_WoInt1Mt',  // ID de Rol 2 (ej: 'mantto')
    // Agrega aquí todos los IDs de rol que deben tener acceso a la lista completa
];

// ----------------------------------------------------------------------
// 🚨 INICIALIZACIÓN DE FIREBASE ADMIN (Paso 1: Inicializar)
// ----------------------------------------------------------------------
if (admin.apps.length === 0) {
    admin.initializeApp();
}

// --- ⚙️ Configuración Global y Constantes (Paso 2: Obtener referencias DESPUÉS de init) ---
const RUTA_BASE_CATALOGOS = 'sgss/catalogos'; 
const RUTA_BASE_USUARIOS = 'sgss/catalogos/usuarios';
const BUCKET_NAME = 'sgss-corporativo1616.firebasestorage.app'; 
const storage = new Storage();
const EXPIRATION_TIME_MS = 5 * 60 * 1000; 

// 💡 CORRECCIÓN 3: Estas líneas ahora son seguras porque se ejecutan DESPUÉS de initializeApp()
const auth = admin.auth(); 
const db = admin.database(); 
const serverTimestamp = admin.database.ServerValue.TIMESTAMP; 
const firestore = admin.firestore(); // Firestore (si la usas)

// 🔑 CLAVE: Define el origen de tu frontend para CORS
const ALLOWED_ORIGIN = 'https://sgss-corporativo1616-pruebas.web.app';
const ALLOWED_ORIGINS = [
    'https://sgss-corporativo1616-pruebas.web.app',
    'https://sgss-corporativo1616.web.app'
];

// ----------------------------------------------------------------------
// 🔐 FUNCIONES AUXILIARES
// ----------------------------------------------------------------------
// =======================================================
// Nueva Función Callable para Obtener la Lista de Usuarios
// =======================================================

exports.obtenerUsuariosAdmin = onCall(async (data, context) => {
    
    // 1. Verificar autenticación
    if (!context.auth) {
        throw new HttpsError('unauthenticated', 'Se requiere autenticación para esta acción.');
    }
    
    const uidSolicitante = context.auth.uid;
    
    
    try {
        // 2. Obtener los roles del usuario solicitante
        const userSnapshot = await db.ref(`sgss/catalogos/usuarios/${uidSolicitante}`).once('value');
        const userData = userSnapshot.val();

        if (!userData || !Array.isArray(userData.roles) || userData.roles.length === 0) {
            throw new HttpsError('permission-denied', 'El perfil de usuario no tiene roles asignados o no existe.');
        }

        // 3. Verificar si el usuario tiene un rol administrativo
        const tienePermiso = userData.roles.some(role => ROLES_ADMINISTRATIVOS.includes(role.key));

        if (!tienePermiso) {
            throw new HttpsError('permission-denied', 'No tiene permisos suficientes para ver la lista de usuarios.');
        }

        // 4. Si tiene permiso, leer y devolver la lista completa
        const usuariosSnapshot = await db.ref('sgss/catalogos/usuarios').once('value');
        
        // El frontend espera el objeto de datos
        return usuariosSnapshot.val(); 

    } catch (error) {
        // Asegurar que los errores de permiso se propaguen correctamente
        if (error.code === 'permission-denied' || error.code === 'unauthenticated') {
             throw error; 
        }
        console.error('Error interno al obtener lista de usuarios:', error);
        throw new HttpsError('internal', 'Error al procesar la solicitud de usuarios.');
    }
});
/**
 * Verifica el token de autenticación para peticiones HTTP.
 */
async function authenticateRequest(req) {
    if (!req.headers.authorization || !req.headers.authorization.startsWith('Bearer ')) {
        throw new Error('UNAUTHENTICATED: No se encontró el token de autenticación.');
    }
    const idToken = req.headers.authorization.split('Bearer ')[1];
    
    try {
        return await auth.verifyIdToken(idToken); 
    } catch (error) {
        console.error('Error al verificar el token:', error);
        throw new Error('UNAUTHENTICATED: Token de autenticación no válido.');
    }
}

/*
async function handleExport(res, nombreCatalogo) {
    try {
        const dbRef = db.ref(`${RUTA_BASE_CATALOGOS}/${nombreCatalogo}`); 
        const snapshot = await dbRef.once('value');
        const dataObject = snapshot.val();
        
        if (!dataObject) {
            return res.status(404).json({ success: false, message: `No hay datos para exportar en el catálogo '${nombreCatalogo}'.` });
        }

        const dataArray = Object.keys(dataObject).map(key => ({ 
            id_rt_db: key, 
            ...dataObject[key] 
        }));

        const csv = await json2csv(dataArray, { emptyFieldValue: '' }); 
        const filename = `${nombreCatalogo}-${Date.now()}.csv`;
        const file = storage.bucket(BUCKET_NAME).file(`exportaciones/${filename}`);
        
        await file.save(csv, { 
            metadata: { contentType: 'text/csv' },
            resumable: false 
        });

        const [url] = await file.getSignedUrl({
            action: 'read',
            expires: Date.now() + EXPIRATION_TIME_MS, 
        });

        return res.status(200).json({ 
            success: true, 
            message: `Exportación completada. Enlace válido por ${EXPIRATION_TIME_MS / 60000} minutos.`,
            downloadUrl: url 
        });

    } catch (error) {
        console.error("Error en la exportación:", error);
        return res.status(500).json({ 
            success: false,
            error: 'Error al exportar a CSV/Excel.', 
            details: error.message 
        });
    }
}
*/
async function handleExport(res, nombreCatalogo) {
    try {
        const dbRef = db.ref(`${RUTA_BASE_CATALOGOS}/${nombreCatalogo}`); 
        const snapshot = await dbRef.once('value');
        const dataObject = snapshot.val();
        
        if (!dataObject) {
            return res.status(404).json({ success: false, message: `No hay datos.` });
        }

        const workbook = new ExcelJS.Workbook();
        const worksheet = workbook.addWorksheet('Catalogo');
        const ESTATUS_INACTIVO_ID = "-Od_d2YfIDX3ba8kr8E0";
        const rawData = Object.keys(dataObject).map(key => ({ id_db: key, ...dataObject[key] }));

        // 1. CONFIGURACIÓN DE COLUMNAS SEGÚN EL CATÁLOGO
        if (nombreCatalogo === 'zonas_habitacionales') {
            // Filtro específico para Zonas
            worksheet.columns = [
                { header: 'CLAVE', key: 'clave', width: 20 },
                { header: 'NOMBRE', key: 'nombre', width: 35 },
                { header: 'ESTATUS', key: 'id_estatus', width: 15 }
            ];
        } else {
            // Configuración automática para cualquier otro catálogo
            const autoColumns = Object.keys(rawData[0]).map(key => ({
                header: key.toUpperCase().replace(/_/g, ' '),
                key: key,
                width: 20
            }));
            worksheet.columns = autoColumns;
        }

        // 2. ESTILO AL ENCABEZADO
        const headerRow = worksheet.getRow(1);
        headerRow.font = { bold: true, color: { argb: 'FFFFFFFF' } };
        headerRow.fill = {
            type: 'pattern',
            pattern: 'solid',
            fgColor: { argb: 'FF0056b3' }
        };

        // 3. PROCESAMIENTO DE FILAS
        rawData.forEach(item => {
            const rowValue = { ...item };
            
            // Traducción de estatus (aplica a todos los catálogos que usen id_estatus)
            if (rowValue.id_estatus) {
                rowValue.id_estatus = (rowValue.id_estatus === ESTATUS_INACTIVO_ID) ? "INACTIVO" : "ACTIVO";
            }

            // Si es zonas_habitacionales, ExcelJS ignorará los campos que no estén en las columnas definidas
            worksheet.addRow(rowValue);
        });

        // 4. GENERACIÓN DEL ARCHIVO
        const buffer = await workbook.xlsx.writeBuffer();
        const filename = `export_${nombreCatalogo}_${Date.now()}.xlsx`;
        const file = storage.bucket(BUCKET_NAME).file(`exportaciones/${filename}`);
        
        await file.save(buffer, { 
            metadata: { contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' },
            resumable: false 
        });

        const [url] = await file.getSignedUrl({
            action: 'read',
            expires: Date.now() + (5 * 60 * 1000), 
        });

        return res.status(200).json({ success: true, downloadUrl: url });

    } catch (error) {
        console.error("Error Export Excel:", error);
        return res.status(500).json({ success: false, error: 'Error al generar el reporte.' });
    }
}
// ----------------------------------------------------------------------
// 📝 MANEJADOR PRINCIPAL (handleCRUD - Función HTTP)
// ----------------------------------------------------------------------
exports.handleCRUD = functions.https.onRequest(async (req, res) => {
    
    // 1. 🔑 MANEJO MANUAL DE CORS
    res.set('Access-Control-Allow-Origin', ALLOWED_ORIGIN);
    const origin = req.headers.origin;
    if (ALLOWED_ORIGINS.includes(origin)) {
        res.set('Access-Control-Allow-Origin', origin);
    }
    
    if (req.method === 'OPTIONS') {
        res.set('Access-Control-Allow-Methods', 'POST, GET, PUT, DELETE, OPTIONS');
        res.set('Access-Control-Allow-Headers', 'Content-Type, Authorization');
        res.set('Access-Control-Max-Age', '3600'); 
        return res.status(204).send(''); 
    }

    res.set('Content-Type', 'application/json');

    // 2. VERIFICACIÓN DEL MÉTODO
    if (req.method !== 'POST') {
        return res.status(405).json({ error: 'Método no permitido. Use POST.' });
    }

    // 3. AUTENTICACIÓN
    try {
        await authenticateRequest(req); // Ejecuta y lanza error si falla
    } catch (error) {
        console.error(`Fallo de Autenticación: ${error.message}`);
        if (error.message.includes('UNAUTHENTICATED')) {
             return res.status(403).json({ success: false, error: 'Autenticación requerida o token no válido.', details: error.message });
        }
         return res.status(500).json({ success: false, error: 'Error interno de autenticación.', details: error.message });
    }

    // 4. LÓGICA CRUD/EXPORTACIÓN
    const { operacion, nombreCatalogo, id, datos, filtros } = req.body;

    if (!operacion || !nombreCatalogo) {
        return res.status(400).json({ error: 'Faltan parámetros: operacion y nombreCatalogo son requeridos.' });
    }

    const dbRef = db.ref(`${RUTA_BASE_CATALOGOS}/${nombreCatalogo}`);
    
    try {
        switch (operacion.toLowerCase()) {
            case 'agregar': // --- CREATE ---
                const newRef = dbRef.push(datos);
                const idField = nombreCatalogo === 'estatus' ? 'id_estatus' : 'id';
                const updateData = {};
                updateData[idField] = newRef.key;
                await newRef.update(updateData);
                return res.status(201).json({ success: true, message: `Item agregado a ${nombreCatalogo}`, id: newRef.key });

 /*           case 'actualizar': // --- UPDATE ---
                if (!id) return res.status(400).json({ error: 'ID requerido para actualizar.' });
                await dbRef.child(id).update(datos);
                return res.status(200).json({ success: true, message: `Item ${id} actualizado en ${nombreCatalogo}` });
 */
            case 'actualizar': // --- UPDATE ---
                if (!id) return res.status(400).json({ error: 'ID requerido para actualizar.' });

                // 🛑 VALIDACIÓN DE INTEGRIDAD PARA CATÁLOGOS (Zonas Habitacionales) 🛑
                // Verificamos si es el catálogo de zonas y si intentan cambiar el estatus
                /*if (nombreCatalogo === 'zonas_habitacionales' && datos.id_estatus) {
                    
                    // ID exacto del estatus Inactivo (Tipo: Catalogo)
                    const ESTATUS_INACTIVO_ID = "-Od_d2YfIDX3ba8kr8E0"; 

                    if (datos.id_estatus === ESTATUS_INACTIVO_ID) {
                        console.log(`[VALIDACIÓN-SEGURIDAD] Intento de inactivar zona en uso: ${id}`);

                        // 1. Verificar uso en Residentes
                        // Buscamos si existe al menos un residente vinculado a esta zona
                        const residentesRef = db.ref('sgss/residentes').orderByChild('zona_habitacional_id').equalTo(id);
                        const residentesSnapshot = await residentesRef.once('value');
                        
                        if (residentesSnapshot.exists()) {
                            return res.status(409).json({ 
                                success: false, 
                                error: 'Operación denegada: La zona habitacional no puede marcarse como INACTIVA porque tiene residentes vinculados. Reasigne a los residentes antes de continuar.' 
                            });
                        }

                        // 2. Verificar uso en Usuarios del Sistema
                        // Buscamos si hay personal administrativo o de mantto vinculado
                        //const usuariosRef = db.ref('sgss/catalogos/usuarios').orderByChild('zona_habitacional_id').equalTo(id);
                        //const usuariosSnapshot = await usuariosRef.once('value');
                        
                        //if (usuariosSnapshot.exists()) {
                        //    return res.status(409).json({ 
                        //        success: false, 
                        //        error: 'Operación denegada: La zona habitacional está asignada a perfiles de usuario. Actualice los perfiles de usuario antes de inactivar la zona.' 
                        //    });
                        //}
                    }
                }
                */
                // 🛑 FIN DE VALIDACIÓN 🛑

                // Si no hubo conflictos, procedemos con la actualización
                await dbRef.child(id).update(datos);
                return res.status(200).json({ 
                    success: true, 
                    message: `Item ${id} actualizado con éxito en ${nombreCatalogo}.` 
                });
                               
            case 'eliminar': // --- DELETE ---
                if (!id) return res.status(400).json({ error: 'ID requerido para eliminar.' });

                // 🛑 INICIO DE VALIDACIÓN DE DEPENDENCIAS (SERVER-SIDE) 🛑
                if (nombreCatalogo === 'zonas_habitacionales') {
                    // 1. Verificar en Residentes
                    const residentesRef = db.ref('sgss/residentes').orderByChild('zona_habitacional_id').equalTo(id);
                    const residentesSnapshot = await residentesRef.once('value');
                    if (residentesSnapshot.exists()) {
                        return res.status(409).json({ success: false, error: 'Conflicto: La zona habitacional está en uso por uno o más residentes y no puede ser eliminada.' });
                    }

                    // 2. Verificar en Usuarios
                    //const usuariosRef = db.ref('sgss/catalogos/usuarios').orderByChild('zona_habitacional_id').equalTo(id);
                    //const usuariosSnapshot = await usuariosRef.once('value');
                    //if (usuariosSnapshot.exists()) {
                    //    return res.status(409).json({ success: false, error: 'Conflicto: La zona habitacional está en uso por uno o más usuarios y no puede ser eliminada.' });
                    //}

                    // Si pasa ambas validaciones, la ejecución continúa hacia el 'remove()'.
                    console.log(`[VALIDACIÓN-DELETE] La zona habitacional ${id} no está en uso. Procediendo a eliminar.`);
                }
                // 🛑 FIN DE VALIDACIÓN DE DEPENDENCIAS 🛑

                await dbRef.child(id).remove();
                return res.status(200).json({ success: true, message: `Item ${id} eliminado de ${nombreCatalogo}` });

            case 'buscar': // --- READ/QUERY ---
                const snapshot = await dbRef.once('value'); 
                return res.status(200).json({ success: true, datos: snapshot.val() });
                
            case 'exportar': // --- EXPORT ---
                return handleExport(res, nombreCatalogo); 

            default:
                return res.status(400).json({ error: `Operación '${operacion}' no reconocida.` });
        }
    } catch (error) {
        console.error(`Error en la operación ${operacion}:`, error);
        return res.status(500).json({ success: false, error: 'Error interno del servidor en el manejador CRUD.', details: error.message });
    }
});


// ======================================================================
// 👥 FUNCIONES CALLABLE DE ADMINISTRACIÓN DE USUARIOS
// ======================================================================

exports.crearUsuario = onRequest(async (req, res) => {
    
    // 1. Log de Inicio y Método
    console.log(`[CREAR USUARIO] Inicio de la función. Método: ${req.method}`); 
    
    // 1. Configuración de CORS para permitir la llamada desde tu dominio web
    res.set('Access-Control-Allow-Origin', 'https://sgss-corporativo1616-pruebas.web.app'); // Usa tu dominio exacto
    const origin = req.headers.origin;
    if (ALLOWED_ORIGINS.includes(origin)) {
        res.set('Access-Control-Allow-Origin', origin);
    }
    res.set('Access-Control-Allow-Methods', 'POST, OPTIONS');
    res.set('Access-Control-Allow-Headers', 'Content-Type, Authorization');

    // Manejar la solicitud OPTIONS (Preflight)
    if (req.method === 'OPTIONS') {
        return res.status(204).send();
    }
    
    // 2. CHEQUEO DEL MÉTODO
    if (req.method !== 'POST') {
        return res.status(405).json({ status: 'error', message: 'Método no permitido. Solo se acepta POST.' });
    }

    // 3. AUTENTICACIÓN (Verificar el token Bearer en los encabezados)
    const token = req.headers.authorization ? req.headers.authorization.split('Bearer ')[1] : null;
    let uidCreador;
    
    try {
        if (!token) {
            return res.status(401).json({ status: 'error', message: 'Token de autenticación faltante.' });
        }
        const decodedToken = await auth.verifyIdToken(token);
        uidCreador = decodedToken.uid;
        
        // 3. Log de Autenticación Exitosa
        console.log(`[CREAR USUARIO] Autenticación exitosa. Creador UID: ${uidCreador}`);
    } catch (error) {
        console.error('Error de verificación de token:', error);
        return res.status(401).json({ status: 'error', message: 'Token inválido o expirado.' });
    }

    // 4. OBTENER Y VALIDAR DATOS
    const data = req.body;
    
    // 5. Log de Datos Recibidos
    if (data) {
        // Usamos JSON.stringify para asegurar que se vea todo el objeto
        console.log("[CREAR USUARIO] Datos recibidos:", JSON.stringify(data)); 
    }

    if (!data) {
        return res.status(400).json({ status: 'error', message: 'Cuerpo de la solicitud JSON vacío.' });
    }

    // Usar 'correo' para coincidir con el frontend
    const { correo, password, nombre, id_estatus, roles, zona_habitacional_id } = data; 

    // 6. Log de Validación de Campos
    if (!correo || !password || !nombre || !id_estatus || !Array.isArray(roles) || roles.length === 0) {
        console.error("[CREAR USUARIO] Fallo en la validación de campos obligatorios.");
        return res.status(400).json({ status: 'error', message: 'Faltan campos obligatorios: correo, password, nombre, estatus y roles.' });
    }

    try {
        // 7. Log Antes de Auth
        console.log(`[CREAR USUARIO] Intentando crear usuario Auth: ${correo}`);
        
        // 5. CREACIÓN EN FIREBASE AUTH
        const userRecord = await auth.createUser({
            email: correo, // Auth siempre usa 'email'
            password: password,
            displayName: nombre,
            disabled: false,
        });
        
        const nuevoUid = userRecord.uid;
        
        // 8. Log de Creación de Auth Exitosa
        console.log(`[CREAR USUARIO] Auth exitoso. UID: ${nuevoUid}`);

        // 9. Log Antes de Realtime Database (RTDB)
        console.log(`[CREAR USUARIO] Intentando escribir en DB para UID: ${nuevoUid} en ${RUTA_BASE_USUARIOS}`);
        
        // 6. CREACIÓN EN REALTIME DATABASE (RTDB)
        const newUserRef = db.ref(`${RUTA_BASE_USUARIOS}/${nuevoUid}`); 
        
        await newUserRef.set({
            correo: correo, // Usando 'correo' en la DB
            nombre: nombre,
            id_estatus: id_estatus,
            roles: roles,
            zona_habitacional_id: zona_habitacional_id || null,
            fechaCreacion: serverTimestamp,
            creadoPor: uidCreador,
            fechaActualizacion: serverTimestamp,
            actualizadoPor: uidCreador
        });
        
        // 10. Log de Creación de RTDB Exitosa
        console.log(`[CREAR USUARIO] RTDB exitoso. Usuario creado: ${nombre}`);

        // 7. RESPUESTA EXITOSA
        return res.status(200).json({ status: 'success', message: `Usuario ${nombre} creado con éxito.`, uid: nuevoUid });

    } catch (error) {
        // 11. Log de Error Crítico
        console.error(`[CREAR USUARIO - ERROR CRÍTICO] Código: ${error.code || 'N/A'}. Mensaje: ${error.message}. Stack:`, error.stack);
        
        // 8. MANEJO DE ERRORES ESPECÍFICOS
        if (error.code === 'auth/email-already-exists') {
            return res.status(409).json({ status: 'error', message: 'El correo electrónico ya está en uso.' });
        }
        
        // Si la creación de Auth fue exitosa, pero la de RTDB falló, elimina el usuario de Auth para limpiar.
        if (error.code !== 'auth/email-already-exists' && error.code.startsWith('auth/') && error.message.includes('permission_denied')) {
             try {
                await auth.deleteUser(nuevoUid);
                console.warn(`[CREAR USUARIO] Limpieza: Usuario ${nuevoUid} eliminado de Auth debido a fallo de RTDB.`);
             } catch (deleteError) {
                console.error(`[CREAR USUARIO] Fallo al limpiar el usuario ${nuevoUid} de Auth:`, deleteError);
             }
        }
        
        return res.status(500).json({ status: 'error', message: 'Error interno del servidor al procesar la solicitud.' });
    }
});

exports.modificarUsuario = functions.https.onRequest(async (req, res) => {
    
    // 1. 🔑 MANEJO MANUAL DE CORS (Para resolver el error)
    res.set('Access-Control-Allow-Origin', ALLOWED_ORIGIN); // Usamos la constante global
    const origin = req.headers.origin;
    if (ALLOWED_ORIGINS.includes(origin)) {
        res.set('Access-Control-Allow-Origin', origin);
    }
    
    // --- Manejo del Preflight ---
    if (req.method === 'OPTIONS') {
        res.set('Access-Control-Allow-Methods', 'PUT, OPTIONS');
        res.set('Access-Control-Allow-Headers', 'Content-Type, Authorization');
        res.set('Access-Control-Max-Age', '3600'); 
        return res.status(204).send('');
    }

    if (req.method !== 'PUT') {
        return res.status(405).send('Method Not Allowed');
    }

    // --- 2. Obtener datos del Body y Token ---
    const data = req.body;
    const id = data.idUsuario; 
    
    // Autenticación: Decodificar el Token de Authorization para obtener el UID del actualizador
    let uidActualizadorFinal;
    if (req.headers.authorization && req.headers.authorization.startsWith('Bearer ')) {
        const idToken = req.headers.authorization.split('Bearer ')[1];
        try {
            const decodedToken = await auth.verifyIdToken(idToken); // Usando la referencia 'auth' global
            uidActualizadorFinal = decodedToken.uid;
        } catch (error) {
            console.error("Error al verificar token:", error);
            return res.status(401).send('Unauthorized: Invalid token.');
        }
    } else {
        return res.status(401).send('Unauthorized: Token required.');
    }

    if (!id) {
        return res.status(400).send('El ID del usuario es obligatorio para la edición.');
    }
    
    // --- 3. Lógica principal de Edición ---
    try {
        const updatesAuth = {};
        if (data.correo) updatesAuth.email = data.correo;
        if (data.nombre) updatesAuth.displayName = data.nombre;
        if (data.password) updatesAuth.password = data.password;

        // Actualizar Auth
        if (Object.keys(updatesAuth).length > 0) {
            await auth.updateUser(id, updatesAuth);
            console.log(`[modificarUsuario] Usuario ${id} actualizado en Auth.`);
        }

        // Actualizar Realtime Database
        // 🚨 CORRECCIÓN 3: Usar la ruta base correcta RUTA_BASE_USUARIOS
        const userProfileRef = db.ref(`${RUTA_BASE_USUARIOS}/${id}`); 
        const updatesDB = {
            fechaActualizacion: serverTimestamp, // Usando la referencia 'serverTimestamp' global
            actualizadoPor: uidActualizadorFinal
        };

        if (data.correo) updatesDB.correo = data.correo;
        if (data.nombre) updatesDB.nombre = data.nombre;
        if (data.id_estatus) updatesDB.id_estatus = data.id_estatus;
        if (data.roles) updatesDB.roles = data.roles;
        if (data.zona_habitacional_id !== undefined) updatesDB.zona_habitacional_id = data.zona_habitacional_id;
        if (data.password) updatesDB.fechaUltimoCambioPass = serverTimestamp;

        await userProfileRef.update(updatesDB);

        return res.status(200).json({ success: true, message: `Usuario ${data.nombre || data.correo} actualizado con éxito.` });

    } catch (error) {
        console.error(`[modificarUsuario] Error al editar el usuario ${id}:`, error);
        if (error.code === 'auth/user-not-found') {
            return res.status(404).send('El usuario especificado no existe.');
        }
        if (error.code === 'auth/email-already-exists') {
            return res.status(409).send('El nuevo correo electrónico ya está en uso.');
        }
        return res.status(500).send('Error interno al actualizar el usuario.');
    }
});

exports.eliminarUsuarioFinal = functions.https.onRequest(async (request, response) => {
    console.log('--- INICIO de eliminarUsuarioFinal (onRequest) ---');
    
    // 1. Configurar CORS (Obligatorio para onRequest)
    response.set('Access-Control-Allow-Origin', ALLOWED_ORIGIN);
    const origin = request.headers.origin;
    if (ALLOWED_ORIGINS.includes(origin)) {
        response.set('Access-Control-Allow-Origin', origin);
    }
    response.set('Access-Control-Allow-Credentials', 'true');

    // Manejar la solicitud Preflight (OPTIONS)
    if (request.method === 'OPTIONS') {
        response.set('Access-Control-Allow-Methods', 'POST');
        response.set('Access-Control-Allow-Headers', 'Content-Type, Authorization');
        response.set('Access-Control-Max-Age', '3600');
        return response.status(204).send('');
    }

    // 2. Validación de Método
    if (request.method !== 'POST') {
        return response.status(405).json({ success: false, message: 'Método no permitido.' });
    }

    // 3. Extracción y Validación del UID
    const { uid } = request.body || {};
    if (!uid) {
        return response.status(400).json({ success: false, message: 'UID de usuario no proporcionado.' });
    }

    // 4. Autenticación del Solicitante (Manual)
    const idToken = request.get('Authorization')?.split('Bearer ')[1];
    let uidSolicitante;
    
    if (!idToken) {
        return response.status(401).json({ success: false, message: 'Acceso denegado. Token no proporcionado.' });
    }

    try {
        const decodedToken = await admin.auth().verifyIdToken(idToken);
        uidSolicitante = decodedToken.uid;
        console.log(`Solicitante autenticado: ${uidSolicitante}`);
    } catch (error) {
        console.error('Error de autenticación de token:', error);
        return response.status(403).json({ success: false, message: 'Token inválido o expirado.' });
    }

    // 5. Lógica de Negocio y Seguridad
    if (uid === uidSolicitante) {
        return response.status(403).json({ success: false, message: 'No puedes eliminar tu propio usuario.' });
    }

    try {
        // Eliminar de Auth
        await admin.auth().deleteUser(uid);
        console.log(`Usuario ${uid} eliminado de Firebase Authentication.`);
        
        // Eliminar de Realtime Database
        const userProfileRef = admin.database().ref(`${RUTA_BASE_USUARIOS}/${uid}`);
        await userProfileRef.remove();
        console.log(`Perfil ${uid} eliminado de Realtime Database.`);

        // 6. Respuesta Exitosa
        return response.status(200).json({ success: true, message: 'Usuario eliminado con éxito.' });

    } catch (error) {
        console.error(`Error al eliminar el usuario ${uid}:`, error);
        if (error.code === 'auth/user-not-found') {
             return response.status(404).json({ success: false, message: 'El usuario especificado no existe.' });
        }
        return response.status(500).json({ success: false, message: 'Error interno del servidor.' });
    }
});
