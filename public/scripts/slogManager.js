import { initializeFirebase } from './sConfig.js';
import { getDatabase, ref, push, update} from 'https://www.gstatic.com/firebasejs/9.23.0/firebase-database.js';
import { getAuth } from 'https://www.gstatic.com/firebasejs/9.23.0/firebase-auth.js'; // Importar getAuth

// Initializes Firebase and gets the database instance.
const { database } = initializeFirebase();
const auth = getAuth(); // Inicializar el servicio de autenticación

/**
 * Logs an operation to Firebase Realtime Database.
 * @param {string} operacion - Description of the operation (e.g., 'Purchase', 'Registration').
 * @param {boolean} exito - Indicates if the operation was successful (true) or failed (false).
 * @param {object} [detallesAdicionales={}] - Object with specific details of the operation.
 */
export async function registrarLog(operacion, exito, detallesAdicionales = null) {

    // Get the variables inside the function scope where they are available.
    const user = auth.currentUser;
    const idUsuario = user ? user.uid : 'anonimo';
    const dispositivo = navigator.userAgent;
    const pagina = window.location.pathname;
    const estado = exito ? 'éxito' : 'falla';
    const logsRef = ref(database, 'sgss/logs/operaciones');

    const logEntry = {
        operacion: operacion,
        estado: estado, // Campo corregido para mostrar "éxito" o "falla"
        idUsuario: idUsuario,
        fecha: new Date().toISOString(),
        pagina: pagina, // Nuevo campo para la página
        dispositivo: dispositivo, // Nuevo campo para el dispositivo/navegador
        detalles: detallesAdicionales
    };

    try {
        const newLogRef = await push(logsRef, logEntry);
        const idTransaccion = newLogRef.key; 
        await update(newLogRef, { idTransaccion: idTransaccion });
        console.log(`Log para la operación '${operacion}' registrado con éxito. ID: ${idTransaccion}`);
    } catch (error) {
        console.error(`Error al registrar el log para la operación '${operacion}':`, error);
    }
}