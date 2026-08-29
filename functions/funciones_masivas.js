// funciones_masivas.js v1.15

const admin = require("firebase-admin");
const { Storage } = require('@google-cloud/storage');
const storageClient = new Storage(); // Cambiado a storageClient para evitar conflicto de nombres
const db = admin.database();
const xlsx = require('xlsx');
const crypto = require('crypto');

// --- CONSTANTES ---
const BATCH_SIZE = 500; 
const DEFAULT_ESTATUS_KEY = 'esr_al_corriente'; 
const RESIDENTE_ROLES = [{ key: '-Nvz6XHQFlF_WoInt1aR' }]; 
const DEFAULT_PASSWORD = 'sgss.123';
const hashOptions = {
    hash: {
        algorithm: 'MD5',
        rounds: 0 // MD5 estándar no usa rounds en Firebase Import
    }
};

// =========================================================
// 🚨 FALTA DEFINICIÓN (DEBES COMPLETAR ESTAS FUNCIONES)
// =========================================================
async function loadCatalog(path, filterType = null) {
    // funciones_masivas.js v1.9
    const snapshot = await db.ref(path).once('value');
    const rawData = snapshot.val(); 

    if (!rawData) {
        return {}; // Devuelve objeto vacío si no hay datos
    }

    const catalogMap = {};    

    // ⭐️ CORRECCIÓN DEFINITIVA: Lógica específica para cada tipo de catálogo.
    if (path.includes('estatus')) {
        Object.keys(rawData).forEach(firebaseId => {
            const item = rawData[firebaseId];
            if (filterType && item.tipo !== filterType) {
                return; 
            }
            // Mapea tanto la 'clave' como la 'descripcion' (ambas en minúsculas) al ID de Firebase.
            if (item && item.clave) {
                catalogMap[String(item.clave).trim().toLowerCase()] = firebaseId;
            }
            if (item && item.descripcion) {
                catalogMap[String(item.descripcion).trim().toLowerCase()] = firebaseId;
            }
        });
    } else if (path.includes('zonas_habitacionales')) {
        Object.keys(rawData).forEach(firebaseId => {
            const item = rawData[firebaseId];
            // Para zonas, solo mapeamos por la 'clave' (ej. "Z-01")
            if (item && item.clave) {
                catalogMap[String(item.clave).trim().toLowerCase()] = firebaseId;
            }
        });
    } else {
        // Si no es un catálogo conocido, devuelve el objeto original
        return rawData;
    }
    return catalogMap;
}

async function preValidateBatch(residentData) {
    // ⚠️ DEBES AÑADIR TU LÓGICA DE VALIDACIÓN AQUÍ ⚠️
    // Por simplicidad, devolvemos los datos sin errores
    return { validData: residentData, preCheckErrors: [] };
}

/**
 * Procesa un lote de residentes, realizando operaciones CRUD en Auth y RTDB.
 * 🚨 AHORA INCLUYE LOGS DE DIAGNÓSTICO DETALLADOS PARA EL ESTATUS.
 
async function processBatch(batch, zonaHabitacionalId, estatusIdsMap) { 
    // --- ESTRUCTURAS DE DATOS PARA PROCESAMIENTO POR ACCIÓN ---
    const updatesRTDB = {};
    const usersToImport = []; // Para 'agregar' con importUsers
    const uidsToDeleteFromCsv = []; // Para 'eliminar'

    // ⭐️ MEJORA: Mapa para almacenar los datos originales de los usuarios a actualizar o que se intentan agregar.
    const originalUserData = {};
    const uidsToAdd = batch.filter(d => d.acción === 'agregar').map(d => String(d.clave || '').trim().toLowerCase());
    const uidsToUpdate = batch.filter(d => d.acción === 'actualizar').map(d => String(d.clave || '').trim().toLowerCase());

    // ⭐️ CORRECCIÓN: Mapa para almacenar los UIDs que realmente existen y se van a eliminar.
    const existingAuthUids = new Set();
    const existingUidsToDelete = new Set();

    // --- CONTADORES Y REGISTRO DE ERRORES ---
    let contador = { agregar: 0, actualizar: 0, eliminar: 0, errores: 0 };
    let erroresDetalle = []; 
    
    // ⭐️ CORRECCIÓN DEFINITIVA: Unificar la precarga de Auth en una sola llamada.
    // Se obtienen TODAS las claves del lote, se eliminan duplicados y se normalizan.
    const allUidsToCheck = [...new Set(batch.map(d => String(d.clave || '').trim().toLowerCase()).filter(Boolean))];

    if (allUidsToCheck.length > 0) {
        try {
            // ⭐️ CORRECCIÓN: Dividir la consulta a getUsers en lotes de 100 para no exceder el límite de la API.
            const AUTH_CHUNK_SIZE = 100;
            const getUsersPromises = [];

            for (let i = 0; i < allUidsToCheck.length; i += AUTH_CHUNK_SIZE) {
                const chunk = allUidsToCheck.slice(i, i + AUTH_CHUNK_SIZE);
                getUsersPromises.push(admin.auth().getUsers(chunk.map(uid => ({ uid }))));
            }

            const allGetUsersResults = await Promise.all(getUsersPromises);
            
            // Procesar los resultados de todos los lotes.
            allGetUsersResults.forEach(getUsersResult => {
                getUsersResult.users.forEach(userRecord => {
                    const uidLower = userRecord.uid.toLowerCase();
                    existingAuthUids.add(uidLower);
                    existingUidsToDelete.add(uidLower);
                });
            });

            console.log(`Precarga de Auth: Se verificaron ${allUidsToCheck.length} UIDs en ${getUsersPromises.length} lotes. Existen: ${existingAuthUids.size}.`);
        } catch (error) {
            console.error("Error CRÍTICO en la precarga unificada de Auth:", error);
        }
    }

    // 1. FASE DE PRE-CARGA: Obtener datos originales de RTDB para usuarios a 'actualizar' y 'agregar'.
    const allUidsToPreloadRTDB = [...new Set([...uidsToAdd, ...uidsToUpdate])];
    if (allUidsToPreloadRTDB.length > 0) {
        const fetchPromises = allUidsToPreloadRTDB.map(uid =>
            db.ref(`sgss/residentes/${uid}`).once('value').then(snapshot => {
                if (snapshot.exists()) {
                    originalUserData[uid] = snapshot.val();
                }
            })
        );
        await Promise.all(fetchPromises);
        console.log(`Se precargaron datos de RTDB para ${Object.keys(originalUserData).length} residentes (agregar/actualizar).`);
    }

    // ⭐️ CORRECCIÓN: 1.5. FASE DE PRE-VALIDACIÓN DE EMAILS DENTRO DEL LOTE
    // Detectar correos duplicados dentro del mismo archivo CSV para evitar condiciones de carrera.
    const emailCounts = {};
    const duplicateEmailsInBatch = new Set();
    for (const data of batch) {
        const email = String(data.email || '').trim();
        if (email) { // Solo contamos correos no vacíos
            emailCounts[email] = (emailCounts[email] || 0) + 1;
            if (emailCounts[email] > 1) {
                duplicateEmailsInBatch.add(email);
            }
        }
    }
    if (duplicateEmailsInBatch.size > 0) {
        console.warn(`Se detectaron correos duplicados en el lote: ${[...duplicateEmailsInBatch].join(', ')}`);
    }
    // --- FIN DE LA PRE-VALIDACIÓN ---


    // 2. FASE DE CLASIFICACIÓN: Separar los datos del lote por acción
    for (const data of batch) {
        try {
            // ⭐️ CORRECCIÓN: Normalizar la clave para evitar errores de mayúsculas/minúsculas o espacios.
            const claveOriginal = data.clave;
            const clave = claveOriginal ? String(claveOriginal).trim().toLowerCase() : null;
            const { email: rawEmail, nombre, residencia, estatus: estatusKeyFromCsv, acción, password, qrs_permitidos } = data;
            const email = String(rawEmail || '').trim();

            const residenteRefRTDB = `sgss/residentes/${clave}`;
            
            const estatusKeyLower = estatusKeyFromCsv ? String(estatusKeyFromCsv).trim().toLowerCase() : '';
            const estatusId = estatusIdsMap[estatusKeyLower] || estatusIdsMap[DEFAULT_ESTATUS_KEY];

            let finalQrs = 5;
            if (qrs_permitidos !== undefined) {
                const parsedQrs = parseInt(qrs_permitidos, 10);
                if (!isNaN(parsedQrs) && parsedQrs >= 1 && parsedQrs <= 20) {
                    finalQrs = parsedQrs;
                }
            }

            // ⭐️ MEJORA: Unificar 'agregar' y 'actualizar' para usar importUsers
            // ⭐️ CORRECCIÓN: Validaciones de existencia antes de procesar.
            if (acción === 'agregar' && (existingAuthUids.has(clave) || originalUserData[clave])) {
                let reason = existingAuthUids.has(clave) ? 'ya existe en Authentication' : 'ya existe en la Base de Datos';
                erroresDetalle.push(`Clave ${clave} (agregar) falló: El usuario ${reason} y no se puede agregar de nuevo.`);
                contador.errores++;
                continue; // Saltar al siguiente registro
            }

            // ⭐️ CORRECCIÓN: Validar si el correo está duplicado DENTRO del lote.
            if (duplicateEmailsInBatch.has(email)) {
                erroresDetalle.push(`Clave ${clave} (${acción}) falló: El correo '${email}' está duplicado en este mismo archivo de carga.`);
                contador.errores++;
                continue; // Saltar al siguiente registro
            }

            // ⭐️ CORRECCIÓN: Para 'actualizar', el usuario debe existir tanto en Auth como en RTDB.
            if (acción === 'actualizar' && (!existingAuthUids.has(clave) || !originalUserData[clave])) {
                // Se mantiene el mensaje genérico para no confundir al usuario, pero internamente la validación es más robusta.
                // La causa más común será que no exista en Auth.
                erroresDetalle.push(`Clave ${clave} (actualizar) falló: El usuario no existe y no se puede actualizar.`);
                contador.errores++;
                continue; // Saltar al siguiente registro
            }

            if (acción === 'agregar' || acción === 'actualizar') {
                usersToImport.push({
                    uid: clave,
                    email: email,
                    displayName: nombre,
                    disabled: false,
                    password: (password && String(password).trim()) ? String(password).trim() : (acción === 'agregar' ? DEFAULT_PASSWORD : undefined)
                });

                if (acción === 'agregar') {
                    updatesRTDB[residenteRefRTDB] = {
                        clave, nombre, residencia, email,
                        qrs_permitidos: finalQrs,
                        id_estatus: estatusId,
                        zona_habitacional_id: zonaHabitacionalId,
                        roles: RESIDENTE_ROLES,
                        fechaCreacion: admin.database.ServerValue.TIMESTAMP
                    };
                } else { // acción === 'actualizar'
                    const existingData = originalUserData[clave] || {};
                    updatesRTDB[residenteRefRTDB] = {
                        ...existingData,
                        nombre, residencia, email, id_estatus: estatusId, qrs_permitidos: finalQrs,
                        zona_habitacional_id: zonaHabitacionalId, 
                        fechaActualizacion: admin.database.ServerValue.TIMESTAMP
                    };
                }
            } else if (acción === 'eliminar') {
                if (existingUidsToDelete.has(clave)) {
                    uidsToDeleteFromCsv.push(clave);
                    updatesRTDB[residenteRefRTDB] = null;
                } else {
                    // ⭐️ CORRECCIÓN: Registrar error si se intenta eliminar un usuario que no existe.
                    // 🕵️‍♂️ LOG DE DIAGNÓSTICO: Imprimir el estado exacto en el momento del fallo.
                    console.log(`[DIAGNÓSTICO ELIMINAR] Fallo al buscar la clave: '${clave}'`);
                    console.log(`[DIAGNÓSTICO ELIMINAR] ¿La clave existe en el Set? ${existingUidsToDelete.has(clave)}`);
                    console.log(`[DIAGNÓSTICO ELIMINAR] Contenido del Set 'existingUidsToDelete':`, JSON.stringify([...existingUidsToDelete]));

                    erroresDetalle.push(`Clave ${clave} (eliminar) falló: El usuario no existe y no se puede eliminar.`);
                    contador.errores++;
                    continue; // Saltar al siguiente registro
                }
            }
        } catch (error) {
            const clave = data.clave || 'desconocida';
            const mensajeError = `Error de preparación para clave ${clave}: ${error.message}`;
            console.error(mensajeError, error);
            contador.errores++;
            erroresDetalle.push(mensajeError);
            delete updatesRTDB[`sgss/residentes/${clave}`];
        }
    }

    // 3. FASE DE EJECUCIÓN: Procesar cada acción de forma masiva

    // A. ACCIONES 'AGREGAR' Y 'ACTUALIZAR' con importUsers
    if (usersToImport.length > 0) {
        try {
            const importResult = await admin.auth().importUsers(usersToImport, hashOptions);
            
            // Contar éxitos
            const successUids = new Set(usersToImport.map(u => u.uid)); // Asumimos éxito inicial
            importResult.errors.forEach(err => successUids.delete(usersToImport[err.index].uid));
            
            batch.forEach(u => {
                if (successUids.has(u.clave) && (u.acción === 'agregar' || u.acción === 'actualizar')) {
                    contador[u.acción]++;
                }
            });

            // Si hubo fallos, registrarlos, revertir el conteo y los cambios en RTDB.
            if (importResult.failureCount > 0) {                
                importResult.errors.forEach(err => {
                    const failedUser = usersToImport[err.index];
                    const accionFallida = batch.find(u => u.clave === failedUser.uid)?.acción || 'importación';

                    let mensajeFallo = err.error.message;
                    if (mensajeFallo.includes('EMAIL_EXISTS')) {
                        mensajeFallo = 'No es posible cambiar a un correo que ya existe.';
                    }

                    const mensajeError = `Clave ${failedUser.uid} (${accionFallida}) falló: ${mensajeFallo}`;
                    contador.errores++;
                    erroresDetalle.push(mensajeError);
                    // Revertir la actualización de RTDB para este usuario fallido
                    delete updatesRTDB[`sgss/residentes/${failedUser.uid}`];
                });
            }

        } catch (error) {
            // Error catastrófico en importUsers (ej. mala configuración de hash)
            const mensajeError = `Error crítico en importUsers: ${error.message}`;
            console.error(mensajeError, error);
            // Los contadores de éxito ya están en 0, solo sumamos los errores.
            contador.errores += usersToImport.length; 
            erroresDetalle.push(mensajeError + ". Todos los usuarios de 'agregar/actualizar' en este lote fallaron.");
            
            // Revertir TODOS los cambios de RTDB para este lote de importación
            usersToImport.forEach(user => {
                delete updatesRTDB[`sgss/residentes/${user.uid}`];
            });
        }
    }

    // C. ACCIÓN 'ELIMINAR' con deleteUsers (Lógica corregida)
    if (uidsToDeleteFromCsv.length > 0) { // Ahora esta lista solo contiene UIDs existentes.
        const deleteResult = await admin.auth().deleteUsers(uidsToDeleteFromCsv);
        
        // ⭐️ CORRECCIÓN: Contar éxitos y manejar errores de forma más precisa.
        contador.eliminar += deleteResult.successCount;

        if (deleteResult.failureCount > 0) {
            deleteResult.errors.forEach(err => {
                const mensajeFallo = `Fallo al eliminar Auth para UID ${err.uid}: ${err.error.message}.`;
                contador.errores++;
                erroresDetalle.push(mensajeFallo);
                // Revertir la eliminación en RTDB si el borrado en Auth falló inesperadamente.
                delete updatesRTDB[`sgss/residentes/${err.uid}`];
            });
        }
    }

    // 4. FASE DE COMMIT: Ejecutar la actualización/eliminación masiva en Realtime Database
    if (Object.keys(updatesRTDB).length > 0) {
        await db.ref('/').update(updatesRTDB);
    }
    
    console.log(`Lote procesado. Agregados: ${contador.agregar}, Actualizados: ${contador.actualizar}, Eliminados: ${contador.eliminar}, Errores: ${contador.errores}.`);
    
    // 5. Devolver el resumen y el detalle de errores
    return { 
        agregar: contador.agregar, 
        actualizar: contador.actualizar, 
        eliminar: contador.eliminar, 
        errores: contador.errores,
        erroresDetalle // Enviamos el detalle al frontend
    }; 
}

async function processBatch(batch, zonaHabitacionalId, estatusIdsMap) {
    // --- ESTRUCTURAS DE DATOS PARA PROCESAMIENTO POR ACCIÓN ---
    const updatesRTDB = {};
    const usersToImport = []; // Para 'agregar'/'actualizar' con importUsers
    const uidsToDeleteFromCsv = []; // Para 'eliminar'

    const originalUserData = {};
    const uidsToAdd = batch.filter(d => d.acción === 'agregar').map(d => String(d.clave || '').trim().toLowerCase());
    const uidsToUpdate = batch.filter(d => d.acción === 'actualizar').map(d => String(d.clave || '').trim().toLowerCase());

    const existingAuthUids = new Set();
    const existingUidsToDelete = new Set();

    let contador = { agregar: 0, actualizar: 0, eliminar: 0, errores: 0 };
    let erroresDetalle = [];

    // --- 1. PRECARGA UNIFICADA DE AUTH ---
    const allUidsToCheck = [...new Set(batch.map(d => String(d.clave || '').trim().toLowerCase()).filter(Boolean))];

    if (allUidsToCheck.length > 0) {
        try {
            const AUTH_CHUNK_SIZE = 100;
            const getUsersPromises = [];
            for (let i = 0; i < allUidsToCheck.length; i += AUTH_CHUNK_SIZE) {
                const chunk = allUidsToCheck.slice(i, i + AUTH_CHUNK_SIZE);
                getUsersPromises.push(admin.auth().getUsers(chunk.map(uid => ({ uid }))));
            }
            const allGetUsersResults = await Promise.all(getUsersPromises);
            allGetUsersResults.forEach(getUsersResult => {
                getUsersResult.users.forEach(userRecord => {
                    const uidLower = userRecord.uid.toLowerCase();
                    existingAuthUids.add(uidLower);
                    existingUidsToDelete.add(uidLower);
                });
            });
            console.log(`Precarga Auth: ${existingAuthUids.size} encontrados.`);
        } catch (error) {
            console.error("Error en precarga Auth:", error);
        }
    }

    // --- 2. PRECARGA RTDB ---
    const allUidsToPreloadRTDB = [...new Set([...uidsToAdd, ...uidsToUpdate])];
    if (allUidsToPreloadRTDB.length > 0) {
        const fetchPromises = allUidsToPreloadRTDB.map(uid =>
            db.ref(`sgss/residentes/${uid}`).once('value').then(snapshot => {
                if (snapshot.exists()) originalUserData[uid] = snapshot.val();
            })
        );
        await Promise.all(fetchPromises);
    }

    // --- 3. PRE-VALIDACIÓN DE EMAILS ---
    const emailCounts = {};
    const duplicateEmailsInBatch = new Set();
    for (const data of batch) {
        const email = String(data.email || '').trim();
        if (email) {
            emailCounts[email] = (emailCounts[email] || 0) + 1;
            if (emailCounts[email] > 1) duplicateEmailsInBatch.add(email);
        }
    }

    // --- 4. CLASIFICACIÓN Y PREPARACIÓN (HASHING INCLUIDO) ---
    for (const data of batch) {
        try {
            const clave = data.clave ? String(data.clave).trim().toLowerCase() : null;
            const { email: rawEmail, nombre, residencia, estatus: estatusKeyFromCsv, acción, password, qrs_permitidos } = data;
            const email = String(rawEmail || '').trim();
            const residenteRefRTDB = `sgss/residentes/${clave}`;
            
            const estatusKeyLower = estatusKeyFromCsv ? String(estatusKeyFromCsv).trim().toLowerCase() : '';
            const estatusId = estatusIdsMap[estatusKeyLower] || estatusIdsMap[DEFAULT_ESTATUS_KEY];

            let finalQrs = 5;
            if (qrs_permitidos !== undefined) {
                const parsedQrs = parseInt(qrs_permitidos, 10);
                if (!isNaN(parsedQrs) && parsedQrs >= 1 && parsedQrs <= 20) finalQrs = parsedQrs;
            }

            // Validaciones de Negocio
            if (acción === 'agregar' && (existingAuthUids.has(clave) || originalUserData[clave])) {
                erroresDetalle.push(`Clave ${clave} (agregar) falló: El usuario ya existe.`);
                contador.errores++; continue;
            }
            if (duplicateEmailsInBatch.has(email)) {
                erroresDetalle.push(`Clave ${clave} (${acción}) falló: Correo duplicado en archivo.`);
                contador.errores++; continue;
            }
            if (acción === 'actualizar' && (!existingAuthUids.has(clave) || !originalUserData[clave])) {
                erroresDetalle.push(`Clave ${clave} (actualizar) falló: El usuario no existe.`);
                contador.errores++; continue;
            }

            if (acción === 'agregar' || acción === 'actualizar') {
                // --- LÓGICA DE PASSWORD HASHING ---
                const rawPassword = (password && String(password).trim()) 
                    ? String(password).trim() 
                    : (acción === 'agregar' ? DEFAULT_PASSWORD : null);

                const userToImport = {
                    uid: clave,
                    email: email,
                    displayName: nombre,
                    disabled: false
                };

                // Si hay password (nuevo o actualización), generamos el MD5 para Firebase
                if (rawPassword) {
                    console.log("Password raw:", rawPassword);
                    userToImport.passwordHash = crypto.createHash('md5').update(rawPassword).digest('base64');
                    console.log("Hash generado:", userToImport.passwordHash.toString('base64'));

                }

               
 
                usersToImport.push(userToImport);

                // Preparar RTDB
                if (acción === 'agregar') {
                    updatesRTDB[residenteRefRTDB] = {
                        clave, nombre, residencia, email,
                        qrs_permitidos: finalQrs, id_estatus: estatusId,
                        zona_habitacional_id: zonaHabitacionalId,
                        roles: RESIDENTE_ROLES,
                        fechaCreacion: admin.database.ServerValue.TIMESTAMP
                    };
                } else {
                    updatesRTDB[residenteRefRTDB] = {
                        ...(originalUserData[clave] || {}),
                        nombre, residencia, email, id_estatus: estatusId, qrs_permitidos: finalQrs,
                        zona_habitacional_id: zonaHabitacionalId, 
                        fechaActualizacion: admin.database.ServerValue.TIMESTAMP
                    };
                }
            } else if (acción === 'eliminar' && existingUidsToDelete.has(clave)) {
                uidsToDeleteFromCsv.push(clave);
                updatesRTDB[residenteRefRTDB] = null;
            }
        } catch (error) {
            contador.errores++;
            erroresDetalle.push(`Error preparación clave ${data.clave}: ${error.message}`);
        }
    }

    // --- 5. EJECUCIÓN MASIVA (AUTH) ---
    if (usersToImport.length > 0) {
        try {
            // Se usa hashOptions definido globalmente (MD5)
            const importResult = await admin.auth().importUsers(usersToImport, hashOptions);
            
            const successUids = new Set(usersToImport.map(u => u.uid));
            importResult.errors.forEach(err => {
                const failedUid = usersToImport[err.index].uid;
                successUids.delete(failedUid);
                contador.errores++;
                erroresDetalle.push(`Clave ${failedUid} falló en Auth: ${err.error.message}`);
                delete updatesRTDB[`sgss/residentes/${failedUid}`];
            });

            // Contabilizar éxitos basados en lo que no falló
            batch.forEach(u => {
                const uClave = String(u.clave || '').trim().toLowerCase();
                if (successUids.has(uClave)) contador[u.acción]++;
            });
        } catch (error) {
            console.error("Error crítico importUsers:", error);
            contador.errores += usersToImport.length;
            erroresDetalle.push("Fallo crítico en importación masiva de Auth.");
            usersToImport.forEach(u => delete updatesRTDB[`sgss/residentes/${u.uid}`]);
        }
    }

    if (uidsToDeleteFromCsv.length > 0) {
        const deleteResult = await admin.auth().deleteUsers(uidsToDeleteFromCsv);
        contador.eliminar += deleteResult.successCount;
        deleteResult.errors.forEach(err => {
            contador.errores++;
            erroresDetalle.push(`Error al eliminar UID ${err.uid}: ${err.error.message}`);
            delete updatesRTDB[`sgss/residentes/${err.uid}`];
        });
    }

    // --- 6. COMMIT RTDB ---
    if (Object.keys(updatesRTDB).length > 0) {
        await db.ref('/').update(updatesRTDB);
    }

    return { 
        agregar: contador.agregar, 
        actualizar: contador.actualizar, 
        eliminar: contador.eliminar, 
        errores: contador.errores, 
        erroresDetalle 
    };
}


async function processBatch(batch, zonaHabitacionalId, estatusIdsMap) {
    const updatesRTDB = {};
    const uidsToDeleteFromCsv = []; 
    let contador = { agregar: 0, actualizar: 0, eliminar: 0, errores: 0 };
    let erroresDetalle = [];

    console.log(`🚀 Iniciando procesamiento paralelo de lote: ${batch.length} registros.`);

    // --- 1. PROCESAMIENTO CONCURRENTE (MÁXIMO PERFORMANCE) ---
    // Usamos Promise.all para disparar todas las peticiones a Auth simultáneamente
    const authPromises = batch.map(async (data) => {
        const clave = data.clave ? String(data.clave).trim().toLowerCase() : null;
        if (!clave) return;

        try {
            const { email: rawEmail, nombre, residencia, estatus: estatusKeyFromCsv, acción, password, qrs_permitidos } = data;
            const email = String(rawEmail || '').trim();
            const residenteRefRTDB = `sgss/residentes/${clave}`;
            const estatusKeyLower = estatusKeyFromCsv ? String(estatusKeyFromCsv).trim().toLowerCase() : '';
            const estatusId = estatusIdsMap[estatusKeyLower] || estatusIdsMap[DEFAULT_ESTATUS_KEY];

            if (acción === 'agregar') {
                const rawPassword = (password && String(password).trim()) ? String(password).trim() : DEFAULT_PASSWORD;

                // ⚡️ CREATE USER: El método más seguro para el "sobrecito"
                await admin.auth().createUser({
                    uid: clave,
                    email: email,
                    password: rawPassword,
                    displayName: nombre,
                    disabled: false
                });

                contador.agregar++;
                
                updatesRTDB[residenteRefRTDB] = {
                    clave, nombre, residencia, email,
                    qrs_permitidos: parseInt(qrs_permitidos) || 5,
                    id_estatus: estatusId,
                    zona_habitacional_id: zonaHabitacionalId,
                    roles: RESIDENTE_ROLES,
                    fechaCreacion: admin.database.ServerValue.TIMESTAMP,
                    requiereCambioPassword: true
                };

            } else if (acción === 'actualizar') {
                await admin.auth().updateUser(clave, { email, displayName: nombre });
                contador.actualizar++;
                
                updatesRTDB[residenteRefRTDB] = {
                    nombre, residencia, email, id_estatus: estatusId,
                    zona_habitacional_id: zonaHabitacionalId,
                    fechaActualizacion: admin.database.ServerValue.TIMESTAMP
                };

            } else if (acción === 'eliminar') {
                uidsToDeleteFromCsv.push(clave);
                updatesRTDB[residenteRefRTDB] = null;
            }

        } catch (error) {
            // Log de error individual para no frenar a los otros 499
            if (error.code === 'auth/uid-already-exists' || error.code === 'auth/email-already-exists') {
                console.warn(`⚠️ Saltado ${data.clave}: Ya existe en Auth.`);
            } else {
                console.error(`❌ Error en clave ${data.clave}:`, error.message);
                contador.errores++;
                erroresDetalle.push(`${data.clave}: ${error.message}`);
            }
        }
    });

    // Espera a que termine la ráfaga de Auth
    await Promise.all(authPromises);

    // --- 2. COMMITS MASIVOS (DATABASE) ---
    const rtdbKeys = Object.keys(updatesRTDB).length;
    if (rtdbKeys > 0) {
        console.log(`💾 Guardando ${rtdbKeys} cambios en Realtime Database...`);
        await db.ref('/').update(updatesRTDB);
    }

    if (uidsToDeleteFromCsv.length > 0) {
        console.log(`🗑️ Eliminando ${uidsToDeleteFromCsv.length} usuarios...`);
        await admin.auth().deleteUsers(uidsToDeleteFromCsv);
    }

    console.log(`✅ Lote finalizado. Agregados: ${contador.agregar}, Actualizados: ${contador.actualizar}, Errores: ${contador.errores}`);

    return { ...contador, erroresDetalle };
}

aqui voy hay que desplegar, borrar residente y probar nuevam,ent
async function processBatch(batch, zonaHabitacionalId, estatusIdsMap) {
    const updatesRTDB = {};
    const uidsToDeleteFromCsv = []; 
    const originalUserData = {};

    let contador = { agregar: 0, actualizar: 0, eliminar: 0, errores: 0 };
    let erroresDetalle = [];

    // --- AJUSTE DE SEGURIDAD PARA EVITAR "EXCEEDED QUOTA" ---
    const TAMAÑO_SUB_LOTE = 10;   // Bajamos a 10 para no estresar la API
    const PAUSA_ENTRE_LOTES = 1000; // 1 segundo completo de respiro    const DEFAULT_PASSWORD = "TuPasswordDefault123";

    console.log(`🚀 Iniciando proceso para ${batch.length} registros. (Modo Goteo: 20 registros cada 0.5s)`);

    // --- 1. PRECARGA RTDB ---
    const allUids = batch.map(d => String(d.clave || '').trim().toLowerCase()).filter(Boolean);
    if (allUids.length > 0) {
        const fetchPromises = allUids.map(uid =>
            db.ref(`sgss/residentes/${uid}`).once('value').then(snapshot => {
                if (snapshot.exists()) originalUserData[uid] = snapshot.val();
            })
        );
        await Promise.all(fetchPromises);
    }

    // --- 2. PROCESAMIENTO POR SUB-LOTES ---
    for (let i = 0; i < batch.length; i += TAMAÑO_SUB_LOTE) {
        const subLote = batch.slice(i, i + TAMAÑO_SUB_LOTE);
        
        // Procesamos este pequeño grupo de 20
        await Promise.all(subLote.map(async (data) => {
            const clave = data.clave ? String(data.clave).trim().toLowerCase() : null;
            if (!clave) return;

            try {
                const { email: rawEmail, nombre, residencia, estatus, acción, password, qrs_permitidos } = data;
                const email = String(rawEmail || '').trim();
                const residenteRefRTDB = `sgss/residentes/${clave}`;
                const estatusId = estatusIdsMap[estatus?.trim().toLowerCase()] || estatusIdsMap[DEFAULT_ESTATUS_KEY];

                if (acción === 'agregar') {
                    const rawPassword = (password && String(password).trim()) ? String(password).trim() : DEFAULT_PASSWORD;
                    await admin.auth().createUser({
                        uid: clave, email, password: rawPassword, displayName: nombre
                    });
                    contador.agregar++;
                    updatesRTDB[residenteRefRTDB] = {
                        clave, nombre, residencia, email,
                        qrs_permitidos: parseInt(qrs_permitidos) || 5,
                        id_estatus: estatusId,
                        zona_habitacional_id: zonaHabitacionalId,
                        roles: RESIDENTE_ROLES,
                        fechaCreacion: admin.database.ServerValue.TIMESTAMP,
                        requiereCambioPassword: true
                    };

                } else if (acción === 'actualizar') {
                    // ⚡️ El foco del error de cuota
                    await admin.auth().updateUser(clave, { email, displayName: nombre });
                    contador.actualizar++;
                    updatesRTDB[residenteRefRTDB] = {
                        ...(originalUserData[clave] || {}),
                        nombre, residencia, email, id_estatus: estatusId,
                        zona_habitacional_id: zonaHabitacionalId,
                        fechaActualizacion: admin.database.ServerValue.TIMESTAMP
                    };
                } else if (acción === 'eliminar') {
                    uidsToDeleteFromCsv.push(clave);
                    updatesRTDB[residenteRefRTDB] = null;
                    contador.eliminar++;
                }
            } catch (error) {
                if (error.code !== 'auth/uid-already-exists' && error.code !== 'auth/email-already-exists') {
                    contador.errores++;
                    erroresDetalle.push(`${data.clave}: ${error.message}`);
                }
            }
        }));

        // --- PAUSA OBLIGATORIA (Anti-Throttling) ---
        if (i + TAMAÑO_SUB_LOTE < batch.length) {
            console.log(`⏳ Pausando ${PAUSA_ENTRE_LOTES}ms para resetear cuotas... (${i + subLote.length}/${batch.length})`);
            await new Promise(resolve => setTimeout(resolve, PAUSA_ENTRE_LOTES));
        }
    }

    // --- 3. COMMITS FINALES ---
    if (Object.keys(updatesRTDB).length > 0) {
        await db.ref('/').update(updatesRTDB);
    }
    if (uidsToDeleteFromCsv.length > 0) {
        await admin.auth().deleteUsers(uidsToDeleteFromCsv);
    }

    return { ...contador, erroresDetalle };
}

async function processBatch(batch, zonaHabitacionalId, estatusIdsMap) {
    const updatesRTDB = {};
    const uidsToDeleteFromCsv = []; 
    const originalUserData = {};

    let contador = { agregar: 0, actualizar: 0, eliminar: 0, errores: 0 };
    let erroresDetalle = []; 

    const TAMAÑO_SUB_LOTE = 10;
    const PAUSA_ENTRE_LOTES = 1000;

    console.log(`🚀 Iniciando proceso para ${batch.length} registros.`);

    // --- 1. PRECARGA RTDB (Sin cambios) ---
    const allUids = batch.map(d => String(d.clave || '').trim().toLowerCase()).filter(Boolean);
    if (allUids.length > 0) {
        const fetchPromises = allUids.map(uid =>
            db.ref(`sgss/residentes/${uid}`).once('value').then(snapshot => {
                if (snapshot.exists()) originalUserData[uid] = snapshot.val();
            })
        );
        await Promise.all(fetchPromises);
    }

    // --- 2. PROCESAMIENTO (Lógica protegida) ---
    for (let i = 0; i < batch.length; i += TAMAÑO_SUB_LOTE) {
        const subLote = batch.slice(i, i + TAMAÑO_SUB_LOTE);
        
        await Promise.all(subLote.map(async (data) => {
            const clave = data.clave ? String(data.clave).trim().toLowerCase() : null;
            if (!clave) return;

            try {
                const { email: rawEmail, nombre, residencia, estatus, acción, password, qrs_permitidos } = data;
                const email = String(rawEmail || '').trim();
                const residenteRefRTDB = `sgss/residentes/${clave}`;
                const estatusId = estatusIdsMap[estatus?.trim().toLowerCase()] || estatusIdsMap[DEFAULT_ESTATUS_KEY];

                if (acción === 'agregar') {
                    const rawPassword = (password && String(password).trim()) ? String(password).trim() : DEFAULT_PASSWORD;
                    await admin.auth().createUser({
                        uid: clave, email, password: rawPassword, displayName: nombre
                    });
                    
                    // Solo se ejecuta si createUser NO falló
                    contador.agregar++;
                    updatesRTDB[residenteRefRTDB] = {
                        clave, nombre, residencia, email,
                        qrs_permitidos: parseInt(qrs_permitidos) || 5,
                        id_estatus: estatusId,
                        zona_habitacional_id: zonaHabitacionalId,
                        roles: RESIDENTE_ROLES,
                        fechaCreacion: admin.database.ServerValue.TIMESTAMP,
                        requiereCambioPassword: true
                    };

                } else if (acción === 'actualizar') {
                    await admin.auth().updateUser(clave, { email, displayName: nombre });
                    
                    // Solo se ejecuta si updateUser NO falló
                    contador.actualizar++;
                    updatesRTDB[residenteRefRTDB] = {
                        ...(originalUserData[clave] || {}),
                        nombre, residencia, email, id_estatus: estatusId,
                        zona_habitacional_id: zonaHabitacionalId,
                        fechaActualizacion: admin.database.ServerValue.TIMESTAMP
                    };
                } else if (acción === 'eliminar') {
                    // Verificamos si existe en Auth antes de agregarlo a la lista de borrado
                    await admin.auth().getUser(clave); 
                    
                    uidsToDeleteFromCsv.push(clave);
                    updatesRTDB[residenteRefRTDB] = null;
                    contador.eliminar++;
                }
            } catch (error) {
                // Manejo de errores con traducción
                contador.errores++;
                let msgEsp = "";
                
                if (error.code === 'auth/user-not-found' || error.message.includes('no user record')) {
                    msgEsp = "El usuario no existe en el sistema de autenticación.";
                } else if (error.code === 'auth/email-already-exists') {
                    msgEsp = "Este correo ya está registrado con otro usuario.";
                } else if (error.code === 'auth/uid-already-exists') {
                    msgEsp = "Esta clave ya existe.";
                } else if (error.code === 'auth/invalid-email') {
                    msgEsp = "El formato del correo electrónico es incorrecto.";
                } else if (error.code === 'auth/quota-exceeded') {
                    msgEsp = "Límite de velocidad excedido. Intente con un lote más pequeño.";
                } else {
                    msgEsp = `Error inesperado: ${error.message}`;
                }

                erroresDetalle.push({
                    Clave: clave,
                    Accion: acción.toUpperCase(),
                    Error: msgEsp
                });
            }
        }));

        if (i + TAMAÑO_SUB_LOTE < batch.length) {
            await new Promise(resolve => setTimeout(resolve, PAUSA_ENTRE_LOTES));
        }
    }

    // --- 3. COMMITS FINALES (Sin cambios) ---
    if (Object.keys(updatesRTDB).length > 0) await db.ref('/').update(updatesRTDB);
    if (uidsToDeleteFromCsv.length > 0) await admin.auth().deleteUsers(uidsToDeleteFromCsv);

    return { ...contador, erroresDetalle };
}
*/
/*
async function processBatch(batch, zonaHabitacionalId, estatusIdsMap) {
    const updatesRTDB = {};
    const uidsToDeleteFromCsv = []; 
    const originalUserData = {};

    let contador = { agregar: 0, actualizar: 0, eliminar: 0, errores: 0 };
    let erroresParaArchivo = []; // Solo para el Excel

    const TAMAÑO_SUB_LOTE = 10;
    const PAUSA_ENTRE_LOTES = 1000;

    // --- 1. PRECARGA RTDB ---
    const allUids = batch.map(d => String(d.clave || '').trim().toLowerCase()).filter(Boolean);
    if (allUids.length > 0) {
        const fetchPromises = allUids.map(uid =>
            db.ref(`sgss/residentes/${uid}`).once('value').then(snapshot => {
                if (snapshot.exists()) originalUserData[uid] = snapshot.val();
            })
        );
        await Promise.all(fetchPromises);
    }

    // --- 2. PROCESAMIENTO ---
    for (let i = 0; i < batch.length; i += TAMAÑO_SUB_LOTE) {
        const subLote = batch.slice(i, i + TAMAÑO_SUB_LOTE);
        
        await Promise.all(subLote.map(async (data) => {
            const clave = data.clave ? String(data.clave).trim().toLowerCase() : null;
            if (!clave) return;

            try {
                const { email: rawEmail, nombre, residencia, estatus, acción, password, qrs_permitidos } = data;
                const email = String(rawEmail || '').trim();
                const residenteRefRTDB = `sgss/residentes/${clave}`;
                const estatusId = estatusIdsMap[estatus?.trim().toLowerCase()] || estatusIdsMap[DEFAULT_ESTATUS_KEY];

                if (acción === 'agregar') {
                    const rawPassword = (password && String(password).trim()) ? String(password).trim() : DEFAULT_PASSWORD;
                    await admin.auth().createUser({ uid: clave, email, password: rawPassword, displayName: nombre });
                    
                    contador.agregar++;
                    updatesRTDB[residenteRefRTDB] = {
                        clave, nombre, residencia, email,
                        qrs_permitidos: parseInt(qrs_permitidos) || 5,
                        id_estatus: estatusId,
                        zona_habitacional_id: zonaHabitacionalId,
                        roles: RESIDENTE_ROLES,
                        fechaCreacion: admin.database.ServerValue.TIMESTAMP,
                        requiereCambioPassword: true
                    };

                } else if (acción === 'actualizar') {
                    await admin.auth().updateUser(clave, { email, displayName: nombre });
                    contador.actualizar++;
                    updatesRTDB[residenteRefRTDB] = {
                        ...(originalUserData[clave] || {}),
                        nombre, residencia, email, id_estatus: estatusId,
                        zona_habitacional_id: zonaHabitacionalId,
                        fechaActualizacion: admin.database.ServerValue.TIMESTAMP
                    };
                } else if (acción === 'eliminar') {
                    await admin.auth().getUser(clave);
                    uidsToDeleteFromCsv.push(clave);
                    updatesRTDB[residenteRefRTDB] = null;
                    contador.eliminar++;
                }
            } catch (error) {
                contador.errores++;
                let msgEsp = "";
                if (error.code === 'auth/user-not-found' || error.message.includes('no user record')) {
                    msgEsp = "El usuario no existe en Authentication.";
                } else if (error.code === 'auth/email-already-exists') {
                    msgEsp = "El correo ya está registrado.";
                } else {
                    msgEsp = error.message;
                }

                // Guardamos para el Excel
                erroresParaArchivo.push({ clave, accion: (data.acción || 'N/A'), error: msgEsp });
            }
        }));

        if (i + TAMAÑO_SUB_LOTE < batch.length) {
            await new Promise(resolve => setTimeout(resolve, PAUSA_ENTRE_LOTES));
        }
    }

    // --- 3. COMMITS FINALES ---
    if (Object.keys(updatesRTDB).length > 0) await db.ref('/').update(updatesRTDB);
    if (uidsToDeleteFromCsv.length > 0) await admin.auth().deleteUsers(uidsToDeleteFromCsv);

    // --- 4. EXCEL Y LIGA ---
    let urlReporte = null;
    if (erroresParaArchivo.length > 0) {
        try {
            const bucket = admin.storage().bucket();
            const file = bucket.file(`temporales/errores_${Date.now()}.csv`);
            const csvContent = "\uFEFFClave,Accion,Error\n" + 
                erroresParaArchivo.map(e => `${e.clave},${e.accion},"${e.error}"`).join("\n");

            await file.save(csvContent, { contentType: 'text/csv; charset=utf-8' });
            
            const [url] = await file.getSignedUrl({
                action: 'read',
                expires: Date.now() + 3600000 // 1 hora
            });
            urlReporte = url;
        } catch (err) {
            console.error("Error link:", err);
        }
    }

    // Retornamos erroresDetalle VACÍO para limpiar la pantalla, la info está en urlReporte
    return { 
        ...contador, 
        erroresDetalle: [], 
        urlReporte 
    };
}
*/
async function processBatch(batch, zonaHabitacionalId, estatusIdsMap) {
    const updatesRTDB = {};
    const uidsToDeleteFromCsv = []; 
    const originalUserData = {};

    let contador = { agregar: 0, actualizar: 0, eliminar: 0, errores: 0 };
    let erroresDetalle = []; 

    const TAMAÑO_SUB_LOTE = 10;
    const PAUSA_ENTRE_LOTES = 1000;

    // --- 1. PRECARGA RTDB ---
    const allUids = batch.map(d => String(d.clave || '').trim().toLowerCase()).filter(Boolean);
    if (allUids.length > 0) {
        const fetchPromises = allUids.map(uid =>
            db.ref(`sgss/residentes/${uid}`).once('value').then(snapshot => {
                if (snapshot.exists()) originalUserData[uid] = snapshot.val();
            })
        );
        await Promise.all(fetchPromises);
    }

    // --- 2. PROCESAMIENTO ---
    for (let i = 0; i < batch.length; i += TAMAÑO_SUB_LOTE) {
        const subLote = batch.slice(i, i + TAMAÑO_SUB_LOTE);
        
        await Promise.all(subLote.map(async (data) => {
            const clave = data.clave ? String(data.clave).trim().toLowerCase() : null;
            if (!clave) return;

            try {
                const { email: rawEmail, nombre, residencia, estatus, acción, password, qrs_permitidos } = data;
                const email = String(rawEmail || '').trim();
                const residenteRefRTDB = `sgss/residentes/${clave}`;
                const estatusId = estatusIdsMap[estatus?.trim().toLowerCase()] || estatusIdsMap[DEFAULT_ESTATUS_KEY];

                if (acción === 'agregar') {
                    const rawPassword = (password && String(password).trim()) ? String(password).trim() : DEFAULT_PASSWORD;
                    await admin.auth().createUser({ uid: clave, email, password: rawPassword, displayName: nombre });
                    
                    contador.agregar++;
                    updatesRTDB[residenteRefRTDB] = {
                        clave, nombre, residencia, email,
                        qrs_permitidos: parseInt(qrs_permitidos) || 5,
                        id_estatus: estatusId,
                        zona_habitacional_id: zonaHabitacionalId,
                        roles: RESIDENTE_ROLES,
                        fechaCreacion: admin.database.ServerValue.TIMESTAMP,
                        requiereCambioPassword: true
                    };

                } else if (acción === 'actualizar') {
                    await admin.auth().updateUser(clave, { email, displayName: nombre });
                    contador.actualizar++;
                    updatesRTDB[residenteRefRTDB] = {
                        ...(originalUserData[clave] || {}),
                        nombre, residencia, email, id_estatus: estatusId,
                        zona_habitacional_id: zonaHabitacionalId,
                        fechaActualizacion: admin.database.ServerValue.TIMESTAMP
                    };
                } else if (acción === 'eliminar') {
                    await admin.auth().getUser(clave);
                    uidsToDeleteFromCsv.push(clave);
                    updatesRTDB[residenteRefRTDB] = null;
                    contador.eliminar++;
                }
            } catch (error) {
                contador.errores++;
                let msgEsp = "";

                // --- TRADUCCIÓN DE ERRORES ---
                if (error.code === 'auth/uid-already-exists' || error.message.includes('uid already exists')) {
                    msgEsp = "Esta clave ya existe en el sistema.";
                } else if (error.code === 'auth/user-not-found' || error.message.includes('no user record')) {
                    msgEsp = "El usuario no existe en Authentication.";
                } else if (error.code === 'auth/email-already-exists' || error.message.includes('email already exists')) {
                    msgEsp = "El correo ya está registrado por otro usuario.";
                } else if (error.code === 'auth/invalid-email') {
                    msgEsp = "El formato del correo electrónico no es válido.";
                } else if (error.code === 'auth/weak-password') {
                    msgEsp = "La contraseña es muy débil.";
                } else {
                    msgEsp = error.message; // Error genérico
                }

                erroresDetalle.push(`ID ${clave}: ${msgEsp}`);
            }
        }));

        if (i + TAMAÑO_SUB_LOTE < batch.length) {
            await new Promise(resolve => setTimeout(resolve, PAUSA_ENTRE_LOTES));
        }
    }

    // --- 3. COMMITS FINALES ---
    if (Object.keys(updatesRTDB).length > 0) await db.ref('/').update(updatesRTDB);
    if (uidsToDeleteFromCsv.length > 0) await admin.auth().deleteUsers(uidsToDeleteFromCsv);

    return { 
        ...contador, 
        erroresDetalle: erroresDetalle, 
        urlReporte: null 
    };
}

const procesarCargaMasivaLogic = async (request, response) => {

    // --- VALIDACIÓN INICIAL ---
    if (request.method !== 'POST') {
        return response.status(405).json({ success: false, message: 'Método no permitido. Solo se acepta POST.' });
    }
    
    const { fileName, bucketName, adminUid } = request.body; 
    if (!fileName || !bucketName || !adminUid) {
        return response.status(400).json({ success: false, message: 'Faltan parámetros: fileName, bucketName o adminUid.' });
    }

    let finalFileName = fileName;
    if (finalFileName && !finalFileName.startsWith('uploads/')) {
        finalFileName = `uploads/${fileName}`;
        console.log(`RUTA CORREGIDA A: ${finalFileName}`); 
    }

    let zonaHabitacionalId; 
    let estatusIdsMap; 

    try {
        // A. Carga de Metadatos y Catálogos
        console.log("Iniciando carga de catálogos...");
        const estatusMap = await loadCatalog('sgss/catalogos/estatus', 'residentes');
        // ⭐️ LOG DE DIAGNÓSTICO: Imprimir el mapa de estatus justo después de cargarlo.
        console.log('🔍 [DIAGNÓSTICO ESTATUS] Mapa de estatus CARGADO:', JSON.stringify(estatusMap, null, 2));

        // --- INICIO DE LA MODIFICACIÓN ---
        // B. OBTENER ZONA HABITACIONAL DESDE EL PERFIL DEL ADMINISTRADOR
        const adminData = await getAdminDataByUid(adminUid);
        console.log(`Datos del admin ${adminUid} obtenidos:`, adminData);
        zonaHabitacionalId = adminData.zona_habitacional_id;

        if (!zonaHabitacionalId) {
             return response.status(400).json({ success: false, type: 'CRITICO', message: `El administrador no tiene una zona habitacional asignada. La carga no puede continuar.` });
        }
        // --- FIN DE LA MODIFICACIÓN ---

        estatusIdsMap = estatusMap;

        // C. Descargar y parsear el archivo
        const bucket = storageClient.bucket(bucketName);
        const fileRef = bucket.file(finalFileName); // 🚨 RUTA CORREGIDA A finalFileName
        
        const [content] = await fileRef.download(); // content es un Buffer binario
        const workbook = xlsx.read(content, { type: 'buffer' }); // Requiere const xlsx = require('xlsx');
        const sheetName = workbook.SheetNames[0]; 
        const worksheet = workbook.Sheets[sheetName];

        // Convierte la primera hoja a un Array de objetos JSON
        const residentData = xlsx.utils.sheet_to_json(worksheet);

        // D. VALIDACIÓN DE CONTENIDO Y ESTRUCTURA
        if (!Array.isArray(residentData) || residentData.length === 0) {
            return response.status(400).json({ success: false, type: 'CRITICO', message: `El archivo está vacío o no contiene un arreglo JSON válido...` });
        }
        
        // E. VALIDACIÓN PRE-PROCESO DE REGISTROS
        const { validData, preCheckErrors } = await preValidateBatch(residentData);
        
        // F. MOSTRAR ERRORES EN DIÁLOGO O CONTINUAR
        if (preCheckErrors.length > 0) {
             return response.status(400).json({ success: false, type: 'VALIDACION', message: `Se encontraron ${preCheckErrors.length} errores de validación.`, errors: preCheckErrors });
        }

        // G. PROCESAMIENTO POR LOTES
        // ✅ SE AÑADE erroresDetalle para acumular los mensajes de error de ejecución
        const finalSummary = { agregar: 0, actualizar: 0, eliminar: 0, errores: 0, erroresDetalle: [] }; 
        const batchPromises = [];
        for (let i = 0; i < validData.length; i += BATCH_SIZE) {
            const batch = validData.slice(i, i + BATCH_SIZE);
            batchPromises.push(processBatch(batch, zonaHabitacionalId, estatusIdsMap)); 
        }

        const results = await Promise.all(batchPromises);

        results.forEach(res => {
            finalSummary.agregar += res.agregar;
            finalSummary.actualizar += res.actualizar;
            finalSummary.eliminar += res.eliminar;
            finalSummary.errores += res.errores;
            // ✅ ACUMULAR EL DETALLE DE ERRORES DE EJECUCIÓN
            if (res.erroresDetalle && Array.isArray(res.erroresDetalle)) {
                 finalSummary.erroresDetalle.push(...res.erroresDetalle);
            }
        });

        // H. Finalización y limpieza
        await fileRef.delete();

        return response.status(200).json({ 
            success: true, 
            message: 'Carga masiva completada con éxito.',
            summary: finalSummary // ✅ El summary ahora incluye el detalle de errores
        });

    } catch (error) {
        console.error(`Error CRÍTICO durante la carga masiva del archivo ${fileName}:`, error);
        return response.status(500).json({ success: false, type: 'EJECUCION', message: `Ocurrió un error interno en el servidor: ${error.message}` });
    }
};

const getAdminDataByUid = async (uid) => {
    if (!uid) return {};
    
    // Asume que los datos están en 'sgss/usuarios/{uid}'
    const userSnapshot = await db.ref(`sgss/catalogos/usuarios/${uid}`).once('value');

    if (userSnapshot.exists()) {
        const userData = userSnapshot.val();
        // **IMPORTANTE**: Asegúrate de que tu objeto de usuario tiene el campo 'zona_habitacional_clave'
        return {
            zona_habitacional_id: userData.zona_habitacional_id || null,
            zona_habitacional_clave: userData.zona_habitacional_clave || null,
            ...userData // Puedes devolver todos los datos si los necesitas
        };
    }
    return {};
};

const getAdminZone = async (data, context) => {
    // 1. Verificar autenticación (Seguridad)
    if (!context.auth) {
        throw new admin.functions.HttpsError('unauthenticated', 'La solicitud debe estar autenticada.');
    }

    const uid = context.auth.uid; // Obtenemos el UID del usuario autenticado de forma segura

    try {
        // 2. Leer los datos del usuario para obtener las claves de la zona
        const userSnapshot = await db.ref(`sgss/catalogos/usuarios/${uid}`).once('value');
        
        const defaultResponse = { 
            success: true, 
            zona_habitacional_id: null, 
            zona_habitacional_clave: null,
            zona_habitacional_nombre: null,
            message: 'Datos de usuario o zona no encontrados.' 
        };

        if (!userSnapshot.exists()) {
            return defaultResponse;
        }

        const userData = userSnapshot.val();
        
        // ID: Dato fuente del perfil de usuario
        const zonaId = userData.zona_habitacional_id || null;
        
        // CLAVE INICIAL: Intentamos obtenerla del perfil (será null según tu ejemplo)
        let zonaClave = userData.zona_habitacional_clave || null; 
        
        let zonaNombre = null; // Nombre: Lo buscaremos en el catálogo
        
        if (!zonaId) {
             // Si no hay ID, devolvemos lo que tengamos
             defaultResponse.zona_habitacional_clave = zonaClave;
             return defaultResponse; 
        }
        
        // 3. CONSULTA AL CATÁLOGO USANDO ID (Ruta: sgss/catalogos/zonas_habitacionales/{zonaId})
        const zonaCatalogoRef = db.ref(`sgss/catalogos/zonas_habitacionales/${zonaId}`);
        const zonaCatalogoSnapshot = await zonaCatalogoRef.once('value');
        
        if (zonaCatalogoSnapshot.exists()) {
            const zonaData = zonaCatalogoSnapshot.val();
            
            // 4. Obtener NOMBRE del catálogo (Ej: "villas1")
            zonaNombre = zonaData.nombre || null; 
            
            // 5. 🚨 CRUCIAL: Si la CLAVE no se encontró en el perfil, OBTENERLA DEL CATÁLOGO (Ej: "Z-01")
            if (!zonaClave) { 
                 zonaClave = zonaData.clave || null;
            }

            console.log(`Zona ID ${zonaId} cargada. CLAVE: ${zonaClave}, NOMBRE: ${zonaNombre}`);
        } else {
             console.warn(`No se encontró el catálogo para la zona ID: ${zonaId}.`);
        }

        // 6. Devolver todos los datos (ID, CLAVE y NOMBRE)
        return { 
            success: true, 
            zona_habitacional_id: zonaId, 
            zona_habitacional_clave: zonaClave,
            zona_habitacional_nombre: zonaNombre
        };

    } catch (error) {
        console.error("❌ Error al obtener zona del administrador:", error);
        throw new admin.functions.HttpsError('internal', 'Error interno al consultar la zona.');
    }
};

// =========================================================
// EXPORTACIÓN DE LAS FUNCIONES DE LÓGICA
// =========================================================
module.exports = {
    procesarCargaMasivaLogic,
    processBatch,
    loadCatalog, // Exportar para uso en tests
    preValidateBatch, // Exportar para uso en tests
    getAdminZone,
    getAdminDataByUid
};