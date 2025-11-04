// funciones_masivas.js

const admin = require("firebase-admin");
const { Storage } = require('@google-cloud/storage');
const storageClient = new Storage(); // Cambiado a storageClient para evitar conflicto de nombres
const db = admin.database();
const xlsx = require('xlsx');

// --- CONSTANTES ---
const BATCH_SIZE = 500; 
const DEFAULT_ESTATUS_KEY = 'esr_al_corriente'; 
const RESIDENTE_ROLES = [{ key: '-Nvz6XHQFlF_WoInt1aR' }]; 
const DEFAULT_PASSWORD = 'Password.123';

// =========================================================
// 🚨 FALTA DEFINICIÓN (DEBES COMPLETAR ESTAS FUNCIONES)
// =========================================================
async function loadCatalog(path) {
    const snapshot = await db.ref(path).once('value');
    const rawData = snapshot.val(); 

    if (!rawData) {
        return {}; // Devuelve objeto vacío si no hay datos
    }

    const catalogMap = {};
    const isCatalogAnidado = path.includes('zonas_habitacionales') || path.includes('estatus');
    
    // Solo transforma si la ruta es una de las que usa la estructura anidada (IDs aleatorios)
    if (isCatalogAnidado) {
        
        // rawData es el objeto que contiene las keys aleatorias (-ObaJolD...)
        Object.keys(rawData).forEach(firebaseId => {
            const item = rawData[firebaseId];
            
            // Verificamos que tenga el campo 'clave'
            if (item && item.clave) {
                // Mapea la CLAVE real (ej: "Z-01" o "esr_al_corriente") al ID de Firebase
                // Esto crea el mapa { "CLAVE": "ID_FIREBASE" }
                catalogMap[item.clave] = firebaseId; 
            }
        });
        return catalogMap;
    }
    
    // Si no es un catálogo anidado, devuelve el objeto original
    return rawData;
}

/**
 * [DEBE COMPLETARSE] Pre-valida la estructura de cada registro en el lote.
 * (Asumimos que valida REQUIRED_FIELDS y si la acción es válida, etc.)
 */
async function preValidateBatch(residentData) {
    // ⚠️ DEBES AÑADIR TU LÓGICA DE VALIDACIÓN AQUÍ ⚠️
    // Por simplicidad, devolvemos los datos sin errores
    return { validData: residentData, preCheckErrors: [] };
}

/**
 * Procesa un lote de residentes, realizando operaciones CRUD en Auth y RTDB.
 * 🚨 AHORA RECIBE zonaHabitacionalId y estatusIdsMap como argumentos
 */
/**
 * Procesa un lote de residentes, realizando operaciones CRUD en Auth y RTDB.
 * Acumula el detalle de errores de ejecución manejando fallos de Auth individualmente.
 */
async function processBatch(batch, zonaHabitacionalId, estatusIdsMap) { 
    const updatesRTDB = {};
    const authPromises = []; 
    const authDeletions = []; 
    
    let contador = { agregar: 0, actualizar: 0, eliminar: 0, errores: 0 };
    let erroresDetalle = []; 
    
    // 1. Fase de Preparación y Acumulación de Promesas
    for (const data of batch) {
        // Asumiendo que el campo de email puede ser 'correo' o 'email'
        const { clave, email: rawEmail, nombre, residencia, estatus: estatusKeyFromCsv, acción, password } = data;
        
        // Saneamiento básico
        const email = String(rawEmail || '').trim();
        const residenteRefRTDB = `sgss/residentes/${clave}`; 
        const estatusId = estatusIdsMap[estatusKeyFromCsv] || estatusIdsMap[DEFAULT_ESTATUS_KEY]; 

        try {
            if (acción === 'agregar') {
                const userPropsCreate = { uid: clave, email, displayName: nombre, disabled: false };
                let finalPassword = password;
                
                // Lógica de Contraseña por Defecto
                if (!finalPassword || String(finalPassword).trim().length === 0) {
                    finalPassword = DEFAULT_PASSWORD; 
                }
                userPropsCreate.password = finalPassword;
                
                // ✅ ESTRATEGIA CLAVE: Hacemos que la promesa de Auth NUNCA falle
                // Si falla, devuelve un objeto { success: false, error }
                const authPromise = admin.auth().createUser(userPropsCreate)
                    .then(() => ({ success: true, uid: clave, acción: 'agregar' }))
                    .catch(error => {
                        return { success: false, uid: clave, acción: 'agregar', error: error }; 
                    });

                authPromises.push(authPromise);
                
                // Preparamos la actualización de RTDB (La ejecución se hará después de Promise.all)
                updatesRTDB[residenteRefRTDB] = {
                    clave, nombre, residencia, email, 
                    id_estatus: estatusId, 
                    zona_habitacional_id: zonaHabitacionalId, 
                    roles: RESIDENTE_ROLES,
                    fechaCreacion: admin.database.ServerValue.TIMESTAMP
                };

            } else if (acción === 'actualizar') {
                const userPropsUpdate = { email, displayName: nombre };
                if (password) { userPropsUpdate.password = password; } 
                
                // ✅ ESTRATEGIA CLAVE: La promesa de actualizar TAMPOCO debe fallar
                const authPromise = admin.auth().updateUser(clave, userPropsUpdate)
                    .then(() => ({ success: true, uid: clave, acción: 'actualizar' }))
                    .catch(error => {
                         // Los errores de actualización (ej. UID no existe) se capturan aquí
                        return { success: false, uid: clave, acción: 'actualizar', error: error }; 
                    });
                
                authPromises.push(authPromise);

                // Preparamos la actualización de RTDB
                updatesRTDB[residenteRefRTDB] = {
                    clave, nombre, residencia, email, 
                    id_estatus: estatusId, 
                    zona_habitacional_id: zonaHabitacionalId, 
                    fechaActualizacion: admin.database.ServerValue.TIMESTAMP
                };

            } else if (acción === 'eliminar') {
                authDeletions.push(clave);
                // Preparamos la eliminación de RTDB
                updatesRTDB[residenteRefRTDB] = null; 
            }
        } catch (error) {
            // Captura errores SÍNCRONOS (ej. problemas de sintaxis o lógica previa)
            const mensajeError = `Clave ${clave} (${acción}) falló SINCRONICAMENTE: ${error.message}`;
            console.error(mensajeError, error);
            
            contador.errores++;
            erroresDetalle.push(mensajeError); 
            // Si falla la preparación, es mejor no incluirlo en RTDB
            delete updatesRTDB[residenteRefRTDB]; 
        }
    } // FIN del for (const data of batch)

    // 2. Ejecución y Post-Procesamiento de Operaciones Asíncronas
    
    // A. Ejecutar todas las promesas de Auth
    const authResults = await Promise.all(authPromises);

    authResults.forEach(result => {
        if (result.success) {
            // Contabilizar éxitos
            if (result.acción === 'agregar') contador.agregar++;
            if (result.acción === 'actualizar') contador.actualizar++;
            
        } else {
            // Contabilizar y detallar fallos de Auth
            const mensajeError = `Clave ${result.uid} (${result.acción}) falló: ${result.error.message}`;
            console.error(mensajeError);
            contador.errores++;
            erroresDetalle.push(mensajeError); 
            
            // Si Auth falló (agregar/actualizar), debemos remover la entrada de RTDB
            if (result.acción === 'agregar' || result.acción === 'actualizar') {
                const residenteRefRTDB = `sgss/residentes/${result.uid}`;
                delete updatesRTDB[residenteRefRTDB];
            }
        }
    });

    // B. Ejecutar eliminaciones masivas (Auth)
    if (authDeletions.length > 0) {
        const deleteResult = await admin.auth().deleteUsers(authDeletions);
        
        // Los fallos en deleteUsers (ej. UID no existe) también se detallan
        if (deleteResult.failureCount > 0) {
            deleteResult.errors.forEach(err => {
                const mensajeFallo = `Fallo en borrado Auth para UID ${err.uid}: ${err.error.message}`;
                console.warn(mensajeFallo);
                erroresDetalle.push(mensajeFallo);
                // Si falla Auth, no queremos que RTDB intente borrar algo que ya puede estar borrado
                const residenteRefRTDB = `sgss/residentes/${err.uid}`;
                delete updatesRTDB[residenteRefRTDB]; 
            });
            // Restamos los fallos del total eliminado y sumamos al contador de errores
            contador.eliminar += deleteResult.successCount;
            contador.errores += deleteResult.failureCount; 
        } else {
            contador.eliminar += authDeletions.length;
        }
    }

    // C. Ejecutar la actualización/eliminación de Realtime Database
    if (Object.keys(updatesRTDB).length > 0) {
        await db.ref('/').update(updatesRTDB);
    }
    
    console.log(`Lote procesado. Agregados: ${contador.agregar}, Actualizados: ${contador.actualizar}, Eliminados: ${contador.eliminar}, Errores: ${contador.errores}.`);
    
    // 3. Devolver el resumen y el detalle de errores
    return { 
        agregar: contador.agregar, 
        actualizar: contador.actualizar, 
        eliminar: contador.eliminar, 
        errores: contador.errores,
        erroresDetalle // Enviamos el detalle al frontend
    }; 
}

// =========================================================
// LÓGICA PRINCIPAL DE PROCESAMIENTO (CORREGIDA)
// =========================================================

/**
 * Lógica principal llamada por el wrapper CORS en index.js.
 */
const procesarCargaMasivaLogic = async (request, response) => {

    if (request.method !== 'POST') {
        return response.status(405).json({ success: false, message: 'Método no permitido. Solo se acepta POST.' });
    }
    
    const { fileName, bucketName, adminUid } = request.body; 
    console.log(`Payload received: fileName='${fileName}', bucketName='${bucketName}'`);
    console.log(`Longitud del fileName: ${fileName ? fileName.length : 'N/A'}`);

    if (!fileName || !bucketName) {
        return response.status(400).json({ success: false, message: 'Faltan parámetros: fileName o bucketName.' });
    }
    let finalFileName = fileName;
    if (finalFileName && !finalFileName.startsWith('uploads/')) {
        finalFileName = `uploads/${fileName}`;
        console.log(`RUTA CORREGIDA A: ${finalFileName}`); 
    }
    const match = finalFileName.match(/_clave_([A-Za-z0-9-_]+)\.xlsx$/i);
    const zonaHabitacionalClave = match ? match[1] : null;
    let zonaHabitacionalId; 
    let estatusIdsMap; 

    try {
        // A. Carga de Metadatos y Catálogos
        const zonasMap = await loadCatalog('sgss/catalogos/zonas_habitacionales');
        const estatusMap = await loadCatalog('sgss/catalogos/estatus', 'residentes');

        // B. VALIDACIÓN DE ZONA HABITACIONAL
        if (!zonaHabitacionalClave || !zonasMap[zonaHabitacionalClave]) {
             return response.status(400).json({ success: false, type: 'CRITICO', message: `La clave de zona habitacional "${zonaHabitacionalClave || 'AUSENTE'}" no es válida...` });
        }
        if (!estatusMap[DEFAULT_ESTATUS_KEY]) {
             return response.status(500).json({ success: false, type: 'CRITICO', message: `Error interno: La clave de estatus por defecto (${DEFAULT_ESTATUS_KEY}) no se encontró.` });
        }

        zonaHabitacionalId = zonasMap[zonaHabitacionalClave];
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

// =========================================================
// EXPORTACIÓN DE LAS FUNCIONES DE LÓGICA
// =========================================================
module.exports = {
    procesarCargaMasivaLogic,
    processBatch,
    loadCatalog, // Exportar para uso en tests
    preValidateBatch, // Exportar para uso en tests
};