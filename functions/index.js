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
const { manejarResidentes } = require('./funciones_residentes'); // Importa un módulo
const { procesarCargaMasivaLogic } = require('./funciones_masivas');

//const BUCKET_NAME = 'sgss-corporativo1616.appspot.com'; // Confirma que este sea el nombre correcto de tu bucket
//const bucket = getStorage().bucket(BUCKET_NAME);
/*
const { getStorage } = require('firebase-admin/storage');
const BUCKET_NAME = 'sgss-corporativo1616.appspot.com';
const storageInstance = getStorage(admin.app());
const bucket = storageInstance.bucket(BUCKET_NAME);

const BUCKET_NAME = 'sgss-corporativo1616.appspot.com';
const bucket = admin.storage().bucket(BUCKET_NAME);
*/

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
        } catch (error) {
             console.error("Usuario no encontrado para 2FA:", error);
             throw new HttpsError('unauthenticated', 'Credenciales no válidas.');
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

const LIMITE_QR_DIARIO = 10;
const MILISEGUNDOS_EN_UN_DIA = 24 * 60 * 60 * 1000;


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

        // 1. VALIDACIÓN DE LÍMITE DIARIO (RÁPIDO)
        const visitasRef = db.ref(`visitas/${residenteId}`);
        const visitasSnapshot = await visitasRef
            .orderByChild('timestamp') 
            .startAt(limiteTiempo)      
            .once('value');
        if (visitasSnapshot.numChildren() >= LIMITE_QR_DIARIO) {
            return res.status(429).json({ success: false, message: `Límite diario de QRs alcanzado.` });
        }
        
        // 2. OBTENER DATOS DEL RESIDENTE (RÁPIDO)
        const residenteSnapshot = await db.ref(`sgss/residentes/${residenteId}`).once('value');
        if (!residenteSnapshot.exists()) {
            return res.status(404).json({ success: false, message: "No se encontraron datos de residente." });
        }
        const residenteData = residenteSnapshot.val();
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
    // Usamos el nombre 'generarAgregadosReporteRANGO' en los logs para claridad del proceso.
    console.log(`[generarAgregadosReporteRANGO] Iniciando agregación para el rango: ${startDateString} a ${endDateString}`);

    // =========================================================
    // 1. OBTENER METADATOS (Residentes y Fraccionamientos)
    // Se lee una sola vez para optimización.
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
    // Se lee una sola vez para optimización.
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
    // Nota: Usamos 'T00:00:00' para asegurar que las fechas sean tratadas consistentemente
    let currentDate = new Date(startDateString + 'T00:00:00'); 
    const endDate = new Date(endDateString + 'T00:00:00'); 

    while (currentDate.getTime() <= endDate.getTime()) {
        // Agrega la fecha en formato 'YYYY-MM-DD'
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
        
        // Función de procesamiento que filtra por el día actual
        const processSnapshot = (snapshot) => {
            if (!snapshot.exists()) return;

            snapshot.forEach(userVisitsSnap => {
                const userId = userVisitsSnap.key;
                const residenteInfo = residenteMap[userId];
                if (!residenteInfo) return;
                
                const fraccionamientoId = residenteInfo.fraccionamientoId;

                userVisitsSnap.forEach(visitSnap => {
                    const visit = visitSnap.val();

                    // 🛑 CRITERIO DE FILTRO: SOLO INCLUYE VISITAS PARA ESTE DÍA
                    if (visit.diaVisita !== dateStringForProcessing) return; 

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
                        };
                    }
                    
                    const currentGroup = dailyAggregates[key];
                    currentGroup.qrsGenerados += 1;

                    const estadoBruto = visit.estado || ''; 
                    const estadoNormalizado = estadoBruto.toLowerCase();

                    // Lógica de estado
                    if (estadoNormalizado === 'finalizada') {
                        currentGroup.qrsUsados += 1;
                    } else if (estadoNormalizado === 'activa') {
                        currentGroup.qrsNoUsados += 1;
                    } else if (estadoNormalizado === 'entrada') {
                        currentGroup.qrsEnProceso += 1;
                    } else {
                        currentGroup.qrsEnProceso += 1; 
                    }
                });
            });
        };

        // Procesar ambas fuentes de visitas con el filtro de fecha actual
        processSnapshot(allVisitsSnapshot);
        processSnapshot(allHistoricoSnapshot);

        // 5. ESCRIBIR AGREGADOS EN RTDB
        if (Object.keys(dailyAggregates).length > 0) {
            const updates = {};
            // 🛑 Usa la fecha del día actual para escribir en el nodo correcto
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

// 🔑 Hacer que la función esté disponible para la orquestación (ej: cronJobTrigger)
exports.generarAgregadosReporteRTDB = generarAgregadosReporteRTDB;

// -------------------------------------------------------------------------
// PARTE 2: FUNCIÓN DE EXPORTACIÓN COMPLETA (Se ejecuta en Background)
// -------------------------------------------------------------------------

/**
 * Procesa el reporte de 7 días (usando los nodos agregados), genera un CSV y lo sube a Storage.
 * Esta función corre de forma ASÍNCRONA cuando el usuario solicita la exportación.
 * @param {string} fechaInicio - Fecha de inicio YYYY-MM-DD
 * @param {string} fechaFin - Fecha de fin YYYY-MM-DD
 * @param {object} filtros - Filtros de fraccionamiento/residente
 */
async function generarReporteCompletoBackground(fechaInicio, fechaFin, filtros) {
    console.log(`[generarReporteCompletoBackground] INICIO DE EXPORTACIÓN: ${fechaInicio} a ${fechaFin}`);
    
    try {
        // --- Lógica para leer los nodos agregados (máximo 7 días) ---
        const startDate = new Date(fechaInicio);
        const endDate = new Date(fechaFin);
        const dateRange = [];
        let currentDate = startDate;

        while (currentDate.getTime() <= endDate.getTime()) {
            dateRange.push(currentDate.toISOString().split('T')[0]);
            currentDate.setDate(currentDate.getDate() + 1);
        }

        const promises = dateRange.map(date => 
            db.ref(`sgss/reportes_agregados_diarios/${date}`).once('value')
        );
        
        const snapshots = await Promise.all(promises);
        let allAggregatesForExport = [];

        // --- Consolidación de datos ---
        snapshots.forEach(daySnapshot => {
            if (daySnapshot.exists()) {
                Object.values(daySnapshot.val()).forEach(item => {
                    // Aplicar filtros
                    if (filtros.fraccionamiento && item.fraccionamientoId !== filtros.fraccionamiento) return;
                    if (filtros.residente && item.residenteId !== filtros.residente) return;
                    
                    allAggregatesForExport.push(item);
                });
            }
        });

        // --- Generar CSV ---
        let csvString = 'Fraccionamiento,Residente,PeriodoVisita,Generados,Usados,NoUsados,EnProceso\n'; 
        
        allAggregatesForExport.forEach(item => {
            const csvLine = `${item.fraccionamiento || ''},${item.residente || ''},${item.fecha || ''},${item.qrsGenerados || 0},${item.qrsUsados || 0},${item.qrsNoUsados || 0},${item.qrsEnProceso || 0}\n`;
            csvString += csvLine;
        });

        // --- Subir a Storage ---
        const fileName = `reporte_completo_${uuidv4()}.csv`;
        const file = bucket.file(`exportaciones/${fileName}`);
        await file.save(csvString);
        
        const fileUrl = await file.getSignedUrl({
            action: 'read',
            expires: '03-09-2491', 
        });

        console.log(`[generarReporteCompletoBackground] Archivo CSV generado en: ${fileUrl[0]}`);
        
        // ⭐️ AQUÍ SE NOTIFICARÍA AL USUARIO SOBRE LA URL GENERADA ⭐️
        
    } catch (error) {
        console.error('[generarReporteCompletoBackground] Error al generar el reporte completo:', error);
    }
}

// -------------------------------------------------------------------------
// PARTE 3: FUNCIÓN PRINCIPAL HTTP (Paginación RÁPIDA / Exportación BACKGROUND)
// -------------------------------------------------------------------------

/**
 * Función HTTP para el reporte de visitas: Paginación RÁPIDA o Exportación BACKGROUND.
 * Máximo de 7 días.
 */
exports.generarReporteVisitas = onRequest({ cors: true }, async (req, res) => {
    console.log('[generarReporteVisitas] INICIO DE FUNCIÓN HTTP');

    // Manejo de CORS (sin cambios)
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
    
    // ... (Validaciones de fecha, sin cambios)
    if (!fechaInicio || !fechaFin) {
        return res.status(400).json({ success: false, message: 'Se requieren ambas fechas.' });
    }

    const startDate = new Date(fechaInicio);
    const endDate = new Date(fechaFin); 
    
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
        // ¡Ruta corregida con 'sgss/'!
        db.ref(`sgss/reportes_agregados_diarios/${date}`).once('value') 
    );
    const snapshots = await Promise.all(promises);

    let allAggregates = [];
    let totalCounts = { qrsGenerados: 0, qrsUsados: 0, qrsNoUsados: 0, qrsEnProceso: 0 };
    
    // Consolidación de datos filtrados y cálculo de totales globales
    snapshots.forEach(daySnapshot => {
        if (daySnapshot.exists()) {
            Object.values(daySnapshot.val()).forEach(item => {
                if (fraccionamiento && item.fraccionamientoId !== fraccionamiento) return;
                if (residente && item.residenteId !== residente) return;
                
                allAggregates.push(item);
                
                // Los totales siempre se calculan sumando todos los registros diarios
                totalCounts.qrsGenerados += item.qrsGenerados;
                totalCounts.qrsUsados += item.qrsUsados;
                totalCounts.qrsNoUsados += item.qrsNoUsados;
                totalCounts.qrsEnProceso += item.qrsEnProceso;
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
            // Inicializa la agrupación (usa el nombre del primer día encontrado)
            acc[key] = {
                fraccionamiento: currentItem.fraccionamiento,
                residente: currentItem.residente,
                qrsGenerados: 0,
                qrsUsados: 0,
                qrsNoUsados: 0,
                qrsEnProceso: 0
            };
        }

        // Acumular los contadores
        acc[key].qrsGenerados += currentItem.qrsGenerados;
        acc[key].qrsUsados += currentItem.qrsUsados;
        acc[key].qrsNoUsados += currentItem.qrsNoUsados;
        acc[key].qrsEnProceso += currentItem.qrsEnProceso;

        return acc;
    }, {});

    let finalReportData = Object.values(groupedAggregatesMap);

    // Determina el periodo de búsqueda para mostrarlo en la columna "Período de Visita"
    const periodoDisplay = `${fechaInicio} al ${fechaFin}`;

    // Asigna el periodo de búsqueda a todos los registros agrupados
    finalReportData = finalReportData.map(item => ({
        ...item,
        periodoVisita: periodoDisplay 
    }));

    // =======================================================
    // 3. MODO: EXPORTACIÓN COMPLETA (BACKGROUND)
    // =======================================================
    if (exportFull) {
        // Para la exportación completa, puedes pasar los datos finales agrupados
        // o, mejor aún, pasar los filtros y dejar que la función de fondo
        // haga su propia agregación (si es un proceso muy largo).

        // Si la función generarReporteCompletoBackground acepta los filtros:
        try {
            generarReporteCompletoBackground(fechaInicio, fechaFin, { fraccionamiento, residente })
                 .catch(err => console.error("Error al iniciar tarea de fondo:", err));
            
            return res.status(202).json({
                success: true,
                message: 'La exportación ha sido iniciada en segundo plano. Recibirá una notificación al finalizar.'
            });
        } catch (error) {
            return res.status(500).json({ success: false, message: 'Fallo al iniciar la exportación de fondo.' });
        }
    }

    // =======================================================
    // 4. MODO: VISTA PAGINADA (RÁPIDA)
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
        data: pageData, // <--- Datos AGRUPADOS por residente
        currentPage: actualPage,
        totalPages: totalPages,
        totalCounts: totalCounts 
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
    schedule: '0 23 * * *', // Ejecutar DIARIAMENTE a las 23:00 hrs (11 PM)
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
        ENABLE_REPORTS_GENERATOR: true,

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
    const currentDayOfWeek = today.getDay(); 
    const isSundayExecution = currentDayOfWeek === 0;

    // Retrocede un día para procesar el cierre del día anterior
    const yesterday = new Date(today);
    yesterday.setDate(today.getDate() - 1);
    const dateToProcess = yesterday.toISOString().split('T')[0]; // Formato AAAA-MM-DD
    
    // const dateToProcess = '2025-10-31'; // 💡 LÍNEA DE PRUEBA: Descomentar para hardcodear la fecha.
    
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

    // 4. Tarea C: Depuración Semanal (CONDICIONAL - SOLO DOMINGOS)
    if (GLOBAL_FLAGS.ENABLE_WEEKLY_DEPURATOR) {
        if (isSundayExecution) { // 🛑 CONDICIÓN CLAVE 🛑
            try {
                // ✅ Solo si es domingo, procede con la depuración semanal
                await depuradorSemanalHistoricos(dateToProcess);
                report.push({ name: 'Depurador Semanal (Históricos)', status: '✅ Éxito', details: 'Borrando históricos de la semana anterior (solo Domingos).' });
            } catch (error) {
                hasError = true;
                report.push({ name: 'Depurador Semanal (Históricos)', status: '❌ FALLO', details: error.message || 'Error desconocido.' });
                console.error("ERROR TAREA C (Depurador Semanal):", error);
            }
        } else {
             // Muestra un mensaje de que la tarea fue omitida
             report.push({ name: 'Depurador Semanal (Históricos)', status: '💤 Skip', details: `Solo se ejecuta los domingos. Hoy es día ${currentDayOfWeek}.` });
        }
    } else {
        report.push({ name: 'Depurador Semanal (Históricos)', status: '💤 Skip', details: 'Desactivado por bandera local.' });
    }
    
    // --- SECCIÓN DE REPORTE POR EMAIL ---

    // 5. ENVÍO DEL REPORTE FINAL
    const subject = hasError ? `⚠️ FALLO CRÍTICO en Tareas Diarias ${dateToProcess}` : `✅ Estatus Diario Completo ${dateToProcess}`;
    const statusColor = hasError ? "red" : "green";

    let htmlBody = `
        <h2>Informe de Ejecución de Tareas Programadas</h2>
        <p><strong>Fecha de Procesamiento:</strong> ${dateToProcess} (Cierre del día)</p>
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

    // 1. Calcular el rango de eliminación (7 días antes de la fecha de proceso)
    const today = new Date(dateString);
    // Retrocede 7 días para determinar el límite de eliminación (inclusive)
    const limitDate = new Date(today);
    limitDate.setDate(today.getDate() - 7); 
    const limitDateString = limitDate.toISOString().split('T')[0];

    console.log(`[depuradorSemanalHistoricos] Iniciando depuración semanal de históricos.`);
    console.log(`[depuradorSemanalHistoricos] Intentando eliminar QRs con diaVisita hasta: ${limitDateString}`);

    const historicoRef = db.ref('historicoVisitas'); // ✅ RUTA CORREGIDA
    const allHistoricoSnapshot = await historicoRef.once('value');

    if (!allHistoricoSnapshot.exists()) {
        console.log(`[depuradorSemanalHistoricos] No se encontraron datos en el histórico.`);
        return;
    }
    
    let nodesProcessed = 0;
    const updates = {};
    
    // 2. Barrer el histórico y marcar QRs para eliminación
    allHistoricoSnapshot.forEach(userVisitsSnap => {
        const userId = userVisitsSnap.key;
        
        userVisitsSnap.forEach(visitSnap => {
            const visit = visitSnap.val();
            const visitId = visitSnap.key;
            
            // Criterio de eliminación: diaVisita es anterior o igual al límite (hace 7 días o más).
            if (visit.diaVisita && visit.diaVisita <= limitDateString) {
                // Marcar para eliminación
                updates[`historicoVisitas/${userId}/${visitId}`] = null;
                nodesProcessed++;
            }
        });
    });

    // 3. Ejecutar las operaciones de eliminación
    if (Object.keys(updates).length > 0) {
        await db.ref().update(updates);
    }
    
    console.log(`[depuradorSemanalHistoricos] Finalizada. ${nodesProcessed} QRs históricos eliminados.`);
}
// Haz que la función esté disponible para la exportación
exports.depuradorSemanalHistoricos = depuradorSemanalHistoricos;
