// =======================================================
// 1. Importaciones de Firebase y configuración
// =======================================================
import { initializeApp } from 'https://www.gstatic.com/firebasejs/9.23.0/firebase-app.js';
import { getAuth, onAuthStateChanged, signInAnonymously } from 'https://www.gstatic.com/firebasejs/9.23.0/firebase-auth.js';
import { getDatabase, ref, update, get, child } from 'https://www.gstatic.com/firebasejs/9.23.0/firebase-database.js';
// La importación de firebaseConfig asume que contiene: apiKey, authDomain, etc.
import { firebaseConfig } from '../../scripts/sConfig.js'; 

// Importaciones de módulos locales (adaptadas a tu lista)
import {
    obtenerIdSesion,
    manejarSesionCerrada,
    iniciarTemporizador,
    actualizarActividadUsuario,
    desloguearUsuario
} from '../../scripts/sesionManager.js';
// Usamos mostrarAlerta y registrarLog de tus módulos importados
import { mostrarAlerta } from '../../scripts/sUtils.js'; 
import { registrarLog } from '../../scripts/slogManager.js';

// =================================================================
// 2. CONFIGURACIÓN E INICIALIZACIÓN
// =================================================================

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getDatabase(app); // Usando Realtime Database

const CLOUD_FUNCTION_URL = "https://us-central1-sgss-corporativo1616.cloudfunctions.net/consultarRegistrarVisita";

// Elementos del DOM
const qrInput = document.getElementById('qrInput');
const consultarBtn = document.getElementById('consultarBtn');
const detailsCard = document.getElementById('detailsCard');
const visitaDataContainer = document.getElementById('visitaData');
const entradaBtn = document.getElementById('entradaBtn');
const salidaBtn = document.getElementById('salidaBtn');
let qrCodeScanner = null;
const actionButtons = document.getElementById('actionButtons');
const siguienteQRBtn = document.getElementById('siguienteQRBtn');

const volverMenuCallback = () => {
    // Lógica para redirigir al usuario al menú principal
    console.log('Volviendo al menú anterior...');
    manejarSesionCerrada(); 
};

// Variable para almacenar los datos del QR actualmente consultado
let currentVisitaId = null; 
let currentVisitaData = null;
let btnFlotanteVolver;
let idToken = null;

// =================================================================
// 3. FUNCIONES AUXILIARES
// =================================================================

/**
 * Obtiene la fecha y hora actual en la zona horaria de México (CST).
 * @returns {{dateStr: string, timeStr: string, dateTimeStr: string}}
 */
function getCurrentCSTDateTime() {
    const options = { timeZone: 'America/Mexico_City' };
    const now = new Date();
    
    const dateOptions = { ...options, day: '2-digit', month: '2-digit', year: 'numeric' };
    const timeOptions = { ...options, hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false };
    
    const dateStr = now.toLocaleDateString('es-MX', dateOptions); // DD/MM/YYYY
    const timeStr = now.toLocaleTimeString('es-MX', timeOptions); // HH:MM:SS
    
    return { dateStr, timeStr, dateTimeStr: `${dateStr} ${timeStr}` };
}

/**
 * Función robusta para convertir la cadena de fecha (DD/MM/YYYY o YYYY-MM-DD) a objeto Date
 * y validarla contra la fecha actual (CST).
 * @param {string} dateStr - Fecha de la visita (DD/MM/YYYY).
 * @returns {Date | null} Objeto Date si es válido y no expirado, o null.
 */
function parseAndValidateVisitaDate(dateStr) {
    const { dateStr: todayStr } = getCurrentCSTDateTime();
    
    // Asumimos que los datos de Firebase/QR están en formato DD/MM/YYYY
    if (!dateStr || dateStr.length < 10) {
        console.error("Formato de fecha de visita no reconocido o vacío.");
        return null;
    }

    // Compara la fecha de la visita con la fecha de hoy
    if (dateStr !== todayStr) {
        mostrarAlerta({
            title: 'Día Incorrecto',
            text: `Esta visita está programada para el ${dateStr}. Hoy es ${todayStr}.`,
            icon: 'warning'
        });
        registrarLog('Guardia', 'FALLO_VALIDACION_FECHA', `QR ${currentVisitaId} no coincide con el día de hoy (${dateStr} vs ${todayStr}).`);
        return null;
    }
    
    // Si coincide, es válido (podríamos devolver true, pero mantenemos la firma de Date|null por si se necesita)
    // Para simplificar, asumimos que si coinciden, es válido.
    return true; 
}

// =================================================================
// 4. LÓGICA DE CONSULTA DE QR
// =================================================================

/*
async function consultarVisita(qrId, userId) {
    // Validamos ambos campos (ID del QR y ID del Residente)
    if (!qrId || !userId) {
        mostrarAlerta({ title: 'Error', text: 'Por favor, ingrese el ID del Residente y el ID de QR.', icon: 'error' });
        return;
    }
    
    // 1. OBTENER EL USUARIO AUTENTICADO (GUARDIA)
    const user = auth.currentUser;
    
    if (!user) {
        mostrarAlerta({ title: 'Sesión Inválida', text: 'El guardia no está autenticado. Por favor, reinicie la sesión.', icon: 'error' });
        return;
    }

    // 2. OBTENER EL ID TOKEN (Resuelve ReferenceError: idToken is not defined)
    //let idToken;
    try {
        idToken = await user.getIdToken();
    } catch (tokenError) {
        console.error("Error al obtener el ID Token:", tokenError);
        mostrarAlerta({ title: 'Error de Token', text: 'No se pudo obtener el token de seguridad. Intente de nuevo.', icon: 'error' });
        return;
    }
    
    resetDetailsCard(false); 
    
    try {
        Swal.fire({
            title: 'Consultando QR...',
            allowOutsideClick: false,
            didOpen: () => { Swal.showLoading(); }
        });
        
        // ⭐️ Llama a la Cloud Function para consultar la visita ⭐️
        const response = await fetch(CLOUD_FUNCTION_URL, {
            method: 'POST',
            headers: { 
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${idToken}` 
            },
            body: JSON.stringify({ 
                data: {
                    qrId: qrId,
                    // ⭐️ CLAVE: Se envía el ID del residente (userId) ⭐️
                    userId: userId, 
                    // Se sigue enviando el UID del guardia para el registro en CF (si es necesario)
                    guardiaId: user.uid, 
                    accion: 'consulta' 
                }
            })
        });

        const result = await response.json();
        Swal.close();
        
        if (!response.ok || result.error) {
            // Maneja errores de la Cloud Function (404, 410, 412, etc.)
            const errorMessage = result.error.message || 'Error desconocido al consultar.';
            const logStatus = result.error.status || 'ERROR_CF_GENERICO';
            
            mostrarAlerta({ title: 'Error de Consulta', text: errorMessage, icon: 'error' });
            registrarLog('Guardia', logStatus, `Fallo al consultar QR ${qrId} (Residente: ${userId}): ${errorMessage}`);
            return;
        }

        // Proceso exitoso (Cloud Function devolvió el objeto visita)
        const data = result.visita;
        currentVisitaId = qrId;
        currentVisitaData = data; // Almacenamos los datos, incluyendo el ID del residente.
        
        registrarLog('Guardia', 'CONSULTA_EXITOSA', `QR ${qrId} consultado exitosamente vía CF. Residente: ${userId}`);
        
        // 1. Mapear estado de la CF a estatus local
        let estatusLocal = 'activa';
        if (data.estado === 'finalizada') {
            estatusLocal = 'salida';
        } else if (data.horaEntrada) {
            estatusLocal = 'entrada';
        }

        // 2. Mostrar los detalles de la visita
        renderVisitaDetails(data, estatusLocal);
        detailsCard.classList.remove('hidden');

        // 3. Habilitar botones de Entrada/Salida
        updateActionButtons(estatusLocal);

    } catch (error) {
        Swal.close();
        console.error("Error al llamar a la Cloud Function:", error);
        mostrarAlerta({ title: 'Error de Red', text: 'No se pudo conectar con el servidor de la función.', icon: 'error' });
        registrarLog('Guardia', 'ERROR_RED_CF', `Fallo de red al consultar QR ${qrId}: ${error.message}`);
    }
}*/

async function consultarVisita(qrId, userId) {
    // Validamos ambos campos (ID del QR y ID del Residente)
    if (!qrId || !userId) {
        mostrarAlerta({ title: 'Error', text: 'Por favor, ingrese el ID del Residente y el ID de QR.', icon: 'error' });
        return;
    }
    
    // 1. OBTENER EL USUARIO AUTENTICADO (GUARDIA)
    const user = auth.currentUser;
    
    if (!user) {
        mostrarAlerta({ title: 'Sesión Inválida', text: 'El guardia no está autenticado. Por favor, reinicie la sesión.', icon: 'error' });
        return;
    }

    // 2. OBTENER EL ID TOKEN (Asigna a la variable GLOBAL idToken)
    try {
        // Asegúrate de que idToken NO esté declarado con 'let' o 'const' aquí.
        idToken = await user.getIdToken(); 
    } catch (tokenError) {
        console.error("Error al obtener el ID Token:", tokenError);
        mostrarAlerta({ title: 'Error de Token', text: 'No se pudo obtener el token de seguridad. Intente de nuevo.', icon: 'error' });
        return;
    }
    
    resetDetailsCard(false); 
    
    try {
        Swal.fire({
            title: 'Consultando QR...',
            allowOutsideClick: false,
            didOpen: () => { Swal.showLoading(); }
        });
        
        // ⭐️ Llama a la Cloud Function con la estructura anidada ⭐️
        const response = await fetch(CLOUD_FUNCTION_URL, {
            method: 'POST',
            headers: { 
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${idToken}` 
            },
            body: JSON.stringify({ 
                data: {
                    qrId: qrId,
                    userId: userId, // Parámetro del residente
                    guardiaId: user.uid, 
                    accion: 'consulta' 
                }
            })
        });

        const result = await response.json();
        Swal.close();
        
        if (!response.ok || result.error) {
            const errorMessage = result.error.message || 'Error desconocido al consultar.';
            const logStatus = result.error.status || 'ERROR_CF_GENERICO';
            
            mostrarAlerta({ title: 'Error de Consulta', text: errorMessage, icon: 'error' });
            registrarLog('Guardia', logStatus, `Fallo al consultar QR ${qrId} (Residente: ${userId}): ${errorMessage}`);
            return;
        }

        // Proceso exitoso
        const data = result.visita;
        currentVisitaId = qrId;
        
        // ⭐️ CORRECCIÓN CLAVE: INYECTAR el userId en el objeto global ⭐️
        // Esto garantiza que currentVisitaData.userId exista para el registro.
        currentVisitaData = { ...data, userId: userId }; 
        
        registrarLog('Guardia', 'CONSULTA_EXITOSA', `QR ${qrId} consultado exitosamente vía CF. Residente: ${userId}`);
        
        // 1. Mapear estado de la CF a estatus local
        let estatusLocal = 'activa';
        if (data.estado === 'finalizada') {
            estatusLocal = 'salida';
        } else if (data.horaEntrada) {
            estatusLocal = 'entrada';
        }

        // 2. Mostrar los detalles de la visita
        renderVisitaDetails(data, estatusLocal);
        detailsCard.classList.remove('hidden');

        // 3. Habilitar botones de Entrada/Salida
        updateActionButtons(estatusLocal);

    } catch (error) {
        Swal.close();
        console.error("Error al llamar a la Cloud Function:", error);
        mostrarAlerta({ title: 'Error de Red', text: 'No se pudo conectar con el servidor de la función.', icon: 'error' });
        registrarLog('Guardia', 'ERROR_RED_CF', `Fallo de red al consultar QR ${qrId}: ${error.message}`);
    }
}

function updateActionButtons(estatus) {
    console.log("estatus", estatus);
    entradaBtn.disabled = true;
    salidaBtn.disabled = true;

    if (estatus === 'activa') {
        entradaBtn.disabled = false;
        entradaBtn.textContent = 'Registrar Entrada';
    } else if (estatus === 'entrada') {
        salidaBtn.disabled = false;
        salidaBtn.textContent = 'Registrar Salida';
    } 
    // Si el estatus es 'SALIDA' (Completada), ambos permanecen deshabilitados.
}

/*
function renderVisitaDetails(data, estatus) {
    let estatusDisplay;
    
    // Convertir el estatus para uso en casos donde no se mapea
    const estatusVisual = estatus.toUpperCase();

    // Lógica de mapeo de estatus para la interfaz
    switch (estatus) {
        case 'activa':
        case 'programada':
            estatusDisplay = `<span class="card-estatus estatus-activa bg-yellow-600 text-white">PENDIENTE/ACTIVA</span>`;
            break;
        case 'entrada':
            estatusDisplay = `<span class="card-estatus estatus-activa bg-green-600 text-white">ADENTRO (ENTRADA REGISTRADA)</span>`;
            break;
        case 'salida':
            estatusDisplay = `<span class="card-estatus estatus-inactiva bg-red-600 text-white">COMPLETADA (SALIDA REGISTRADA)</span>`;
            break;
        default:
            estatusDisplay = `<span class="card-estatus bg-gray-600 text-white">${estatusVisual}</span>`;
    }

    // Formateo de tiempos y obtención de datos de vehículo y fecha de entrada
    const horaRegistro = data.timestamp ? new Date(data.timestamp).toLocaleTimeString() : 'N/A';
    const horaEntrada = data.horaEntrada ? new Date(data.horaEntrada).toLocaleTimeString() : 'Pendiente';
    const horaSalida = data.horaSalida ? new Date(data.horaSalida).toLocaleTimeString() : 'Pendiente';
    
    // ⭐️ Nuevo: Fecha de entrada (viene formateada de la CF) ⭐️
    const fechaEntrada = data.fechaEntrada || 'Pendiente'; 
    
    // Datos de vehículo
    const placas = data.placas || 'No registrado';
    const modelo = data.modelo || 'N/A';
    const color = data.color || 'N/A';

    // Construcción de la sección de detalles del vehículo
    const vehiculoDetails = (placas !== 'No registrado' || modelo !== 'N/A' || color !== 'N/A') ? `
        <div class="mt-4 p-3 border rounded-lg bg-blue-50 text-gray-800">
            <h4 class="text-lg font-semibold text-blue-800 mb-2">Detalles del Vehículo 🚗</h4>
            <p class="mb-1"><strong>Placas:</strong> <span class="text-blue-900 font-bold">${placas}</span></p>
            <p class="mb-1"><strong>Modelo:</strong> ${modelo}</p>
            <p class="mb-1"><strong>Color:</strong> ${color}</p>
        </div>
    ` : '';
    
    // Inyección de contenido en el contenedor (asumiendo que 'visitaDataContainer' está definido)
    visitaDataContainer.innerHTML = `
        <div class="mb-4 text-center">
            ${data.residentePhotoURL ? `
                <img src="${data.residentePhotoURL}" 
                    alt="Foto Residente" 
                    class="w-full h-64 object-contain rounded-xl border-4 border-cyan-500 shadow-lg mx-auto mb-4">
            ` : ''} 
            <div>
                <p class="text-2xl font-bold">${data.nombreVisitante || 'Visitante Desconocido'}</p>
                <p class="text-md text-gray-600">Invitado por: ${data.nombreResidente || 'N/A'}</p>
            </div>
        </div>

        <p class="mb-2"><strong>Estatus:</strong> ${estatusDisplay}</p>
        <p class="mb-2"><strong>Residencia:</strong> ${data.fraccionamiento || 'N/A'} - Casa: ${data.casa || 'N/A'}</p> 
        <p class="mb-2"><strong>Día Programado:</strong> ${data.diaVisita || 'N/A'}</p>
        <p class="mb-2"><strong>Fecha Registro (Visita):</strong> ${data.fechaRegistro || 'N/A'} | ${horaRegistro}</p>
        
        ${vehiculoDetails}

        <div class="mt-4 p-3 border rounded-lg bg-gray-50">
            <p class="text-green-700">
                <strong>ENTRADA:</strong> ${horaEntrada} 
                ${fechaEntrada !== 'Pendiente' ? `(${fechaEntrada})` : ''}
                </p>
            <p class="text-red-700"><strong>SALIDA:</strong> ${horaSalida}</p>
        </div>
    `;
}*/
function renderVisitaDetails(data, estatus) {
    let estatusDisplay;
    
    // Convertir el estatus para uso en casos donde no se mapea
    const estatusVisual = estatus.toUpperCase();

    // Lógica de mapeo de estatus para la interfaz
    switch (estatus) {
        case 'activa':
        case 'programada':
            estatusDisplay = `<span class="card-estatus estatus-activa bg-yellow-600 text-white">PENDIENTE/ACTIVA</span>`;
            break;
        case 'entrada':
            estatusDisplay = `<span class="card-estatus estatus-activa bg-green-600 text-white">ADENTRO (ENTRADA REGISTRADA)</span>`;
            break;
        case 'salida':
            estatusDisplay = `<span class="card-estatus estatus-inactiva bg-red-600 text-white">COMPLETADA (SALIDA REGISTRADA)</span>`;
            break;
        default:
            estatusDisplay = `<span class="card-estatus bg-gray-600 text-white">${estatusVisual}</span>`;
    }

    // Formateo de tiempos y obtención de datos de vehículo
    const horaRegistro = data.timestamp ? new Date(data.timestamp).toLocaleTimeString() : 'N/A';
    const horaEntrada = data.horaEntrada ? new Date(data.horaEntrada).toLocaleTimeString() : 'Pendiente';
    const horaSalida = data.horaSalida ? new Date(data.horaSalida).toLocaleTimeString() : 'Pendiente';
    
    // ⭐️ CAMBIO 1: Extraer la fecha de salida (viene formateada de la CF) ⭐️
    const fechaEntrada = data.fechaEntrada || 'Pendiente'; 
    const fechaSalida = data.fechaSalida || 'Pendiente'; // ⬅️ ¡ESTO ES NUEVO!
    
    // Datos de vehículo
    const placas = data.placas || 'No registrado';
    const modelo = data.modelo || 'N/A';
    const color = data.color || 'N/A';

    // Construcción de la sección de detalles del vehículo
    const vehiculoDetails = (placas !== 'No registrado' || modelo !== 'N/A' || color !== 'N/A') ? `
        <div class="mt-4 p-3 border rounded-lg bg-blue-50 text-gray-800">
            <h4 class="text-lg font-semibold text-blue-800 mb-2">Detalles del Vehículo 🚗</h4>
            <p class="mb-1"><strong>Placas:</strong> <span class="text-blue-900 font-bold">${placas}</span></p>
            <p class="mb-1"><strong>Modelo:</strong> ${modelo}</p>
            <p class="mb-1"><strong>Color:</strong> ${color}</p>
        </div>
    ` : '';
    
    // Inyección de contenido en el contenedor (asumiendo que 'visitaDataContainer' está definido)
    visitaDataContainer.innerHTML = `
        <div class="mb-4 text-center">
            ${data.residentePhotoURL ? `
                <img src="${data.residentePhotoURL}" 
                    alt="Foto Residente" 
                    class="w-full h-64 object-contain rounded-xl border-4 border-cyan-500 shadow-lg mx-auto mb-4">
            ` : ''} 
            <div>
                <p class="text-2xl font-bold">${data.nombreVisitante || 'Visitante Desconocido'}</p>
                <p class="text-md text-gray-600">Invitado por: ${data.nombreResidente || 'N/A'}</p>
            </div>
        </div>

        <p class="mb-2"><strong>Estatus:</strong> ${estatusDisplay}</p>
        <p class="mb-2"><strong>Residencia:</strong> ${data.fraccionamiento || 'N/A'} - Casa: ${data.casa || 'N/A'}</p> 
        <p class="mb-2"><strong>Día Programado:</strong> ${data.diaVisita || 'N/A'}</p>
        <p class="mb-2"><strong>Fecha Registro (Visita):</strong> ${data.fechaRegistro || 'N/A'} | ${horaRegistro}</p>
        
        ${vehiculoDetails}

        <div class="mt-4 p-3 border rounded-lg bg-gray-50">
            <p class="text-green-700">
                <strong>ENTRADA:</strong> ${horaEntrada} 
                ${fechaEntrada !== 'Pendiente' ? `(${fechaEntrada})` : ''}
                </p>
            <p class="text-red-700">
                <strong>SALIDA:</strong> ${horaSalida}
                ${fechaSalida !== 'Pendiente' ? `(${fechaSalida})` : ''} 
            </p> 
        </div>
    `;
}

function limpiarInterfazYPrepararQR() {
    // 1. Limpiar variables de estado
    currentVisitaId = null;
    currentVisitaData = null;
    idToken = null; // Si el token es global, es mejor reobtenerlo o limpiar para forzar re-autenticación si es necesario.

    // 2. Limpiar el contenido de la tarjeta de detalles de la visita
    visitaDataContainer.innerHTML = `
        <div class="text-center p-8 text-gray-500">
            <svg xmlns="http://www.w3.org/2000/svg" class="h-12 w-12 mx-auto mb-3" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 4v16m8-8H4" />
            </svg>
            <p>Escanee un código QR para comenzar o realice una búsqueda manual.</p>
        </div>
    `;

    // 3. Limpiar los campos de entrada
    qrInput.value = '';
    residenteIdInput.value = ''; 

    // 4. Deshabilitar y resetear los botones de acción
    entradaBtn.disabled = true;
    salidaBtn.disabled = true;
    entradaBtn.textContent = 'Registrar Entrada';
    salidaBtn.textContent = 'Registrar Salida';
    
    // 5. Enfocar el campo QR para el siguiente escaneo
    qrInput.focus();

    mostrarAlerta({ title: 'Listo', text: 'Interfaz reiniciada. Lista para nuevo QR.', icon: 'info', timer: 1500 });
}

function resetDetailsCard() {
    // Oculta la tarjeta de detalles
    if (detailsCard) {
        detailsCard.classList.add('hidden');
    }
    // Limpia el contenido de la información de la visita
    if (visitaDataContainer) {
        visitaDataContainer.innerHTML = '';
    }
    // Deshabilita y oculta los botones de acción
    if (actionButtons) {
        actionButtons.innerHTML = '';
    }
    // Resetea el QR input
    document.getElementById('qrInput').value = '';
}
// =================================================================
// 5. LÓGICA DE REGISTRO (ENTRADA/SALIDA)
// =================================================================

/*
async function registrarMovimiento(tipoRegistro) {
    if (!currentVisitaId || !currentVisitaData || !idToken) return;

    Swal.fire({
        title: `Registrando ${tipoRegistro.toUpperCase()}...`,
        allowOutsideClick: false,
        didOpen: () => { Swal.showLoading(); }
    });

    try {
        // ⭐️ Llama a la Cloud Function para registrar el movimiento ⭐️
        const response = await fetch(CLOUD_FUNCTION_URL, {
            method: 'POST',
            headers: { 
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${idToken}` 
            },
            body: JSON.stringify({ 
                data: {
                    qrId: currentVisitaId,
                    userId: currentVisitaData.userId, // ID del residente/creador
                    accion: tipoRegistro // 'entrada' o 'salida'
                }
            })
        });

        const result = await response.json();
        Swal.close();
        
        if (!response.ok || result.error) {
            const errorMessage = result.error.message || `Error desconocido al registrar ${tipoRegistro}.`;
            mostrarAlerta({ title: 'Error de Registro', text: errorMessage, icon: 'error' });
            registrarLog('Guardia', `ERROR_CF_REGISTRO_${tipoRegistro.toUpperCase()}`, `Fallo al registrar movimiento para QR ${currentVisitaId}: ${errorMessage}`);
            return;
        }

        // Proceso exitoso
        const updatedVisita = result.visita;
        const successMessage = result.message;
        
        // Actualizar datos locales y UI
        currentVisitaData = updatedVisita;
        
        let estatusLocal = updatedVisita.estado === 'finalizada' ? 'salida' : 'entrada';
        
        renderVisitaDetails(currentVisitaData, estatusLocal);
        updateActionButtons(estatusLocal);

        mostrarAlerta({ title: 'Éxito', text: successMessage, icon: 'success', timer: 3000 });
        registrarLog('Guardia', `REGISTRO_${tipoRegistro.toUpperCase()}_CF`, `QR ${currentVisitaId} registrado como ${tipoRegistro} vía CF.`);

    } catch (error) {
        Swal.close();
        console.error("Error al llamar a la Cloud Function para registro:", error);
        mostrarAlerta({ title: 'Error de Red', text: 'No se pudo conectar con el servidor de la función para registrar.', icon: 'error' });
        registrarLog('Guardia', `ERROR_RED_CF_REGISTRO_${tipoRegistro.toUpperCase()}`, `Fallo de red para QR ${currentVisitaId}: ${error.message}`);
    }
}*/
async function registrarMovimiento(tipoRegistro) {
    
    // ⭐️ CORRECCIÓN #1: ASEGURAR que el ID TOKEN esté disponible ⭐️
    const user = auth.currentUser;
    if (user && !idToken) { 
        try {
            idToken = await user.getIdToken();
        } catch (e) {
            console.error("Error al re-obtener el ID Token para registro:", e);
        }
    }
    
    // ⚠️ 1. VERIFICACIÓN CRÍTICA DE DATOS GLOBALES
    if (!currentVisitaId || !currentVisitaData || !currentVisitaData.userId || !idToken) {
        mostrarAlerta({ 
            title: 'Error de Datos', 
            text: 'Faltan datos de la visita (ID, Residente ID, o Token de sesión). Vuelva a consultar el QR.', 
            icon: 'error' 
        });
        console.error("Fallo de registro: Datos globales faltantes.", {
            qrId: currentVisitaId,
            userId: currentVisitaData ? currentVisitaData.userId : 'N/A', 
            token: idToken ? 'Presente' : 'Ausente'
        });
        return;
    }

    Swal.fire({
        title: `Registrando ${tipoRegistro.toUpperCase()}...`,
        allowOutsideClick: false,
        didOpen: () => { Swal.showLoading(); }
    });

    try {
        const response = await fetch(CLOUD_FUNCTION_URL, {
            method: 'POST',
            headers: { 
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${idToken}` 
            },
            // Estructura anidada para cumplir con la Cloud Function
            body: JSON.stringify({ 
                data: {
                    qrId: currentVisitaId,
                    userId: currentVisitaData.userId, 
                    accion: tipoRegistro 
                }
            })
        });

        const result = await response.json();
        Swal.close();
        
        if (!response.ok || result.error) {
            const errorMessage = result.error?.message || result.message || `Error desconocido al registrar ${tipoRegistro}.`;
            mostrarAlerta({ title: 'Error de Registro', text: errorMessage, icon: 'error' });
            registrarLog('Guardia', `ERROR_CF_REGISTRO_${tipoRegistro.toUpperCase()}`, `Fallo al registrar movimiento para QR ${currentVisitaId}: ${errorMessage}`);
            return;
        }

        // Proceso exitoso
        const updatedVisita = result.visita;
        const successMessage = result.message;
        
        // ⭐️ CORRECCIÓN #2: PRESERVAR el userId al actualizar la variable global ⭐️
        // (Aunque la entrada funcionó, la respuesta de la CF podría no incluir userId)
        const residenteId = currentVisitaData.userId; // Almacenamos el ID que sabemos que es correcto
        currentVisitaData = { ...updatedVisita, userId: residenteId }; // Reasignamos, inyectando el userId
        
        let estatusLocal = updatedVisita.estado === 'finalizada' ? 'salida' : 'entrada';
        
        renderVisitaDetails(currentVisitaData, estatusLocal);
        updateActionButtons(estatusLocal);

        mostrarAlerta({ title: 'Éxito', text: successMessage, icon: 'success', timer: 3000 });
        registrarLog('Guardia', `REGISTRO_${tipoRegistro.toUpperCase()}_CF`, `QR ${currentVisitaId} registrado como ${tipoRegistro} vía CF.`);

    } catch (error) {
        Swal.close();
        console.error("Error al llamar a la Cloud Function para registro:", error);
        mostrarAlerta({ title: 'Error de Red', text: 'No se pudo conectar con el servidor de la función para registrar.', icon: 'error' });
        registrarLog('Guardia', `ERROR_RED_CF_REGISTRO_${tipoRegistro.toUpperCase()}`, `Fallo de red para QR ${currentVisitaId}: ${error.message}`);
    }
}

// =================================================================
// 6. AUTENTICACIÓN Y LISTENERS DE EVENTOS
// =================================================================

document.addEventListener('DOMContentLoaded', () => {
    qrCodeScanner = new Html5Qrcode("reader");
    // Iniciar sesión anónima (o tu método de autenticación de guardias)
    onAuthStateChanged(auth, (user) => {
        if (!user) {
            signInAnonymously(auth)
                .then(() => {
                    registrarLog('Guardia', 'LOGIN', 'Sesión anónima iniciada para el guardia.');
                })
                .catch((error) => {
                    console.error("Fallo al iniciar sesión anónima:", error);
                    mostrarAlerta({ title: 'Error de Autenticación', text: 'No se pudo iniciar sesión en Firebase.', icon: 'error' });
                });
        }
    });

    // 1. Añade un estado al historial para que el botón 'Atrás' solo regrese a este estado.
    // Esto es un truco para evitar la navegación real hacia atrás.
    window.history.pushState(null, null, window.location.href);

    // 2. Escucha el evento 'popstate' (disparado por el botón 'Atrás').
    window.addEventListener('popstate', function(event) {
        // Camino 2: Botón 'Atrás' del navegador
        console.log("Detectado intento de ir atrás. Mandando a llamar a manejarSesionCerrada.");
        // En lugar de volver a la página anterior, redirigimos o cerramos la sesión.
        manejarSesionCerrada(); 
    });

    // 6.1 Escáner de Código QR (html5-qrcode)
    const onScanSuccess = (decodedText) => {    
    // ⭐️ Nuevo: Lógica para separar ResidentID y QRID ⭐️
        const parts = decodedText.split('|');
        let qrIdValue = decodedText;
        let residenteIdValue = '';
        
        if (parts.length === 2) {
            residenteIdValue = parts[0];
            qrIdValue = parts[1];
        } else if (parts.length === 1 && residenteIdInput.value.trim()) {
            // Si el QR solo trae el QRID, usamos el residenteID ya tecleado.
            residenteIdValue = residenteIdInput.value.trim();
        }
    
        qrCodeScanner.stop().then(() => {
            qrInput.value = qrIdValue;
            residenteIdInput.value = residenteIdValue; // Llenar el campo del residente
            
            // ⭐️ Llamada CORREGIDA ⭐️
            consultarVisita(qrIdValue, residenteIdValue);
        }).catch(err => {
             console.error("Error al detener el escáner:", err);
             qrInput.value = decodedText;
             consultarVisita(qrIdValue, residenteIdValue);
        });
    };

    const config = {
        fps: 10,
        qrbox: { width: 250, height: 250 }
    };

    // Iniciar el escáner al cargar la página
    qrCodeScanner.start({ facingMode: "environment" }, config, onScanSuccess)
        .catch(err => {
            console.warn("No se pudo iniciar el escáner QR. Usando modo manual.");
            // Aquí puedes llamar a registrarLog si es un fallo crítico
        });

    const residenteIdInput = document.getElementById('residenteIdInput');
    // 6.2 Listeners para la consulta manual
    consultarBtn.addEventListener('click', () => {
        const qrIdValue = qrInput.value.trim();
        const residenteIdValue = residenteIdInput.value.trim(); // <-- Nuevo

        // Asegurar que solo se consulte si la sesión está activa y no vacía
        if (auth.currentUser) {
            // ⭐️ Llamada CORREGIDA ⭐️
            consultarVisita(qrIdValue, residenteIdValue); 
        } else {
            mostrarAlerta({ title: 'Preparando Sistema', text: 'Por favor, espere un momento mientras se completa la autenticación de seguridad y se inicializa el escáner.', icon: 'info', timer: 1500 });
        }
    });

    // Permitir consulta al presionar Enter en el input
    qrInput.addEventListener('keypress', (e) => {
        if (e.key === 'Enter') {
            // ⭐️ Solución: Obtener los valores dentro del listener ⭐️
            const qrIdValue = qrInput.value.trim();
            const residenteIdValue = residenteIdInput.value.trim();
            
            consultarVisita(qrIdValue, residenteIdValue); // Nombre de función corregido
        }
    });

    // 6.3 Listeners para los botones de acción
    entradaBtn.addEventListener('click', () => {
        registrarMovimiento('entrada');
    });

    salidaBtn.addEventListener('click', () => {
        registrarMovimiento('salida');
    });

    if (siguienteQRBtn) {
    siguienteQRBtn.addEventListener('click', limpiarInterfazYPrepararQR);
    }

    const btnVolver = document.getElementById('btnFlotanteVolver'); // Obtener el botón
    
    if (btnVolver) {
        btnVolver.addEventListener('click', volverMenuCallback);
        registrarLog('Sistema', 'SETUP', 'Listener para Volver al Menú asignado.');
    } else {
        console.warn('El botón con ID "btnFlotanteVolver" no fue encontrado.');
    }
});