// functions/funciones_masivas.js

const admin = require("firebase-admin");
const { Storage } = require('@google-cloud/storage');
// Inicializa el cliente de Storage. Asume que estás en Cloud Functions y se autentica automáticamente.
const storage = new Storage(); 
const db = admin.database();

// Define el tamaño de lote para evitar saturar las APIs
const BATCH_SIZE = 500; 

/**
 * Función disparada por Cloud Storage para procesar un archivo de carga masiva.
 * @param {object} event - El evento de Cloud Storage (Archivo subido)
 */
exports.cargarResidentesMasivo = async (event) => {
    const file = event.data;
    const bucketName = file.bucket;
    const fileName = file.name;
    const isNewFile = file.resourceState === 'exists';

    // 1. Validaciones iniciales
    if (!isNewFile || file.contentType === 'application/octet-stream' || !fileName.endsWith('.json')) {
        console.log(`Ignorando evento: no es un archivo .json válido o no es el evento final.`);
        return;
    }
    
    console.log(`[INICIO] Procesando archivo: ${fileName} con ${bucketName}`);

    try {
        const bucket = storage.bucket(bucketName);
        const fileRef = bucket.file(fileName);
        
        // 2. Descargar y parsear el archivo
        const [content] = await fileRef.download();
        const fileData = content.toString('utf8');
        
        // El archivo debe ser un JSON: [{ clave, nombre, residencia, password, id_estatus, email }, ...]
        const residentData = JSON.parse(fileData); 
        
        console.log(`Total de residentes a procesar: ${residentData.length}`);

        // 3. Procesar en lotes
        const batchPromises = [];
        for (let i = 0; i < residentData.length; i += BATCH_SIZE) {
            const batch = residentData.slice(i, i + BATCH_SIZE);
            batchPromises.push(processBatch(batch));
        }

        // Ejecutar todos los lotes de forma concurrente
        await Promise.all(batchPromises);

        // 4. Finalización y limpieza
        console.log(`[FIN] Carga masiva finalizada. ${residentData.length} usuarios procesados.`);
        
        // Mover el archivo procesado para evitar que se ejecute de nuevo
        const processedFileName = `residentes/processed/${fileName}-${Date.now()}.json`;
        await fileRef.move(processedFileName);
        console.log(`Archivo movido a: ${processedFileName}`);
        
    } catch (error) {
        console.error(`Error CRÍTICO durante la carga masiva del archivo ${fileName}:`, error);
        throw new Error(`Fallo en la carga masiva: ${error.message}`);
    }
};

/**
 * Procesa un lote de residentes, realizando operaciones de creación/actualización en Auth y RTDB.
 * @param {Array<object>} batch - Array de objetos residentes.
 */
async function processBatch(batch) {
    const updatesRTDB = {};
    const authPromises = [];

    for (const data of batch) {
        const { clave, nombre, residencia, password, id_estatus, email } = data;
        
        // 1. Auth: Preparar propiedades del usuario
        // La clave es el UID y el email es real y obligatorio
        const userProps = {
            uid: clave,
            email: email, 
            displayName: nombre,
            disabled: false
        };
        
        if (password) {
            userProps.password = password;
        } else {
            userProps.disabled = true;
        }
        
        // 2. Auth: Crear o actualizar usuario (usa .getUser para saber si existe)
        // Intentamos obtener el usuario; si falla, lo creamos. Si existe, lo actualizamos.
        authPromises.push(
            admin.auth().getUser(clave)
                // Si existe, actualiza los campos permitidos
                .then(() => admin.auth().updateUser(clave, userProps)) 
                // Si no existe (captura el error), crea el usuario
                .catch(() => admin.auth().createUser(userProps)) 
        );

        // 3. RTDB: Acumular la actualización en Realtime Database
        // Usamos la clave como la llave del objeto para la ubicación sgss/catalogos/residentes
        updatesRTDB[`sgss/catalogos/residentes/${clave}`] = {
            clave, 
            nombre, 
            residencia, 
            id_estatus: id_estatus || 'status_activo', // Asegura un estatus
            email,
            fechaActualizacion: admin.database.ServerValue.TIMESTAMP
        };
    }

    // 4. Ejecutar todas las promesas de Auth en paralelo
    await Promise.all(authPromises);

    // 5. Ejecutar todas las escrituras de RTDB en una sola operación (update)
    await db.ref('/').update(updatesRTDB);
    console.log(`Lote de ${batch.length} procesado exitosamente en Auth y RTDB.`);
}