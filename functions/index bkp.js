// functions/index.js
// Importaciones específicas para HTTP Callable (onCall y HttpsError)
const { onCall, HttpsError } = require('firebase-functions/v2/https'); 
// Importación de onRequest (si usas funciones HTTP REQUEST)
const { onRequest } = require('firebase-functions/v2/https');
const { onSchedule } = require('firebase-functions/v2/scheduler');

const admin = require('firebase-admin');
//const { getDatabase } = require('firebase-admin/database'); // Necesario para guardar el código
//const { getAuth } = require('firebase-admin/auth'); // Necesario para buscar el usuario por email
const nodemailer = require('nodemailer'); // Necesario para enviar el correo
const qrcode = require('qrcode');
const sharp = require('sharp');
const { onValueCreated } = require('firebase-functions/v2/database');


const cors = require('cors')({ origin: true }); // ⬅️ Necesario para la exportación HTTP
//if (admin.apps.length === 0) {
//    admin.initializeApp();
//}
const PROJECT_ID = 'sgss-corporativo1616';
const BUCKET_NAME = `${PROJECT_ID}.firebasestorage.app`;
const DB_URL = `https://${PROJECT_ID}-default-rtdb.firebaseio.com`;
if (admin.apps.length === 0) {
    admin.initializeApp({
        // ⭐️ NUEVA LÍNEA CLAVE: Forzar el uso de credenciales predeterminadas ⭐️
        credential: admin.credential.applicationDefault(), 
        
        // Parámetros existentes
        projectId: PROJECT_ID,
        storageBucket: BUCKET_NAME,
        databaseURL: DB_URL
    });
}
const auth = admin.auth();
const db = admin.database();
const bucket = admin.storage().bucket();

const BUCKET_NAME_TEST = 'sgss-corporativo1616.firebasestorage.app'; // ⭐️ HARDCODEADO PARA PRUEBAS ⭐️

const REQUIRED_SECRETS = ["GMAIL_USER_EMAIL", "GMAIL_USER_PASSWORD"]; 
const functions = require('firebase-functions');
//const { getStorage } = require('firebase-admin/storage');
const { v4: uuidv4 } = require('uuid');
const { handleCRUD, obtenerUsuariosAdmin, crearUsuario, modificarUsuario, eliminarUsuarioFinal} = require('./catalogoHandler');
const { manejarResidentes } = require('./funciones_residentes'); // Importa un módulo
const { procesarCargaMasivaLogic, getAdminZone } = require('./funciones_masivas');

exports.crudCatalogo = onRequest(handleCRUD);
exports.obtenerUsuariosAdmin = obtenerUsuariosAdmin; 
exports.crearUsuario = crearUsuario;          
exports.modificarUsuario = modificarUsuario;
exports.eliminarUsuarioFinal = eliminarUsuarioFinal;

async function deleteVisitaFilesFromStorage(userId, qrId, bucket) {
    const prefix = `visitas/${userId}/${qrId}/`; 
    const [files] = await bucket.getFiles({ prefix: prefix });
    
    // Si no hay archivos, salimos de forma segura
    if (files.length === 0) {
        console.log(`[Storage] No se encontraron archivos para el prefijo: ${prefix}`);
        return;
    }

    // Eliminación segura de todos los archivos encontrados
    const deletionPromises = files.map(file => {
        return file.delete()
            .then(() => console.log(`[Storage] Archivo eliminado: ${file.name}`))
            .catch(error => {
                // Solo logueamos errores que no sean 'Not Found' (código 404)
                if (error.code !== 404) {
                    console.error(`[Storage] Error al borrar el archivo ${file.name}:`, error.message);
                }
                // Las promesas deben resolverse, incluso si hay un error 404
            });
    });

    await Promise.all(deletionPromises);
}
// Función para generar un código de acceso único y aleatorio
function generateAccessCode() {
    const min = 100000;
    const max = 999999;
    return Math.floor(Math.random() * (max - min + 1)) + min;
}

exports.request2FACode = onCall(
    { secrets: REQUIRED_SECRETS, region: 'us-central1' }, // Asegura la región y carga los secretos
    async (request) => {
        const { email, password } = request.data;
        
        if (!email || !password) {
            throw new HttpsError('invalid-argument', 'Correo y contraseña son obligatorios.');
        }

        // 1. Acceso a Secretos y Credenciales
        const emailUser = process.env.GMAIL_USER_EMAIL;
        const emailPass = process.env.GMAIL_USER_PASSWORD;
        
        // Comprobación de seguridad/debug
        if (!emailUser || !emailPass) {
            console.error("Error: Las credenciales de correo (Secretos) no se cargaron.");
            throw new HttpsError('internal', 'Error de configuración del servidor de correo.');
        }

        // 2. Inicializar Nodemailer DENTRO DE LA FUNCIÓN
        const transporter = nodemailer.createTransport({
            service: 'gmail',
            auth: {
                user: emailUser,
                pass: emailPass
            }
        });

        // 3. Generar y Guardar Código
        const accessCode = generateAccessCode();
        const expiresAt = Date.now() + (5 * 60 * 1000); // 5 minutos de expiración
        
        let uid;
        try {
             // Esto realmente debería verificar la contraseña si se recibe, pero para el 2FA
             // simplemente verifica que el usuario exista
             const userRecord = await auth.getUserByEmail(email);
             uid = userRecord.uid;

             // 1. VALIDAR CONTRASEÑA (Si existe la API Key configurada)
             // Se asume Node.js 18+ para usar 'fetch' nativo.
             const webApiKey = process.env.WEB_API_KEY || process.env.GMAIL_API_KEY; // Ajusta según tu config
             if (webApiKey) {
                 const response = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${webApiKey}`, {
                     method: 'POST',
                     headers: { 'Content-Type': 'application/json' },
                     body: JSON.stringify({ email, password, returnSecureToken: true })
                 });
                 if (!response.ok) throw new Error('INVALID_PASSWORD');
             }

             // 2. VERIFICAR PRIMER ACCESO (Falta fechaUltimoCambioPass)
             const userRef = db.ref(`sgss/catalogos/usuarios/${uid}`);
             const resRef = db.ref(`sgss/residentes/${uid}`);
             const [userSnap, resSnap] = await Promise.all([userRef.once('value'), resRef.once('value')]);
             const userData = userSnap.val() || resSnap.val();

             if (userData && !userData.fechaUltimoCambioPass) {
                 throw new HttpsError('failed-precondition', 'Debe cambiar su contraseña inicial.', { code: 'PASSWORD_CHANGE_REQUIRED' });
             }

        } catch (error) {
             console.error("Usuario no encontrado para 2FA:", error);
             throw new HttpsError('unauthenticated', 'Credenciales no válidas.');
             console.error("Error en validación de credenciales/estado:", error);
             if (error.code === 'failed-precondition') throw error; // Reenviar error de cambio de pass
             throw new HttpsError('unauthenticated', 'Credenciales no válidas o error de autenticación.');
        }

        await db.ref(`2fa_codes/${uid}`).set({
            code: String(accessCode), // Guardar como string
            expiresAt: expiresAt 
        });

        // 4. Definir y Enviar Correo
        const mailOptions = {
            from: emailUser,
            to: email,
            subject: 'Tu Código de Verificación de Acceso',
            html: `<h1>Tu Código: ${accessCode}</h1>
                   <p>Este código expira en 5 minutos. No lo compartas con nadie.</p>`
        };
        
        try {
            await transporter.sendMail(mailOptions);
            return { success: true, message: "Código enviado correctamente." };
        } catch (mailError) {
            console.error("Error al enviar el correo:", mailError); 
            throw new HttpsError("internal", "Error al enviar el código de verificación por correo.");
        }
    }
);

exports.verify2FACode = onCall(async (request) => {
    const { email, code } = request.data;

    if (!email || !code) {
        throw new HttpsError('invalid-argument', 'El correo y el código son obligatorios.');
    }

    let userRecord;
    try {
        userRecord = await auth.getUserByEmail(email);
    } catch (error) {
        console.log(`[AUTH-ERROR] Usuario no existe o falló la búsqueda: ${email}`);
        throw new HttpsError('unauthenticated', 'Credenciales no válidas.');
    }

    const uid = userRecord.uid;
    console.log(`[TRACE] UID obtenido: ${uid}`);

    // 1. Leer Código Guardado
    const snapshot = await db.ref(`2fa_codes/${uid}`).once('value');
    const storedData = snapshot.val();

    if (!storedData) {
        console.log(`[TRACE] Código no encontrado o expirado en DB para UID: ${uid}`);
        throw new HttpsError('unauthenticated', 'Código no solicitado o ha expirado.');
    }

    // 2. Verificar Código y Expiración
    if (storedData.code !== code) {
        return { success: false, error: "Código incorrecto." };
    }

    if (Date.now() > storedData.expiresAt) {
        await db.ref(`2fa_codes/${uid}`).remove();
        console.log(`[TRACE] Código expirado y limpiado para UID: ${uid}`);
        throw new HttpsError('unauthenticated', 'El código ha expirado. Intente iniciar sesión de nuevo.');
    }

    // 3. Éxito: Limpiar el código.
    await db.ref(`2fa_codes/${uid}`).remove();
    console.log(`[TRACE] Código verificado y limpiado. Iniciando búsqueda de roles.`);
    
    // ===============================================================
    // ✅ PASO 4: OBTENER ROLES (Búsqueda Secuencial: Usuarios O Residentes) 🔐
    // ===============================================================
    let rolesArray = [];
    // userRolesKeyArray contendrá el array de objetos de rol (ej: [{key: 'R1'}, ...])
    let userRolesKeyArray = null; 

    try {
        let snapshot;
        
        // Intento 1: Buscar en tabla de USUARIOS
        const userRef = db.ref(`sgss/catalogos/usuarios/${uid}`);
        console.log(`[DB-ROLES] Buscando perfil en RUTA USUARIOS: ${userRef.path}`);
        snapshot = await userRef.once('value');

        if (!snapshot.exists()) {
            // Intento 2: Buscar en tabla de RESIDENTES (si el primero falló)
            const residenteRef = db.ref(`sgss/residentes/${uid}`);
            console.log(`[DB-ROLES] No encontrado en USUARIOS. Buscando en RUTA RESIDENTES: ${residenteRef.path}`);
            snapshot = await residenteRef.once('value');
        }

        if (snapshot.exists()) {
            const userData = snapshot.val();
            // El array de keys de rol se extrae de cualquiera de los perfiles encontrados
            userRolesKeyArray = userData.roles; 
            
            if (Array.isArray(userRolesKeyArray) && userRolesKeyArray.length > 0) {
                 console.log(`[DB-ROLES] Perfil encontrado. Se encontraron ${userRolesKeyArray.length} roles.`);
            } else {
                 console.log(`[DB-ROLES] Perfil encontrado, pero el nodo 'roles' está vacío o no es un array.`);
                 userRolesKeyArray = null;
            }

        } else {
            console.log(`[DB-ROLES] Usuario ${uid} no encontrado en ninguna de las rutas.`);
        }

        // 4b. Procesar y Mapear Roles (La lógica de mapeo se mantiene)
        if (userRolesKeyArray) {
            const rolePromises = userRolesKeyArray.map(async (roleItem) => {
                
                const roleKey = roleItem?.key; 
                
                if (roleKey) {
                    // La búsqueda de la descripción del rol SIEMPRE es en la ruta /sgss/catalogos/roles/
                    const roleDescPath = `sgss/catalogos/roles/${roleKey}/descripcion`;
                    console.log(`[DB-ROLES] Buscando descripción para key: ${roleKey} en ${roleDescPath}`);

                    const roleDescSnapshot = await db.ref(roleDescPath).once('value');
                    const roleDescription = roleDescSnapshot.val(); 
                    
                    if (roleDescription) {
                          console.log(`[DB-ROLES] Descripción encontrada: ${roleDescription}`);
                          return roleDescription.toLowerCase();
                    } else {
                          console.warn(`[DB-ROLES] Advertencia: No se encontró descripción para la key: ${roleKey}`);
                          return null;
                    }
                }
                return null;
            });

            const resolvedRoles = await Promise.all(rolePromises);
            rolesArray = resolvedRoles.filter(role => role); 
        }
        
    } catch (dbError) {
        // Captura cualquier error en la lectura de perfiles o mapeo.
        console.error("❌ CRÍTICO: Error irrecuperable al obtener/mapear roles:", dbError);
        rolesArray = []; 
    }
    
    // Asignar rol por defecto si el mapeo falló o no encontró nada.
    if (rolesArray.length === 0) {
        rolesArray.push('default'); 
    }
    
    // ===============================================================
    // PASO 5: ASIGNAR EL ROL AL CUSTOM CLAIM Y GENERAR TOKEN
    // ===============================================================
    
    try {
        await auth.setCustomUserClaims(uid, { roles: rolesArray });
        console.log(`[CLAIMS] Asignados roles: ${rolesArray.join(', ')} a UID: ${uid}`);

        const customToken = await auth.createCustomToken(uid); 
        
        return { 
            success: true, 
            customToken: customToken, 
            roles: rolesArray
        };
    } catch (authError) {
        // Esto captura errores si Firebase Auth no puede crear el token/claim
        console.error("❌ CRÍTICO: Error al generar Custom Token o Claims:", authError);
        throw new HttpsError('internal', 'Error al finalizar la autenticación. Intente de nuevo.');
    }
});

exports.crudResidentes = onRequest(
    // Parámetros de configuración (opcional, pero buena práctica)
    { region: 'us-central1' }, 
    manejarResidentes
);

exports.procesarCargaMasiva = functions
    // 🚨 Aplicar el timeout y memoria a la Cloud Function exportada
    .runWith({ timeoutSeconds: 300, memory: '512MB', region: 'us-central1' })
    .https.onRequest(async (request, response) => {
        
        // 🚨 CORS WRAPPER: Esto resuelve el error 'Access-Control-Allow-Origin'
        // Llama a la lógica importada después de que CORS esté habilitado
        cors(request, response, () => {
            return procesarCargaMasivaLogic(request, response);
        });
    });

const MILISEGUNDOS_EN_UN_DIA = 24 * 60 * 60 * 1000;

// =========================================================
// 2. Endpoint para obtener Zona (HTTPS CALLABLE - SEGURO)
// =========================================================

/**
 * Función Callable (onCall) para obtener la zona del administrador.
 * NO necesita CORS ni validación de token manual, el SDK lo maneja.
 * Endpoint: /getAdminZone
 */
exports.getAdminZone = functions.https.onCall(getAdminZone);

// =========================================================
// 🔐 FUNCIÓN DE SEGURIDAD: CAMBIO DE CONTRASEÑA OBLIGATORIO
// =========================================================
exports.cambiarPasswordPrimerAcceso = onCall(async (request) => {
    const { newPassword } = request.data;
    
    // 1. Verificar autenticación
    if (!request.auth) {
        throw new HttpsError('unauthenticated', 'El usuario debe estar autenticado para realizar esta operación.');
    }
    
    const uid = request.auth.uid;

    // 2. Validación de complejidad de contraseña (Server-Side)
    if (!newPassword || newPassword.length < 8) {
        throw new HttpsError('invalid-argument', 'La contraseña debe tener al menos 8 caracteres.');
    }
    
    // Regex: Mínimo 8 caracteres, 1 mayúscula, 1 minúscula, 1 número y 1 carácter especial (@$!%*?&)
    const strongPasswordRegex = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[@$!%*?&])[A-Za-z\d@$!%*?&]{8,}$/;
    
    if (!strongPasswordRegex.test(newPassword)) {
         throw new HttpsError('invalid-argument', 'La contraseña es débil. Debe contener mayúsculas, minúsculas, números y caracteres especiales (@$!%*?&).');
    }

    try {
        // 3. Actualizar contraseña en Firebase Authentication
        await auth.updateUser(uid, { password: newPassword });

        // 4. Actualizar fechaUltimoCambioPass en Realtime Database (Busca en usuarios o residentes)
        const userRef = db.ref(`sgss/catalogos/usuarios/${uid}`);
        const resRef = db.ref(`sgss/residentes/${uid}`);
        
        const userSnap = await userRef.once('value');
        const targetRef = userSnap.exists() ? userRef : resRef;
        
        await targetRef.update({
            fechaUltimoCambioPass: admin.database.ServerValue.TIMESTAMP,
            actualizadoPor: uid // Registro de auditoría
        });

        console.log(`[SEGURIDAD] Contraseña actualizada exitosamente para UID: ${uid}`);
        return { success: true, message: "Contraseña actualizada correctamente." };

    } catch (error) {
        console.error(`[cambiarPasswordPrimerAcceso] Error crítico para UID ${uid}:`, error);
        throw new HttpsError('internal', 'Error interno al actualizar la contraseña. Intente más tarde.');
    }
});

exports.generateAndSaveQr = onRequest(async (req, res) => {
    
    // Configuración CORS
    res.set('Access-Control-Allow-Origin', '*');
    if (req.method === 'OPTIONS') {
        res.set('Access-Control-Allow-Methods', 'POST');
        res.set('Access-Control-Allow-Headers', 'Content-Type, Authorization');
        res.set('Access-Control-Max-Age', '3600');
        return res.status(204).send('');
    }

    // Validar método HTTP y cuerpo
    if (req.method !== 'POST' || !req.body) {
        return res.status(405).json({ success: false, message: 'Método no permitido o cuerpo de la solicitud vacío.' });
    }

    const qrData = req.body;
    
    // Desestructuración completa
    const { 
        userId, shortId, residentePhotoBase64, fechaRegistro, 
        nombreVisitante, diaVisita, placas, modelo, color, 
        requestId, // ⬅️ Campo para Idempotencia (opcional, pero recomendado)
        ...restOfData 
    } = qrData; 
    
    const residenteId = userId; 

    // Validar datos mínimos
    if (!residenteId || !fechaRegistro || !nombreVisitante || !diaVisita) {
        return res.status(400).json({ success: false, message: 'Datos de visita incompletos.' });
    }

    try {
        const db = admin.database();
        const ahora = Date.now();
        const limiteTiempo = ahora - MILISEGUNDOS_EN_UN_DIA; 

        // 1. OBTENER DATOS DEL RESIDENTE (MOVIDO PARA VALIDAR LÍMITE PERSONALIZADO)
        const residenteSnapshot = await db.ref(`sgss/residentes/${residenteId}`).once('value');
        if (!residenteSnapshot.exists()) {
            return res.status(404).json({ success: false, message: "No se encontraron datos de residente." });
        }
        const residenteData = residenteSnapshot.val();
        
        // 2. VALIDACIÓN DE LÍMITE DIARIO (USANDO CAMPO qrs_permitidos)
        const limiteDiario = residenteData.qrs_permitidos ? parseInt(residenteData.qrs_permitidos, 10) : 5;
        const visitasRef = db.ref(`visitas/${residenteId}`);
        const visitasSnapshot = await visitasRef
            .orderByChild('timestamp') 
            .startAt(limiteTiempo)      
            .once('value');
        if (visitasSnapshot.numChildren() >= limiteDiario) {
            return res.status(429).json({ success: false, message: `Límite diario de QRs alcanzado (${limiteDiario}).` });
        }

        const nombreResidenteDB = residenteData.nombre || 'Nombre No Asignado'; 
        const casa = residenteData.residencia || 'N/A';
        const zonaId = residenteData.zona_habitacional_id;
        let fraccionamientoNombre = 'N/A';
        
        if (zonaId) {
            const zonaSnapshot = await db.ref(`sgss/catalogos/zonas_habitacionales/${zonaId}`).once('value');
            if (zonaSnapshot.exists()) { fraccionamientoNombre = zonaSnapshot.val().nombre; }
        }
        
        
        // 3. CREAR REGISTRO INICIAL
        const newQrRef = visitasRef.push(); 
        const qrId = newQrRef.key;
        const qrCodeContent = `${residenteId}|${shortId}`; 

        // ⭐️ Generar el DataURL del QR para enviar al cliente (RÁPIDO) ⭐️
        const qrCodeDataURL = await qrcode.toDataURL(qrCodeContent, { type: 'image/png' });
        
        // ⭐️ dataToSave: SÓLO METADATOS ⭐️
        const dataToSave = {
            fechaRegistro,
            nombreVisitante,
            diaVisita,
            placas: placas || null, 
            modelo: modelo || null,
            color: color || null,
            nombreResidente: nombreResidenteDB, 
            casa: casa, 
            fraccionamiento: fraccionamientoNombre,
            residenteId: residenteId, 
            qrId: qrId, 
            shortId: shortId,
            estado: 'pendiente', 
            qrCodePhotoURL: null, 
            residentePhotoURL: null, 
            timestamp: admin.database.ServerValue.TIMESTAMP,
            requestId: requestId || null, // Guardar el Idempotency Key
            ...restOfData 
        };

        // Guardar el registro inicial (RÁPIDO)
        await newQrRef.set(dataToSave);

        // 4. ⭐️ DISPARAR LA FUNCIÓN LENTA (OFFLOADING) ⭐️
        // Creamos el nodo de trabajo pendiente con el Base64 pesado.
        await db.ref(`procesamiento_qr_pending/${qrId}`).set({
            residenteId: residenteId,
            shortId: shortId,
            qrCodeContent: qrCodeContent, // ⬅️ Enviamos solo el contenido para que el worker genere el QR de nuevo
            residentePhotoBase64: residentePhotoBase64, // Base64 PESADO
        });

        // 5. RESPUESTA RÁPIDA (¡LISTO!)
        return res.status(200).json({
            success: true,
            message: 'Registro creado. QR generado. Subida de imágenes en proceso asíncrono.',
            qrId: qrId,
            userId: residenteId, 
            estado: 'pendiente', 
            fraccionamiento: fraccionamientoNombre,
            qrCodeDataURL: qrCodeDataURL, // ⬅️ Enviamos el QR Base64 para el canvas del cliente
        });

    } catch (error) {
        console.error('[generateAndSaveQr] ERROR general:', error);
        return res.status(500).json({ success: false, message: `Error interno del servidor: ${error.message}` });
    }
});

async function uploadImageFromDataUrl(bucket, dataUrl, userId, qrId, type, content, isQr = false) {
    
    // 1. 🛑 DIAGNÓSTICO: Reemplazar el objeto 'bucket' con una nueva instancia
    //    Esto usa la referencia de Storage correctamente inicializada, 
    //    ignorando cualquier posible error en el argumento que se le pasó.
    const bucketInstance = admin.storage().bucket(BUCKET_NAME_TEST);
    
    // 2. DIAGNÓSTICO: Loguear el nombre del bucket que se intenta usar
    console.log(`[Storage Diagnóstico] Bucket usado: ${bucketInstance.name}`);
    
    // 3. DIAGNÓSTICO: Loguear la ruta completa del archivo
    const extension = isQr ? '.png' : '.webp';
    const filename = `visitas/${userId}/${qrId}/${type}${extension}`;
    console.log(`[Storage Diagnóstico] Ruta del archivo: ${filename}`);
    
    const file = bucketInstance.file(filename);

    const base64Data = dataUrl.split(';base64,').pop();
    const imageBuffer = Buffer.from(base64Data, 'base64');
    
    let stream;
    let finalBuffer;
    let contentType;
    
    // ... (Tu lógica de sharp/compresión aquí - sin cambios) ...
    if (!isQr) {
        // Lógica de compresión para la foto del residente
        // ... (resto de sharp/webp) ...
        finalBuffer = await sharp(imageBuffer)
             .resize(800, 800, {
                 fit: sharp.fit.inside,
                 withoutEnlargement: true
             })
             .webp({ quality: 80 })
             .toBuffer();
        
        console.log(`[compresión] Compresión completada. Tamaño final: ${finalBuffer.length} bytes`);
        contentType = 'image/webp';
    } else {
        // Lógica para el QR (se sube como PNG)
        finalBuffer = imageBuffer;
        contentType = 'image/png';
    }
    
    // 4. Crear el stream y loguear justo antes de la operación crítica
    console.log(`[Storage Diagnóstico] Intentando crear WriteStream en el bucket: ${bucketInstance.name}`);

    stream = file.createWriteStream({
        metadata: { contentType: contentType },
    });
    
    // 5. Devolver la Promesa de Subida (sin cambios)
    return new Promise((resolve, reject) => {
        stream.on('error', (err) => {
            console.error(`[Storage Error CRÍTICO] Error en el stream de subida para ${type}:`, err);
            reject(err);
        });
        stream.on('finish', async () => {
            // ... (rest of the finish logic)
            const publicUrl = `https://firebasestorage.googleapis.com/v0/b/${bucketInstance.name}/o/${encodeURIComponent(filename)}?alt=media`;
            console.log(`[Storage ÉXITO] Archivo subido. URL: ${publicUrl}`);
            resolve(publicUrl);
        });
        
        stream.end(finalBuffer);
    });
}


exports.processVisitImages = onValueCreated(
    '/procesamiento_qr_pending/{qrId}', // ⭐️ ESCUCHA EL NODO TEMPORAL ⭐️
    async (event) => {
        
        const db = admin.database();
        const qrData = event.data.val();
        const qrId = event.params.qrId;
        
        const { residenteId, residentePhotoBase64, qrCodeContent } = qrData;

        console.log(`[processVisitImages] Iniciando procesamiento asíncrono para QR: ${qrId}`);

        //const BUCKET_NAME = 'sgss-corporativo1616.appspot.com';
        //const bucket = admin.storage().bucket(BUCKET_NAME);

        
        const photoUrls = {};
        const uploadPromises = [];

        try {
            // 1. GENERAR QR CODE DATAURL (TAREA LENTA: qrcode.toDataURL)
            const qrCodeDataURL = await qrcode.toDataURL(qrCodeContent, { type: 'image/png' });

            // 2. TAREA PESADA 1: Subir el QR 
            uploadPromises.push(
                uploadImageFromDataUrl(bucket, qrCodeDataURL, residenteId, qrId, 'qr_image', qrCodeContent, true)
                .then(url => { photoUrls.qrCodePhotoURL = url; })
            );

            // 3. TAREA PESADA 2: Subir y Comprimir la Foto del Residente
            if (residentePhotoBase64) { 
                uploadPromises.push(
                    uploadImageFromDataUrl(bucket, residentePhotoBase64, residenteId, qrId, 'residente', null, false)
                    .then(url => { photoUrls.residentePhotoURL = url; })
                );
            }
        
            // 4. Ejecutar las subidas en paralelo
            await Promise.all(uploadPromises);
            
            // 5. Actualizar el registro PRINCIPAL
            const updateData = {
                ...photoUrls, // Contiene qrCodePhotoURL y residentePhotoURL
                estado: 'activa', // ⭐️ Marcamos como finalizada ⭐️
            };
            
            await db.ref(`visitas/${residenteId}/${qrId}`).update(updateData);
            
            // 6. Limpiamos el nodo temporal de trabajo
            return event.data.ref.remove(); 

        } catch (error) {
            console.error(`[processVisitImages] Error crítico en QR ID ${qrId}:`, error);
            
            // 7. Marcamos el registro principal como error y limpiamos el nodo temporal.
            await db.ref(`visitas/${residenteId}/${qrId}`).update({ 
                estado: 'error_subida', 
                errorMessage: error.message 
            });
            return event.data.ref.remove(); 
        }
    }
);
const formatearFecha = (date) => {
    const yyyy = date.getFullYear();
    const mm = String(date.getMonth() + 1).padStart(2, '0'); // Los meses son 0-indexados
    const dd = String(date.getDate()).padStart(2, '0');
    return `${dd}/${mm}/${yyyy}`; 
};

/*
exports.consultarRegistrarVisita = onRequest(async (req, res) => {
    console.log('[consultarRegistrarVisita] INICIO DE FUNCIÓN');
    res.set('Access-Control-Allow-Origin', '*');
    
    // 1. Manejo de CORS y Método
    if (req.method === 'OPTIONS') {
        res.set('Access-Control-Allow-Methods', 'POST');
        res.set('Access-Control-Allow-Headers', 'Authorization, Content-Type');
        res.set('Access-Control-Max-Age', '3600');
        return res.status(204).send('');
    }
    if (req.method !== 'POST') {
        return res.status(405).send({ error: 'Solo se acepta el método POST' });
    }

    // 2. Autenticación
    if (!req.headers.authorization || !req.headers.authorization.startsWith('Bearer ')) {
        console.error('No se encontró el token de autenticación en el encabezado.');
        return res.status(403).json({ error: { message: 'La función requiere autenticación.', status: 'UNAUTHENTICATED' } });
    }
    const idToken = req.headers.authorization.split('Bearer ')[1];
    let decodedIdToken;
    try {
        decodedIdToken = await admin.auth().verifyIdToken(idToken);
    } catch (error) {
        console.error('Error al verificar el token:', error);
        return res.status(403).json({ error: { message: 'Token de autenticación no válido.', status: 'UNAUTHENTICATED' } });
    }
    const guardiaId = decodedIdToken.uid;
    
    // 3. Extracción de Datos y Mapeo
    const requestData = req.body.data || {};
    const { qrId: shortId, userId, accion } = requestData; 

    if (!shortId || !userId) {
        console.error(`[consultarRegistrarVisita] Error 400: Parámetros faltantes (shortId: ${shortId}, userId: ${userId})`);
        return res.status(400).json({ error: { message: 'Faltan los parámetros qrId/shortId y/o userId en el campo "data".', status: 'invalid-argument' } });
    }

    const visitasRefRoot = db.ref(`visitas/${userId}`);
    let visita = null;
    let longQrId = null; 

    try {
        // 4. Búsqueda de la visita por el campo 'shortId' (Usa la indexación)
        const consulta = await visitasRefRoot
            .orderByChild('shortId')
            .equalTo(shortId)
            .limitToFirst(1)
            .once('value');
            
        // 5. Validación de Existencia (404)
        if (!consulta.exists()) {
            console.warn(`[consultarRegistrarVisita] Visita no encontrada para shortId: ${shortId} en ruta ${userId}`);
            return res.status(404).json({ error: { message: 'El código QR no es válido o la visita no existe.', status: 'not-found' } });
        }
        
        // Extraer la visita y obtener la clave larga (longQrId)
        consulta.forEach(childSnapshot => {
            visita = childSnapshot.val();
            longQrId = childSnapshot.key;
        });

        // 6. Crear la referencia correcta para las actualizaciones
        const visitaRef = db.ref(`visitas/${userId}/${longQrId}`);
        
        let updatedVisita = { ...visita }; 
        const ahora = new Date(); // Para fecha y hora en la respuesta (el TIMESTAMP lo pone el servidor)
        
        console.log(`[consultarRegistrarVisita] Acción solicitada: ${accion}`);

        // 7. Lógica de Ejecución (Consulta vs. Registro)

        // 7a. Si la acción es solo CONSULTA, terminamos aquí.
        if (accion !== 'entrada' && accion !== 'salida') {
            updatedVisita.qrId = longQrId; 
            console.log(`[consultarRegistrarVisita] Finalizado en modo CONSULTA.`);
            return res.status(200).json({
                success: true,
                message: 'Consulta exitosa.',
                visita: updatedVisita
            });
        }
        
        // 7b. Lógica de Registro (Entrada/Salida)
        let mensaje = '';
        
        if (accion === 'entrada') {
            if (!visita.horaEntrada) {
                const fechaEntradaStr = formatearFecha(ahora); // Obtener la fecha formateada
                
                await visitaRef.update({
                    horaEntrada: admin.database.ServerValue.TIMESTAMP,
                    guardiaEntradaId: guardiaId,
                    estado: 'activa', 
                    fechaEntrada: fechaEntradaStr, // ⭐️ GUARDAMOS LA FECHA DE ENTRADA ⭐️
                });
                
                // Actualizar la copia local para la respuesta JSON
                updatedVisita.horaEntrada = ahora.getTime(); 
                updatedVisita.guardiaEntradaId = guardiaId;
                updatedVisita.estado = 'activa';
                updatedVisita.fechaEntrada = fechaEntradaStr;
                
                mensaje = 'Entrada registrada con éxito.';
            } else {
                return res.status(412).json({ error: { message: 'La entrada ya ha sido registrada para esta visita.', status: 'failed-precondition' } });
            }
        } else if (accion === 'salida') {
             if (visita.horaEntrada && !visita.horaSalida) {
                await visitaRef.update({
                    horaSalida: admin.database.ServerValue.TIMESTAMP,
                    guardiaSalidaId: guardiaId,
                    estado: 'finalizada'
                });
                
                // Actualizar la copia local para la respuesta JSON
                updatedVisita.horaSalida = ahora.getTime(); 
                updatedVisita.guardiaSalidaId = guardiaId;
                updatedVisita.estado = 'finalizada';
                mensaje = 'Salida registrada con éxito. Visita finalizada.';

                // ⭐️ Mover a histórico DESPUÉS de la actualización ⭐️
                await moverVisita(userId, longQrId); 

            } else {
                return res.status(412).json({ error: { message: 'No se puede registrar la salida sin una entrada previa o la visita ya está finalizada.', status: 'failed-precondition' } });
            }
        } 
        
        // 8. Respuesta Final (Registro Exitoso)
        updatedVisita.qrId = longQrId; 
        
        return res.status(200).json({
            success: true,
            message: mensaje,
            visita: updatedVisita
        });
        
    } catch (error) {
        console.error('[consultarRegistrarVisita] ERROR INTERNO FATAL:', error);
        // Devolver un error 500 para fallos inesperados
        return res.status(500).json({ error: { message: `Error interno del servidor: ${error.message}`, status: 'internal' } });
    }
});*/
// Asegúrate de que admin, db y formatearFecha estén disponibles
// const admin = require('firebase-admin'); 
// const db = admin.database(); 
// const { onRequest } = require("firebase-functions/v2/https");
// const { formatearFecha } = require('./utils'); // Asumiendo que formatearFecha está en utils.js
// const { moverVisita } = require('./moverVisita'); // Asumiendo que moverVisita está disponible

exports.consultarRegistrarVisita = onRequest(async (req, res) => {
    console.log('[consultarRegistrarVisita] INICIO DE FUNCIÓN');
    res.set('Access-Control-Allow-Origin', '*');
    
    // 1. Manejo de CORS y Método
    if (req.method === 'OPTIONS') {
        res.set('Access-Control-Allow-Methods', 'POST');
        res.set('Access-Control-Allow-Headers', 'Authorization, Content-Type');
        res.set('Access-Control-Max-Age', '3600');
        return res.status(204).send('');
    }
    if (req.method !== 'POST') {
        return res.status(405).send({ error: 'Solo se acepta el método POST' });
    }

    // 2. Autenticación (Código omitido por brevedad, asumiendo que funciona)
    if (!req.headers.authorization || !req.headers.authorization.startsWith('Bearer ')) {
        console.error('No se encontró el token de autenticación en el encabezado.');
        return res.status(403).json({ error: { message: 'La función requiere autenticación.', status: 'UNAUTHENTICATED' } });
    }
    const idToken = req.headers.authorization.split('Bearer ')[1];
    let decodedIdToken;
    try {
        decodedIdToken = await admin.auth().verifyIdToken(idToken);
    } catch (error) {
        console.error('Error al verificar el token:', error);
        return res.status(403).json({ error: { message: 'Token de autenticación no válido.', status: 'UNAUTHENTICATED' } });
    }
    const guardiaId = decodedIdToken.uid;
    
    // 3. Extracción de Datos y Mapeo
    const requestData = req.body.data || {};
    const { qrId: shortId, userId, accion } = requestData; 

    if (!shortId || !userId) {
        console.error(`[consultarRegistrarVisita] Error 400: Parámetros faltantes (shortId: ${shortId}, userId: ${userId})`);
        return res.status(400).json({ error: { message: 'Faltan los parámetros qrId/shortId y/o userId en el campo "data".', status: 'invalid-argument' } });
    }

    const visitasRefRoot = db.ref(`visitas/${userId}`);
    let visita = null;
    let longQrId = null; 

    try {
        // 4. Búsqueda de la visita por el campo 'shortId'
        const consulta = await visitasRefRoot
            .orderByChild('shortId')
            .equalTo(shortId)
            .limitToFirst(1)
            .once('value');
            
        // 5. Validación de Existencia (404)
        if (!consulta.exists()) {
            console.warn(`[consultarRegistrarVisita] Visita no encontrada para shortId: ${shortId} en ruta ${userId}`);
            return res.status(404).json({ error: { message: 'El código QR no es válido o la visita no existe.', status: 'not-found' } });
        }
        
        // Extraer la visita y obtener la clave larga (longQrId)
        consulta.forEach(childSnapshot => {
            visita = childSnapshot.val();
            longQrId = childSnapshot.key;
        });

        // 6. Crear la referencia correcta para las actualizaciones
        const visitaRef = db.ref(`visitas/${userId}/${longQrId}`);
        
        let updatedVisita = { ...visita }; 
        const ahora = new Date(); // Fecha y hora actual
        
        console.log(`[consultarRegistrarVisita] Acción solicitada: ${accion}`);

        // 7. Lógica de Ejecución (Consulta vs. Registro)

        // 7a. Si la acción es solo CONSULTA, terminamos aquí.
        if (accion !== 'entrada' && accion !== 'salida') {
            updatedVisita.qrId = longQrId; 
            console.log(`[consultarRegistrarVisita] Finalizado en modo CONSULTA.`);
            return res.status(200).json({
                success: true,
                message: 'Consulta exitosa.',
                visita: updatedVisita
            });
        }
        
        // 7b. Lógica de Registro (Entrada/Salida)
        let mensaje = '';
        
        if (accion === 'entrada') {
            if (!visita.horaEntrada) {
                const fechaEntradaStr = formatearFecha(ahora); // Obtener la fecha formateada
                
                await visitaRef.update({
                    horaEntrada: admin.database.ServerValue.TIMESTAMP,
                    guardiaEntradaId: guardiaId,
                    estado: 'entrada', 
                    fechaEntrada: fechaEntradaStr, // ⭐️ GUARDAMOS LA FECHA DE ENTRADA ⭐️
                });
                
                // Actualizar la copia local para la respuesta JSON
                updatedVisita.horaEntrada = ahora.getTime(); 
                updatedVisita.guardiaEntradaId = guardiaId;
                updatedVisita.estado = 'activa';
                updatedVisita.fechaEntrada = fechaEntradaStr;
                
                mensaje = 'Entrada registrada con éxito.';
            } else {
                return res.status(412).json({ error: { message: 'La entrada ya ha sido registrada para esta visita.', status: 'failed-precondition' } });
            }
        } else if (accion === 'salida') {
            if (visita.horaEntrada && !visita.horaSalida) {
                
                // 🛑 AÑADIDO: Obtener y guardar la fecha de salida formateada 🛑
                const fechaSalidaStr = formatearFecha(ahora); 
                
                await visitaRef.update({
                    horaSalida: admin.database.ServerValue.TIMESTAMP,
                    guardiaSalidaId: guardiaId,
                    estado: 'finalizada',
                    fechaSalida: fechaSalidaStr, // ⭐️ GUARDAMOS LA FECHA DE SALIDA ⭐️
                });
                
                // Actualizar la copia local para la respuesta JSON
                updatedVisita.horaSalida = ahora.getTime(); 
                updatedVisita.guardiaSalidaId = guardiaId;
                updatedVisita.estado = 'finalizada';
                updatedVisita.fechaSalida = fechaSalidaStr; // Actualizar copia local
                
                mensaje = 'Salida registrada con éxito. Visita finalizada.';

                // ⭐️ Mover a histórico DESPUÉS de la actualización ⭐️
                await moverVisita(userId, longQrId); 

            } else {
                return res.status(412).json({ error: { message: 'No se puede registrar la salida sin una entrada previa o la visita ya está finalizada.', status: 'failed-precondition' } });
            }
        } 
        
        // 8. Respuesta Final (Registro Exitoso)
        updatedVisita.qrId = longQrId; 
        
        return res.status(200).json({
            success: true,
            message: mensaje,
            visita: updatedVisita
        });
        
    } catch (error) {
        console.error('[consultarRegistrarVisita] ERROR INTERNO FATAL:', error);
        // Devolver un error 500 para fallos inesperados
        return res.status(500).json({ error: { message: `Error interno del servidor: ${error.message}`, status: 'internal' } });
    }
});

async function moverVisita(userId, qrId) { 
    // Usamos admin.database() para operaciones de servidor
    const db = admin.database(); 
    
    const visitaRef = db.ref(`visitas/${userId}/${qrId}`);
    const historicoRef = db.ref(`historicoVisitas/${userId}/${qrId}`); 
    
    try {
        const snapshot = await visitaRef.once('value');
        const visitaData = snapshot.val();

        if (visitaData) {
            
            // ⭐️ PASO 1: BORRADO DE STORAGE (QR y Foto) ⭐️
            // Llama a la función auxiliar para eliminar los archivos del bucket
            await deleteVisitaFilesFromStorage(userId, qrId, bucket);
            
            // ⭐️ PASO 2: Archivar en Histórico (Los datos de la DB se quedan) ⭐️
            if (!visitaData.estado) { visitaData.estado = 'finalizada'; }
            if (!visitaData.timestampCierre) { visitaData.timestampCierre = admin.database.ServerValue.TIMESTAMP; }

            await historicoRef.set(visitaData); // Archiva el registro (incluyendo photoURL)
            
            // ⭐️ PASO 3: Eliminar el registro de la DB activa ⭐️
            await visitaRef.remove(); 
            
            console.log(`[moverVisita] Visita ${qrId}: Archivos de Storage eliminados, registro archivado y borrado de la ruta activa.`);
            return true;
        }
        return false;
    } catch (error) {
        console.error(`[moverVisita] Error fatal en la operación ${qrId}:`, error);
        throw new Error('Fallo en la operación de mover visita.');
    }
}

exports.moverAHistorico = onCall(async (data) => {
    const { qrId, userId } = data;

    if (!qrId || !userId) {
        throw new HttpsError('invalid-argument', 'Faltan los parámetros qrId y userId.');
    }
    
    // Llama a la función de servidor (moverVisita)
    await moverVisita(userId, qrId);
    
    return { 
        success: true, 
        message: `Visita ${qrId} archivada en histórico. Registro activo y archivos de Storage eliminados.` 
    };
});

/**
 * Genera y escribe los reportes diarios agregados para un rango de fechas.
 * * NOTA: Esta función DEBE ser llamada con 'db' (la referencia a Firebase Database) 
 * ya inicializada en el ámbito global (típico en un archivo 'index.js' de Cloud Functions).
 * * @param {string} startDateString - La fecha de inicio del rango (ej: '2025-10-25').
 * @param {string} endDateString - La fecha de fin del rango (ej: '2025-10-31').
 * @param {boolean} filterByPagado - Si se debe filtrar solo a los residentes al corriente.
 * @param {string} estatusPagadoId - El ID del estatus "Al Corriente" (ej: '-OOxl60XYa4nKsaRftAr').
 */
async function generarAgregadosReporteRTDB(startDateString, endDateString, filterByPagado, estatusPagadoId) {
    // Asegúrate de que las dependencias de Firebase Admin SDK (admin) y Realtime Database (db) estén inicializadas.

    console.log(`[generarAgregadosReporteRANGO] Iniciando agregación para el rango: ${startDateString} a ${endDateString}`);

    // =========================================================
    // 1. OBTENER METADATOS (Residentes y Fraccionamientos)
    // =========================================================
    const [residentesSnapshot, zonasHabitacionalesSnapshot] = await Promise.all([
        db.ref('sgss/residentes').once('value'),
        db.ref('sgss/catalogos/zonas_habitacionales').once('value')
    ]);

    const fraccionamientoNameMap = {};
    if (zonasHabitacionalesSnapshot.exists()) {
        zonasHabitacionalesSnapshot.forEach(snap => {
            fraccionamientoNameMap[snap.key] = snap.val().nombre || snap.key;
        });
    }

    const residenteMap = {};
    if (residentesSnapshot.exists()) {
        residentesSnapshot.forEach(snap => {
            const data = snap.val();
            
            // 🛑 LÓGICA DE FILTRADO DE PAGO
            if (filterByPagado && data.id_estatus !== estatusPagadoId) {
                return;
            }
            
            residenteMap[snap.key] = {
                nombre: data.nombre || snap.key,
                fraccionamientoId: data.zona_habitacional_id || 'N/A'
            };
        });
    }

    // =========================================================
    // 2. OBTENER TODAS LAS VISITAS (Activas e Histórico)
    // =========================================================
    const visitsRef = db.ref('visitas');
    const historicoRef = db.ref('historicoVisitas');
    
    const [allVisitsSnapshot, allHistoricoSnapshot] = await Promise.all([
        visitsRef.once('value'),
        historicoRef.once('value')
    ]);

    // =========================================================
    // 3. GENERAR EL RANGO DE FECHAS A PROCESAR
    // =========================================================
    const dateRange = [];
    let currentDate = new Date(startDateString + 'T00:00:00'); 
    const endDate = new Date(endDateString + 'T00:00:00'); 

    while (currentDate.getTime() <= endDate.getTime()) {
        dateRange.push(currentDate.toISOString().split('T')[0]);
        currentDate.setDate(currentDate.getDate() + 1);
    }
    
    console.log(`[generarAgregadosReporteRANGO] Procesando ${dateRange.length} días.`);
    
    // =========================================================
    // 4. FUNCIÓN INTERNA PARA PROCESAR UN DÍA ESPECÍFICO
    // =========================================================
    const processSingleDay = async (dateStringForProcessing) => {
        console.log(`[Diario] Procesando datos para la fecha: ${dateStringForProcessing}`);
        
        const dailyAggregates = {};
        
        const processSnapshot = (snapshot) => {
            if (!snapshot.exists()) return;

            snapshot.forEach(userVisitsSnap => {
                const userId = userVisitsSnap.key;
                const residenteInfo = residenteMap[userId];
                if (!residenteInfo) return;
                
                const fraccionamientoId = residenteInfo.fraccionamientoId;

                userVisitsSnap.forEach(visitSnap => {
                    const visit = visitSnap.val();

                    // CRITERIO DE FILTRO: Solo incluimos visitas del día de reporte O futuras
                    if (visit.diaVisita < dateStringForProcessing) return; 

                    const key = `${fraccionamientoId}_${userId}`;
                    
                    if (!dailyAggregates[key]) {
                        dailyAggregates[key] = {
                            fecha: dateStringForProcessing,
                            fraccionamientoId: fraccionamientoId,
                            fraccionamiento: fraccionamientoNameMap[fraccionamientoId] || fraccionamientoId,
                            residenteId: userId,
                            residente: residenteInfo.nombre || 'Desconocido',
                            qrsGenerados: 0, 
                            qrsUsados: 0,
                            qrsNoUsados: 0,
                            qrsEnProceso: 0,
                            qrsProgramadosFuturos: 0, 
                        };
                    }
                    
                    const currentGroup = dailyAggregates[key];
                    const estadoBruto = visit.estado || ''; 
                    const estadoNormalizado = estadoBruto.toLowerCase();

                    // 🛑 CONTADOR GLOBAL: Se incrementa para CUALQUIER QR que se está procesando (HOY o FUTURO)
                    currentGroup.qrsGenerados += 1; 

                    // LÓGICA CLASIFICADORA
                    if (visit.diaVisita === dateStringForProcessing) {
                        // Caso A: La visita es para HOY (día del reporte)

                        // Clasificación de estados para HOY usando SWITCH/CASE
                        switch (estadoNormalizado) {
                            case 'finalizada':
                                // 1. USADOS
                                currentGroup.qrsUsados += 1;
                                break;
                            case 'entrada':
                                // 2. EN PROCESO
                                currentGroup.qrsEnProceso += 1;
                                break;
                            case 'activa':
                                // 3. NO USADOS (Estado activo el día de la visita)
                                currentGroup.qrsNoUsados += 1;
                                break;
                            default:
                                // Otros estados (como 'cancelada') se ignoran en el conteo de estas métricas.
                                break;
                        }
                        
                    } else if (visit.diaVisita > dateStringForProcessing) {
                        // Caso B: La visita es para un DÍA FUTURO

                        // REGLA: Solo contamos QR futuros que estén en estado 'activa'.
                        if (estadoNormalizado === 'activa') {
                            currentGroup.qrsProgramadosFuturos += 1; 
                        }
                    }
                });
            });
        };

        // Procesar ambas fuentes de visitas
        processSnapshot(allVisitsSnapshot);
        processSnapshot(allHistoricoSnapshot);

        // 5. ESCRIBIR AGREGADOS EN RTDB
        if (Object.keys(dailyAggregates).length > 0) {
            const updates = {};
            updates[`sgss/reportes_agregados_diarios/${dateStringForProcessing}`] = dailyAggregates; 
            await db.ref().update(updates);
            console.log(`[Diario] Éxito. ${Object.keys(dailyAggregates).length} registros consolidados para ${dateStringForProcessing}.`);
        } else {
            console.log(`[Diario] No se encontraron datos para ${dateStringForProcessing}. No se generó el nodo.`);
        }
    };

    // =========================================================
    // 5. EJECUTAR EL PROCESAMIENTO PARA CADA DÍA
    // =========================================================
    for (const date of dateRange) {
        await processSingleDay(date);
    }
    
    console.log(`[generarAgregadosReporteRANGO] Proceso de rango finalizado.`);
}
//exports.generarAgregadosReporteRTDB = generarAgregadosReporteRTDB;

// -------------------------------------------------------------------------
// PARTE 2: FUNCIÓN DE EXPORTACIÓN COMPLETA (Se ejecuta en Background)
// -------------------------------------------------------------------------

/**
 * Genera el reporte consolidado en segundo plano, lo sube a Storage y envía el link por correo.
 * Sigue el patrón de inicialización de transporte de tu función request2FACode.
 */
async function generarReporteCompletoBackground(fechaInicio, fechaFin, filtros, userId) {
    console.log(`[generarReporteCompletoBackground] GENERANDO EXCEL: ${fechaInicio} a ${fechaFin}`);
    
    try {
        // --- 1. PROCESAMIENTO DE DATOS (Igual al anterior) ---
        const startDate = new Date(fechaInicio);
        const endDate = new Date(fechaFin);
        const dateRange = [];
        let currentDate = startDate;
        while (currentDate.getTime() <= endDate.getTime()) {
            dateRange.push(currentDate.toISOString().split('T')[0]);
            currentDate.setDate(currentDate.getDate() + 1);
        }

        const promises = dateRange.map(date => db.ref(`sgss/reportes_agregados_diarios/${date}`).once('value'));
        const snapshots = await Promise.all(promises);
        let allAggregatesForExport = [];

        snapshots.forEach(daySnapshot => {
            if (daySnapshot.exists()) {
                Object.values(daySnapshot.val()).forEach(item => {
                    if (filtros.fraccionamiento && item.fraccionamientoId !== filtros.fraccionamiento) return;
                    if (filtros.residente && item.residenteId !== filtros.residente) return;
                    allAggregatesForExport.push(item);
                });
            }
        });

        // --- 2. GENERAR CONTENIDO FORMATO EXCEL (.xls) ---
        let htmlExcel = `
            <meta charset="utf-8">
            <table border="1">
                <thead>
                    <tr style="background-color: #007bff; color: white;">
                        <th>Fraccionamiento</th>
                        <th>Residente</th>
                        <th>Periodo</th>
                        <th>Usados</th>
                        <th>Sin Uso</th>
                        <th>En Proceso</th>
                        <th>Programados</th>
                        <th>Total General</th>
                    </tr>
                </thead>
                <tbody>
        `;

        allAggregatesForExport.forEach(item => {
            const usados = item.qrsUsados || 0;
            const noUsados = item.qrsNoUsados || 0;
            const enProceso = item.qrsEnProceso || 0;
            const futuros = item.qrsProgramadosFuturos || 0;
            const total = usados + noUsados + enProceso + futuros;

            htmlExcel += `
                <tr>
                    <td>${item.fraccionamiento || ''}</td>
                    <td>${item.residente || ''}</td>
                    <td>${item.fecha || ''}</td>
                    <td>${usados}</td>
                    <td>${noUsados}</td>
                    <td>${enProceso}</td>
                    <td>${futuros}</td>
                    <td><b>${total}</b></td>
                </tr>
            `;
        });

        htmlExcel += `</tbody></table>`;

        // --- 3. SUBIR A STORAGE COMO .XLS ---
        const fileName = `reporte_${userId}_${Date.now()}.xls`; // Cambio de extensión
        const file = bucket.file(`exportaciones/${fileName}`);
        
        await file.save(htmlExcel, {
            metadata: { 
                contentType: 'application/vnd.ms-excel', // Tipo MIME de Excel
                contentEncoding: 'utf-8'
            }
        });
        
        const [url] = await file.getSignedUrl({
            action: 'read',
            expires: Date.now() + 7 * 24 * 60 * 60 * 1000 
        });

        // --- 4. ENVIAR CORREO (Siguiendo tu patrón de 2FA) ---
        const emailUser = process.env.GMAIL_USER_EMAIL;
        const emailPass = process.env.GMAIL_USER_PASSWORD;

        const transporter = nodemailer.createTransport({
            service: 'gmail',
            auth: { user: emailUser, pass: emailPass }
        });

        const userSnapshot = await db.ref(`sgss/catalogos/usuarios/${userId}`).once('value');
        const userData = userSnapshot.val();

        if (userData && userData.correo) {
            const mailOptions = {
                from: `"Reportes SGSS" <${emailUser}>`,
                to: userData.correo,
                subject: `📊 Tu Reporte Excel está listo (${fechaInicio})`,
                html: `
                    <div style="font-family: Arial; padding: 20px; border: 1px solid #ddd;">
                        <h2 style="color: #28a745;">Reporte Generado Exitosamente</h2>
                        <p>Hola <b>${userData.nombre || ''}</b>,</p>
                        <p>Adjuntamos el link de descarga para tu reporte en formato <b>Excel</b> del periodo solicitado.</p>
                        <br>
                        <a href="${url}" style="background-color: #28a745; color: white; padding: 12px 20px; text-decoration: none; border-radius: 5px;">
                            🟢 Descargar Reporte Excel
                        </a>
                        <p style="margin-top: 25px; font-size: 11px; color: #666;">
                            Nota: Al abrir el archivo, Excel podría mostrar un aviso sobre el formato; haz clic en "Sí" o "Aceptar" para visualizarlo.
                        </p>
                    </div>`
            };

            await transporter.sendMail(mailOptions);
            console.log(`[Background] Excel enviado a: ${userData.correo}`);
        }
        
    } catch (error) {
        console.error('[Background] Error:', error);
    }
}

// -------------------------------------------------------------------------
// PARTE 3: FUNCIÓN PRINCIPAL HTTP (Paginación RÁPIDA / Exportación BACKGROUND)
// -------------------------------------------------------------------------

/**
 * Función HTTP para el reporte de visitas: Paginación RÁPIDA o Exportación BACKGROUND.
 * Máximo de 7 días.
 */

exports.generarReporteVisitas = onRequest({ 
    cors: true, 
    secrets: ["GMAIL_USER_EMAIL", "GMAIL_USER_PASSWORD"], // 👈 OBLIGATORIO para que el correo funcione
    region: 'us-central1' 
}, async (req, res) => {
    console.log('[generarReporteVisitas] INICIO DE FUNCIÓN HTTP');

    // Manejo de CORS y Método (Se asume correcto)
    if (req.method === 'OPTIONS') {
        res.set('Access-Control-Allow-Methods', 'POST');
        res.set('Access-Control-Allow-Headers', 'Authorization, Content-Type');
        res.set('Access-Control-Max-Age', '3600');
        return res.status(204).send('');
    }
    if (req.method !== 'POST') {
        return res.status(405).json({ success: false, message: 'Solo se acepta el método POST' });
    }

    const {
        fraccionamiento,
        residente, 
        fechaInicio,
        fechaFin,
        page = 1,
        pageSize = 10,
        exportFull = false 
    } = req.body;
    
    // Validaciones de fecha y rango (máximo 7 días)
    if (!fechaInicio || !fechaFin) {
        return res.status(400).json({ success: false, message: 'Se requieren ambas fechas.' });
    }

    const startDate = new Date(fechaInicio);
    const endDate = new Date(fechaFin); 
    
    // Calcular rango de días (se añade +1 para incluir el día final)
    const diffTime = Math.abs(endDate.getTime() - startDate.getTime());
    const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24)) + 1;
    
    if (diffDays > 7) { 
        return res.status(400).json({ success: false, message: `El rango de fechas no puede exceder los 7 días. Su rango es de ${diffDays} días.` });
    }

    // Determinar los nodos de fecha a leer (máximo 7)
    const dateRange = [];
    let currentDate = startDate;
    while (currentDate.getTime() <= endDate.getTime()) {
        dateRange.push(currentDate.toISOString().split('T')[0]);
        currentDate.setDate(currentDate.getDate() + 1);
    }

    // =======================================================
    // 1. LECTURA Y CONSOLIDACIÓN DE DATOS DIARIOS
    // =======================================================
    const promises = dateRange.map(date => 
        db.ref(`sgss/reportes_agregados_diarios/${date}`).once('value') 
    );
    const snapshots = await Promise.all(promises);

    let allAggregates = [];
    // 🛠️ CORRECCIÓN 1A: Incluir 'qrsProgramadosFuturos' en los totales globales
    let totalCounts = { 
        qrsGenerados: 0, 
        qrsUsados: 0, 
        qrsNoUsados: 0, 
        qrsEnProceso: 0,
        qrsProgramadosFuturos: 0 
    };
    
    // Consolidación de datos filtrados y cálculo de totales globales
    snapshots.forEach(daySnapshot => {
        if (daySnapshot.exists()) {
            Object.values(daySnapshot.val()).forEach(item => {
                // Aplicar filtros de residente y fraccionamiento
                if (fraccionamiento && item.fraccionamientoId !== fraccionamiento) return;
                if (residente && item.residenteId !== residente) return;
                
                allAggregates.push(item);
                
                // Acumular los totales globales. Usamos || 0 para robustez.
                totalCounts.qrsGenerados += item.qrsGenerados || 0;
                totalCounts.qrsUsados += item.qrsUsados || 0;
                totalCounts.qrsNoUsados += item.qrsNoUsados || 0;
                totalCounts.qrsEnProceso += item.qrsEnProceso || 0;
                // 🛠️ CORRECCIÓN 1B: Acumular el total global de QR Futuros
                totalCounts.qrsProgramadosFuturos += item.qrsProgramadosFuturos || 0; 
            });
        }
    });

    // =======================================================
    // 2. 🛑 AGRUPACIÓN FINAL POR RESIDENTE Y PERIODO 🛑
    // =======================================================
    
    const groupedAggregatesMap = allAggregates.reduce((acc, currentItem) => {
        // Clave única: FraccionamientoId + ResidenteId
        const key = `${currentItem.fraccionamientoId}_${currentItem.residenteId}`;

        if (!acc[key]) {
            // Inicializa la agrupación
            acc[key] = {
                fraccionamiento: currentItem.fraccionamiento,
                residente: currentItem.residente,
                qrsGenerados: 0,
                qrsUsados: 0,
                qrsNoUsados: 0,
                qrsEnProceso: 0,
                // 🛠️ CORRECCIÓN 2A: Inicializar el contador para QR Futuros en la agrupación
                qrsProgramadosFuturos: 0 
            };
        }

        // Acumular los contadores (usamos || 0 para robustez)
        acc[key].qrsGenerados += currentItem.qrsGenerados || 0;
        acc[key].qrsUsados += currentItem.qrsUsados || 0;
        acc[key].qrsNoUsados += currentItem.qrsNoUsados || 0;
        acc[key].qrsEnProceso += currentItem.qrsEnProceso || 0;
        // 🛠️ CORRECCIÓN 2B: Acumular QR Futuros en la agrupación
        acc[key].qrsProgramadosFuturos += currentItem.qrsProgramadosFuturos || 0; 

        return acc;
    }, {});

    let finalReportData = Object.values(groupedAggregatesMap);

    // ... (Asignación de periodoDisplay) ...
    const periodoDisplay = `${fechaInicio} al ${fechaFin}`;
    finalReportData = finalReportData.map(item => ({
        ...item,
        periodoVisita: periodoDisplay 
    }));

    // =======================================================
    // 3. MODO: EXPORTACIÓN COMPLETA (BACKGROUND) (Sin cambios)
    // =======================================================
    if (exportFull) {
        try {
            // ⭐️ ASEGÚRATE DE EXTRAER EL USERID DEL BODY
            const { userId } = req.body; 

            // ⭐️ MODIFICA ESTA LLAMADA PARA INCLUIR userId AL FINAL
            generarReporteCompletoBackground(
                fechaInicio, 
                fechaFin, 
                { fraccionamiento, residente }, 
                userId // <--- ESTE ES EL NUEVO PARÁMETRO
            ).catch(err => console.error("Error al iniciar tarea de fondo:", err));
            
            return res.status(202).json({
                success: true,
                message: 'La exportación ha sido iniciada en segundo plano. Recibirá un correo al finalizar.'
            });
        } catch (error) {
            return res.status(500).json({ success: false, message: 'Fallo al iniciar la exportación.' });
        }
    }

    // =======================================================
    // 4. MODO: VISTA PAGINADA (RÁPIDA) (Sin cambios)
    // =======================================================
    
    // Paginación en memoria sobre los datos agrupados
    const totalItems = finalReportData.length;
    const totalPages = Math.ceil(totalItems / pageSize);
    const actualPage = Math.max(1, Math.min(page, totalPages || 1));
    
    const startIndex = (actualPage - 1) * pageSize;
    const endIndex = startIndex + pageSize;
    const pageData = finalReportData.slice(startIndex, endIndex);

    return res.status(200).json({
        success: true,
        message: 'Reporte paginado y agrupado generado.',
        data: pageData, 
        currentPage: actualPage,
        totalPages: totalPages,
        totalCounts: totalCounts // Incluye el total de QR Futuros
    });
});

// =========================================================================
// ✉️ LÓGICA DE ENVÍO DE EMAIL PARA SCHEDULERS
// =========================================================================

/**
 * Envía un correo electrónico con el resumen del estatus de las tareas recurrentes.
 * Usa la misma dirección de GMAIL_USER_EMAIL como remitente y destinatario.
 * @param {string} subject - Asunto del correo.
 * @param {string} htmlBody - Cuerpo del correo en HTML con el informe.
 */
async function sendSchedulerStatusEmail(subject, htmlBody) {
    const emailUser = process.env.GMAIL_USER_EMAIL;
    const emailPass = process.env.GMAIL_USER_PASSWORD;
    
    // ⭐️ Destinatario es igual al remitente (la cuenta que ya está en Secrets) ⭐️
    const adminEmail = emailUser; 

    if (!emailUser || !emailPass) {
        console.error("Error: Las credenciales de correo (Secrets) no se cargaron. No se puede enviar la notificación de estatus.");
        return;
    }

    try {
        // 1. Inicializar Nodemailer DENTRO DE LA FUNCIÓN (Patrón consistente)
        const transporter = nodemailer.createTransport({
            service: 'gmail',
            auth: { user: emailUser, pass: emailPass }
        });

        // 2. Definir y Enviar Correo
        const mailOptions = {
            from: emailUser,
            to: adminEmail, // El correo de estatus se envía a sí mismo
            subject: subject,
            html: htmlBody
        };
        
        await transporter.sendMail(mailOptions);
        console.log(`[sendSchedulerStatusEmail] Notificación de estatus enviada al remitente: ${adminEmail}.`);
    } catch (error) {
        console.error("[sendSchedulerStatusEmail] Error FATAL al intentar enviar el correo de estatus:", error);
    }
}

// =========================================================================
// ORQUESTADOR PROGRAMADO (ÚNICO onSchedule) - MODIFICADO ⭐️
// =========================================================================
const ESTATUS_PAGADO_ID = '-OOxl60XYa4nKsaRftAr';
exports.cronJobTrigger = onSchedule({
    schedule: '50 23 * * *', // Ejecutar DIARIAMENTE a las 23:00 hrs (11:50 PM)
    timeoutSeconds: 540, // ⭐️ Aumentar a 9 minutos para procesar el volumen alto
    memory: "512MiB",    // Un poco más de memoria para manejar el snapshot grande
    timeZone: 'America/Mexico_City', // Zona horaria configurada
    secrets: ["GMAIL_USER_EMAIL", "GMAIL_USER_PASSWORD"]
}, async (event) => {

    // const FORCE_RANGE_START_DATE = '2025-10-31'; 
    // const FORCE_RANGE_END_DATE = '2025-11-03';
    // Bandera para activar/desactivar el modo de forzar rango
    const FORCE_RANGE_MODE = false;

    // ⭐️ 1. BANDERAS DE CONTROL PRINCIPALES ⭐️
    const GLOBAL_FLAGS = {
        MASTER_ENABLE: true, // Bandera maestra de encendido/apagado
        
        // Control de ejecución de tareas
        ENABLE_DAILY_DEPURATOR: true,
        ENABLE_WEEKLY_DEPURATOR: true, // Debe estar en true para que se intente la validación de domingo
        ENABLE_SESSIONS_CLEANUP: true, // ⭐️ NUEVA BANDERA para la limpieza de sesiones
        ENABLE_2FA_CODES_CLEANUP: true, // ⭐️ NUEVA BANDERA para la limpieza de códigos 2FA
        ENABLE_REPORTS_GENERATOR: true,
        ENABLE_STORAGE_CLEANUP: true,
        // 🚩 BANDERA DE FILTRO: Si es TRUE, las tareas solo procesan QRs/datos de residentes PAGADOS
        FILTER_BY_PAGADO: true, 
    };

    // ----------------------------------------------------------------
    // 1.1. Verificación de Bandera Maestra
    // ----------------------------------------------------------------
    if (!GLOBAL_FLAGS.MASTER_ENABLE) {
        console.log("----------------------------------------------------------------");
        console.log("[cronJobTrigger] Estado: Apagado. Terminando ejecución por configuración local.");
        console.log("----------------------------------------------------------------");
        return null;
    }

    console.log("[cronJobTrigger] Estado: Encendido. Iniciando ORQUESTACIÓN.");

    // ----------------------------------------------------------------
    // 1.2. Cálculo de Fecha (Procesa la fecha de AYER)
    // ----------------------------------------------------------------
    const today = new Date();
    
    // ⭐️ Determinar si la ejecución actual es en Domingo (0) ⭐️
    // Usamos la fecha en México para asegurar que el domingo sea domingo localmente
    const mexicoDate = new Date(today.toLocaleString("en-US", { timeZone: "America/Mexico_City" }));
    const currentDayOfWeek = mexicoDate.getDay(); 
    //const currentDayOfWeek = 0;
    const isSundayExecution = currentDayOfWeek === 0;
    
    //const currentDayOfWeek = 0; // <--- Forzamos que el sistema crea que es DOMINGO
    //const isSundayExecution = currentDayOfWeek === 0; // Esto ahora será TRUE siempre
    // Retrocede un día para procesar el cierre del día anterior
    //const yesterday = new Date(today);
    //yesterday.setDate(today.getDate() - 1);
    //const dateToProcess = yesterday.toISOString().split('T')[0]; // Formato AAAA-MM-DD
    
    const dateToProcess = today.toLocaleDateString('sv-SE', { timeZone: 'America/Mexico_City' });
    console.log(`[cronJobTrigger] Fecha detectada para procesar HOY: ${dateToProcess}`);

    //const dateToProcess = '2025-11-03'; // 💡 LÍNEA DE PRUEBA: Descomentar para hardcodear la fecha.
    
    const report = [];
    let hasError = false;

    // --- SECCIÓN DE TAREAS ---

    // 2. Tarea A: Depuración Diaria
    if (GLOBAL_FLAGS.ENABLE_DAILY_DEPURATOR) {
        try {
            // ✅ PASANDO BANDERA DE PAGO
            await depuradorDiarioQRs(dateToProcess, GLOBAL_FLAGS.FILTER_BY_PAGADO, ESTATUS_PAGADO_ID); 
            report.push({ name: 'Depurador Diario (QRs)', status: '✅ Éxito', details: `QRs de ${dateToProcess} movidos a histórico.` });
        } catch (error) {
            hasError = true;
            report.push({ name: 'Depurador Diario (QRs)', status: '❌ FALLO', details: error.message || 'Error desconocido.' });
            console.error("ERROR TAREA A (Depurador Diario):", error);
        }
    } else {
        report.push({ name: 'Depurador Diario (QRs)', status: '💤 Skip', details: 'Desactivado por bandera local.' });
    }

    // 3. Tarea B: Agregación de Reportes
    if (GLOBAL_FLAGS.ENABLE_REPORTS_GENERATOR) {
        let processDetails = '';
        let startDate, endDate;

        try {
            if (FORCE_RANGE_MODE) {
                // 🎯 MODO RANGO FORZADO 🎯
                startDate = FORCE_RANGE_START_DATE;
                endDate = FORCE_RANGE_END_DATE;
                processDetails = `Rango Forzado: ${startDate} a ${endDate}`;

            } else {
                // 🗓️ MODO DIARIO NORMAL 🗓️
                startDate = dateToProcess; 
                endDate = dateToProcess;
                processDetails = `Día Único: ${dateToProcess}`;
            }
            
            // ✅ PASANDO BANDERA DE PAGO
            await generarAgregadosReporteRTDB(
                startDate, 
                endDate, 
                GLOBAL_FLAGS.FILTER_BY_PAGADO, 
                ESTATUS_PAGADO_ID
            );

            report.push({ 
                name: 'Agregador de Reportes', 
                status: '✅ Éxito', 
                details: `Datos consolidados. ${processDetails}.` 
            });

        } catch (error) {
            hasError = true;
            report.push({ 
                name: 'Agregador de Reportes', 
                status: '❌ FALLO', 
                details: `(${processDetails}) Error: ${error.message || 'Error desconocido.'}` 
            });
            console.error("ERROR TAREA B (Agregador de Reportes):", error);
        }
    } else {
        report.push({ name: 'Agregador de Reportes', status: '💤 Skip', details: 'Desactivado por bandera local.' });
    }

    if (GLOBAL_FLAGS.ENABLE_WEEKLY_DEPURATOR) {
        if (isSundayExecution) {
            try {
                // ⭐️ Llamamos a la función y guardamos el resultado
                const res = await depuradorSemanalHistoricos(dateToProcess);
                
                report.push({ 
                    name: 'Depurador Semanal (Históricos)', 
                    status: '✅ Éxito', 
                    details: `Limpieza profunda: ${res.qrsBorrados} QRs y ${res.reportesBorrados} días de reportes eliminados.` 
                });
            } catch (error) {
                hasError = true;
                report.push({ name: 'Depurador Semanal (Históricos)', status: '❌ FALLO', details: error.message });
            }
        } else {
             report.push({ name: 'Depurador Semanal (Históricos)', status: '💤 Skip', details: 'Solo domingos.' });
        }
    }
    
    // 5. Tarea D: Limpieza Completa de Sesiones (NUEVA)
    if (GLOBAL_FLAGS.ENABLE_SESSIONS_CLEANUP) { // Tarea D
        try {
            // Borra el nodo 'sesiones' completo. Es una operación atómica y segura.
            await db.ref('sesiones').remove();
            report.push({ name: 'Limpiador de Sesiones', status: '✅ Éxito', details: 'El nodo /sesiones ha sido eliminado por completo.' });
        } catch (error) {
            hasError = true;
            report.push({ name: 'Limpiador de Sesiones', status: '❌ FALLO', details: `Error: ${error.message || 'Error desconocido.'}` });
            console.error("ERROR TAREA D (Limpiador de Sesiones):", error);
        }
    } else {
        report.push({ name: 'Limpiador de Sesiones', status: '💤 Skip', details: 'Desactivado por bandera.' });
    }

    // 6. Tarea E: Limpieza de Códigos 2FA Expirados (NUEVA)
    // Esta bandera no existe aún en GLOBAL_FLAGS, la añadimos por consistencia.
    if (GLOBAL_FLAGS.ENABLE_2FA_CODES_CLEANUP) {
        try {
            const result = await depuradorCodigos2FA();
            report.push({ name: 'Limpiador de Códigos 2FA', status: '✅ Éxito', details: `Se eliminaron ${result.codesDeleted} códigos expirados.` });
        } catch (error) {
            hasError = true;
            report.push({ name: 'Limpiador de Códigos 2FA', status: '❌ FALLO', details: `Error: ${error.message || 'Error desconocido.'}` });
            console.error("ERROR TAREA E (Limpiador de Códigos 2FA):", error);
        }
    } else {
        report.push({ name: 'Limpiador de Códigos 2FA', status: '💤 Skip', details: 'Desactivado por bandera.' });
    }

    // =======================================================
    // 7. Tarea F: Limpieza de Storage (Uploads y Exportaciones)
    // =======================================================
    if (GLOBAL_FLAGS.ENABLE_STORAGE_CLEANUP) {
        try {
            console.log("[cronJobTrigger] Iniciando limpieza de Storage...");
            let filesDeletedCount = 0;
            
            // Definimos qué carpetas limpiar según el día
            // 'uploads' se limpia DIARIO.
            // 'exportaciones' solo se limpia los DOMINGOS para dar margen de descarga.
            const carpetasALimpiar = ['uploads'];
            if (isSundayExecution) {
                carpetasALimpiar.push('exportaciones');
            }

            for (const carpeta of carpetasALimpiar) {
                const [files] = await bucket.getFiles({ prefix: `${carpeta}/` });
                
                if (files.length > 0) {
                    // El primer elemento suele ser la carpeta en sí, lo filtramos para no borrar la ruta raíz
                    const deletePromises = files.map(file => file.delete());
                    await Promise.all(deletePromises);
                    filesDeletedCount += files.length;
                    console.log(`[Storage] Carpeta '${carpeta}' vaciada. Archivos: ${files.length}`);
                }
            }

            report.push({ 
                name: 'Limpiador de Storage', 
                status: '✅ Éxito', 
                details: `Se eliminaron ${filesDeletedCount} archivos temporales. ${isSundayExecution ? '(Incluyó exportaciones)' : '(Solo uploads)'}` 
            });

        } catch (error) {
            hasError = true;
            report.push({ 
                name: 'Limpiador de Storage', 
                status: '❌ FALLO', 
                details: `Error: ${error.message}` 
            });
            console.error("ERROR TAREA F (Limpiador Storage):", error);
        }
    }    
    // --- SECCIÓN DE REPORTE POR EMAIL ---
    const subject = hasError ? `⚠️ FALLO CRÍTICO en Tareas Diarias ${dateToProcess}` : `✅ Estatus Diario Completo ${dateToProcess}`;
    const statusColor = hasError ? "red" : "green";

    let htmlBody = `
        <h2>Informe de Ejecución de Tareas Programadas</h2>
        <p><strong>Fecha de Procesamiento:</strong> ${dateToProcess} (Cierre del día)</p>
        <p><strong>Tipo de Ejecución:</strong> <span style="color: ${isSundayExecution ? '#28a745' : '#007bff'}; font-weight: bold;">${isSundayExecution ? "DOMINGO (Limpieza Semanal Profunda)" : "DIARIA (Mantenimiento Estándar)"}</span></p>
        <p><strong>Filtro por Pago:</strong> <span style="font-weight: bold; color: ${GLOBAL_FLAGS.FILTER_BY_PAGADO ? 'blue' : 'gray'};">${GLOBAL_FLAGS.FILTER_BY_PAGADO ? 'ACTIVO (Solo Residentes al Corriente)' : 'INACTIVO (Todos los Residentes)'}</span></p>
        <p><strong>Estatus General:</strong> <span style="color: ${statusColor}; font-weight: bold;">${hasError ? "FALLO DETECTADO" : "COMPLETADO SIN ERRORES"}</span></p>
        <hr>

        <table style="width: 100%; border-collapse: collapse;">
            <thead>
                <tr style="background-color: #f2f2f2;">
                    <th style="border: 1px solid #ddd; padding: 8px; text-align: left;">Tarea</th>
                    <th style="border: 1px solid #ddd; padding: 8px; text-align: left;">Resultado</th>
                    <th style="border: 1px solid #ddd; padding: 8px; text-align: left;">Detalles</th>
                </tr>
            </thead>
            <tbody>
                ${report.map(item => `
                    <tr>
                        <td style="border: 1px solid #ddd; padding: 8px;">${item.name}</td>
                        <td style="border: 1px solid #ddd; padding: 8px; color: ${item.status.includes('Éxito') ? 'green' : (item.status.includes('FALLO') ? 'red' : 'orange')}; font-weight: bold;">${item.status}</td>
                        <td style="border: 1px solid #ddd; padding: 8px;">${item.details}</td>
                    </tr>
                `).join('')}
            </tbody>
        </table>
        <hr>
    `;

    // Asumo que esta función existe
    await sendSchedulerStatusEmail(subject, htmlBody); 
    console.log(`[cronJobTrigger] ORQUESTACIÓN Y NOTIFICACIÓN COMPLETAS para la fecha ${dateToProcess}.`);
});

/**
 * Barre el nodo `2fa_codes` y elimina todos los códigos cuya fecha de expiración
 * (expiresAt) ya haya pasado.
 */
async function depuradorCodigos2FA() {
    console.log(`[depuradorCodigos2FA] Iniciando depuración de códigos 2FA expirados.`);
    const codesRef = db.ref('2fa_codes');
    const now = Date.now();
    let codesDeleted = 0;

    const snapshot = await codesRef.once('value');

    if (!snapshot.exists()) {
        console.log(`[depuradorCodigos2FA] No se encontraron códigos 2FA para evaluar.`);
        return { codesDeleted: 0 };
    }

    const updates = {};
    snapshot.forEach(childSnapshot => {
        const codeData = childSnapshot.val();
        if (codeData && codeData.expiresAt && now > codeData.expiresAt) {
            // El código ha expirado, se marca para eliminación.
            updates[childSnapshot.key] = null;
            codesDeleted++;
        }
    });

    if (Object.keys(updates).length > 0) {
        await codesRef.update(updates);
    }
    return { codesDeleted };
}

// Asegúrate de que estas dependencias sean correctas en tu entorno:
// const admin = require('firebase-admin');
// const db = admin.database();
// const { moverVisita } = require('./moverVisita'); // Reemplaza por la ruta real si es necesario

async function depuradorDiarioQRs(dateString, filterByPagado, estatusPagadoId) {
    console.log(`[depuradorDiarioQRs] Iniciando depuración diaria para: ${dateString}`);
    
    // 1. Obtener estatus de residentes (para el filtro de pago)
    // Es crucial hacer esta lectura primero para que el proceso sea rápido.
    const residentesSnapshot = await db.ref('sgss/residentes').once('value');
    const residenteEstatusMap = {};
    
    if (residentesSnapshot.exists()) {
        residentesSnapshot.forEach(snap => {
            const data = snap.val();
            // Mapea a 'true' si el residente tiene estatus de pago al corriente
            residenteEstatusMap[snap.key] = data.id_estatus === estatusPagadoId;
        });
    }

    const visitasRef = db.ref('visitas');
    let qrsMoved = 0;
    
    // Array para guardar todas las promesas de movimiento (incluye borrado de Storage)
    const movePromises = [];

    const visitsSnapshot = await visitasRef.once('value');

    if (!visitsSnapshot.exists()) {
        console.log(`[depuradorDiarioQRs] No se encontraron visitas activas para evaluar.`);
        return;
    }

    // 2. Iterar y generar las promesas de movimiento
    visitsSnapshot.forEach(userVisitsSnap => {
        const userId = userVisitsSnap.key;
        
        // 🛑 APLICAR FILTRO DE PAGO
        if (filterByPagado) {
            const isPagado = residenteEstatusMap[userId] || false;
            if (!isPagado) {
                // Saltar residente que no ha pagado
                return;
            }
        }

        userVisitsSnap.forEach(visitSnap => {
            const visit = visitSnap.val();
            const visitId = visitSnap.key;
            const estadoNormalizado = (visit.estado || '').toLowerCase();
            
            // Criterio de depuración: 
            // 1. Coincide el día con el día de proceso (`dateString` = ayer).
            // 2. El estado NO es 'finalizada' ni 'entrada' (para evitar mover QRs que están en uso).
            if (visit.diaVisita === dateString &&
                estadoNormalizado !== 'finalizada' &&
                estadoNormalizado !== 'entrada') 
            {
                // ⭐️ Llama a moverVisita, que incluye el borrado de Storage ⭐️
                movePromises.push(
                    // Llama a la función asíncrona y maneja el conteo y los errores
                    moverVisita(userId, visitId)
                        .then(success => {
                            if (success) qrsMoved++;
                            return success;
                        })
                        // Captura el error para que Promise.all no falle si una operación lo hace
                        .catch(error => {
                            console.error(`[depuradorDiarioQRs] Fallo al mover QR ${visitId}. Continuar con el siguiente.`, error);
                            return false; 
                        })
                );
            }
        });
    });
    
    // 3. 🛑 Ejecutar TODAS las promesas de borrado/movimiento en paralelo 🛑
    console.log(`[depuradorDiarioQRs] Procesando ${movePromises.length} QRs para borrado y archivado...`);
    await Promise.all(movePromises);
    
    console.log(`[depuradorDiarioQRs] Finalizada. ${qrsMoved} QRs completamente movidos a histórico (incluyendo borrado de Storage).`);
}

// Haz que la función esté disponible para la exportación
exports.depuradorDiarioQRs = depuradorDiarioQRs;

/**
 * Elimina los nodos de visitas históricas con una antigüedad mayor a 7 días.
 * @param {string} dateString - La fecha de hoy/proceso (AAAA-MM-DD) para calcular la fecha de eliminación.

 */

async function depuradorSemanalHistoricos(dateString) {
    // 1. Calcular el límite usando la zona horaria correcta
    // Creamos la fecha base (hoy)
    const hoyEnMexico = new Date(dateString + "T00:00:00-06:00"); 
    
    // Para PRUEBA: Ponemos 0 para que borre TODO lo de hoy hacia atrás
    // Para PRODUCCIÓN: Cambiar a 7
    const diasDeRetencion = 1; 
    
    const limitDate = new Date(hoyEnMexico);
    limitDate.setDate(hoyEnMexico.getDate() - diasDeRetencion);
    
    // Formato AAAA-MM-DD garantizado en México
    const limitDateString = limitDate.toLocaleDateString('sv-SE', { timeZone: 'America/Mexico_City' });

    console.log(`[depuradorSemanalHistoricos] Límite de borrado calculado: ${limitDateString}`);

    const updates = {};
    let qrsBorrados = 0;
    let reportesBorrados = 0;

    // --- PARTE A: historicoVisitas ---
    const historicoRef = db.ref('historicoVisitas');
    const allHistoricoSnapshot = await historicoRef.once('value');

    if (allHistoricoSnapshot.exists()) {
        allHistoricoSnapshot.forEach(userVisitsSnap => {
            userVisitsSnap.forEach(visitSnap => {
                const visit = visitSnap.val();
                // Si la fecha existe y es menor o igual al límite
                if (visit.diaVisita && visit.diaVisita <= limitDateString) {
                    updates[`historicoVisitas/${userVisitsSnap.key}/${visitSnap.key}`] = null;
                    qrsBorrados++;
                }
            });
        });
    }

    // --- PARTE B: reportes_agregados_diarios ---
    // ⚠️ VERIFICA SI ESTA RUTA LLEVA 'sgss/' ADELANTE EN TU BASE DE DATOS
    const reportesRef = db.ref('sgss/reportes_agregados_diarios');
    const reportesSnapshot = await reportesRef.once('value');

    if (reportesSnapshot.exists()) {
        reportesSnapshot.forEach(dateSnap => {
            if (dateSnap.key <= limitDateString) {
                updates[`sgss/reportes_agregados_diarios/${dateSnap.key}`] = null;
                reportesBorrados++;
            }
        });
    }

    if (Object.keys(updates).length > 0) {
        await db.ref().update(updates);
        console.log(`[depuradorSemanalHistoricos] Éxito: ${qrsBorrados} QRs y ${reportesBorrados} reportes.`);
    }

    return { qrsBorrados, reportesBorrados };
}
// Haz que la función esté disponible para la exportación
exports.depuradorSemanalHistoricos = depuradorSemanalHistoricos;

exports.obtenerVisitasEnCurso = onRequest({ cors: true }, async (req, res) => {
    // Configuración CORS
    res.set('Access-Control-Allow-Origin', '*');
    if (req.method === 'OPTIONS') {
        res.set('Access-Control-Allow-Methods', 'POST');
        res.set('Access-Control-Allow-Headers', 'Content-Type, Authorization');
        res.set('Access-Control-Max-Age', '3600');
        return res.status(204).send('');
    }

    if (req.method !== 'POST') {
        return res.status(405).json({ success: false, message: 'Solo se acepta el método POST' });
    }

    try {
        const db = admin.database();
        const visitasRef = db.ref('visitas');
        const snapshot = await visitasRef.once('value');
        const visitasData = snapshot.val();
        
        const visitasEnCurso = [];

        // --- NUEVO: Cálculo de fechas para filtro ---
        const now = new Date();
        
        // 1. Hace un mes
        const oneMonthAgo = new Date();
        oneMonthAgo.setMonth(oneMonthAgo.getMonth() - 1);
        const oneMonthAgoTimestamp = oneMonthAgo.getTime();

        // 2. Inicio de la semana en curso (Lunes a las 00:00)
        const tempDate = new Date();
        const day = tempDate.getDay(); // 0 (Dom) - 6 (Sab)
        const dayAdjusted = day === 0 ? 7 : day; // Convertir Domingo 0 a 7
        tempDate.setDate(tempDate.getDate() - (dayAdjusted - 1));
        tempDate.setHours(0, 0, 0, 0);
        const startOfWeekTimestamp = tempDate.getTime();
        
        if (visitasData) {
            Object.keys(visitasData).forEach(userId => {
                const userVisits = visitasData[userId];
                if (userVisits) {
                    Object.keys(userVisits).forEach(qrId => {
                        const visita = userVisits[qrId];
                        // Filtramos por estado 'entrada' (ya entraron, no han salido)
                        if (visita.estado === 'entrada') {
                            // --- NUEVO: Filtro de fechas ---
                            // Debe ser mayor o igual a hace un mes Y menor al inicio de esta semana
                            if (visita.horaEntrada && 
                                visita.horaEntrada >= oneMonthAgoTimestamp && 
                                visita.horaEntrada < startOfWeekTimestamp) {

                                // Formatear fecha y hora de entrada
                                let fechaHora = 'N/A';
                                if (visita.horaEntrada) {
                                    const date = new Date(visita.horaEntrada);
                                    fechaHora = date.toLocaleString('es-MX', { timeZone: 'America/Mexico_City' });
                                } else if (visita.fechaEntrada) {
                                    fechaHora = visita.fechaEntrada;
                                }

                                visitasEnCurso.push({
                                    fechaHoraRegistro: fechaHora, // Hora y fecha del registro (de entrada)
                                    nombreVisitante: visita.nombreVisitante || 'Desconocido',
                                    auto: {
                                        placas: visita.placas || 'N/A',
                                        modelo: visita.modelo || 'N/A',
                                        color: visita.color || 'N/A'
                                    },
                                    autoriza: visita.nombreResidente || 'Desconocido',
                                    fraccionamiento: visita.fraccionamiento || 'N/A',
                                    casa: visita.casa || 'N/A',
                                    qrId: qrId
                                });
                            }
                        }
                    });
                }
            });
        }
        
        return res.status(200).json({
            success: true,
            message: 'Visitas en curso obtenidas correctamente.',
            data: visitasEnCurso
        });

    } catch (error) {
        console.error('[obtenerVisitasEnCurso] Error:', error);
        return res.status(500).json({ success: false, message: `Error interno: ${error.message}` });
    }
});
