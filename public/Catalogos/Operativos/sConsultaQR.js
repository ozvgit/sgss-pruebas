// =======================================================
// 1. Importaciones de Firebase y configuración
// =======================================================
import { initializeApp } from 'https://www.gstatic.com/firebasejs/9.23.0/firebase-app.js';
import { getAuth, onAuthStateChanged, signInAnonymously } from 'https://www.gstatic.com/firebasejs/9.23.0/firebase-auth.js';
import { getDatabase, ref, update, get, child, query, orderByChild, equalTo } from 'https://www.gstatic.com/firebasejs/9.23.0/firebase-database.js';
// La importación de firebaseConfig asume que contiene: apiKey, authDomain, etc.
import { firebaseConfig } from '../../scripts/sConfig.js'; 

// Importaciones de módulos locales (adaptadas a tu lista)
import { sessionManager } from '../../scripts/sesionManager.js';
// Usamos mostrarAlerta y registrarLog de tus módulos importados
import { mostrarAlerta } from '../../scripts/sUtils.js'; 
import { registrarLog } from '../../scripts/slogManager.js';
import { interfaceImages } from '../../scripts/mainUI.js';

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
const residenteNombreInput = document.getElementById('residenteNombreInput');

const timerDisplay = document.getElementById('timer-value'); // Para el display del temporizador

const volverMenuCallback = () => {
    // Lógica para redirigir al usuario al menú principal
    console.log('Volviendo al menú anterior...');
    sessionManager.manejarSesionCerrada(); 
};

// Variable para almacenar los datos del QR actualmente consultado
let currentVisitaId = null; 
let currentVisitaData = null;
let btnFlotanteVolver;
let idToken = null;
const defaultBackgroundUrl = interfaceImages.length > 0 ? interfaceImages[0].url : '';

// =================================================================
// 3. FUNCIONES AUXILIARES
// =================================================================

/**
 * Obtiene el valor del parámetro MIN_ConsultaQR desde la base de datos.
 * @returns {Promise<number|null>} El valor en minutos, o null si no se encuentra.
 */
async function obtenerTimeoutQR() {
    try {
        const parametrosRef = ref(db, 'sgss/catalogos/parametros');
        const q = query(parametrosRef, orderByChild('nombre'), equalTo('MIN_ConsultaQR'));
        const snapshot = await get(q);

        if (snapshot.exists()) {
            const data = snapshot.val();
            const parametroKey = Object.keys(data)[0];
            const parametro = data[parametroKey];
            const timeout = parseInt(parametro.valor, 10);

            if (!isNaN(timeout)) {
                console.log(`[Config] Timeout para Consulta QR obtenido de BD: ${timeout} minutos.`);
                return timeout;
            }
        }
        console.warn('[Config] Parámetro MIN_ConsultaQR no encontrado o no es un número. Se usará el valor por defecto.');
        return null; // Devuelve null para que sessionManager use su valor por defecto.
    } catch (error) {
        console.error("Error al obtener el timeout para Consulta QR:", error);
        return null; // En caso de error, usa el valor por defecto.
    }
}

function obtenerPreferenciasActuales() {
    try {
        const preferenciasGuardadas = localStorage.getItem('interfazPreferencias');
        if (preferenciasGuardadas) {
            return { ...getDefaultPreferences(), ...JSON.parse(preferenciasGuardadas) };
        }
    } catch (error) {
        console.error('Error al cargar preferencias de interfaz desde localStorage:', error);
    }
    return getDefaultPreferences();
}

function getDefaultPreferences() {
    return {
        temaOscuro: false,
        tamanoFuente: 'medium',
        mostrarNotificaciones: true,
        fondoImagenUrl: defaultBackgroundUrl,
        logoTitleContainerColor: 'transparent'
    };
}

function aplicarPreferencias(preferencias) {
    const body = document.body;
    const tituloPrincipalElement = document.getElementById('tituloPrincipal'); 

    if (preferencias.temaOscuro) {
        body.classList.add('tema-oscuro');
    } else {
        body.classList.remove('tema-oscuro');
    }

    body.classList.remove('fuente-small', 'fuente-medium', 'fuente-large');
    body.classList.add(`fuente-${preferencias.tamanoFuente}`);

    if (preferencias.fondoImagenUrl) {
        body.style.backgroundImage = `url('${preferencias.fondoImagenUrl}')`;
        body.style.backgroundSize = 'cover';
        body.style.backgroundRepeat = 'no-repeat';
        body.style.backgroundPosition = 'center center';
        body.style.backgroundAttachment = 'fixed';
    } else {
        body.style.backgroundImage = 'none';
    }

    if (tituloPrincipalElement) {
        tituloPrincipalElement.style.backgroundColor = preferencias.logoTitleContainerColor || 'transparent';
    }
}

/**
 * Busca el ID de un residente en Firebase a partir de su nombre completo.
 * @param {string} nombre - El nombre exacto del residente a buscar.
 * @param {boolean} mostrarError - Si debe mostrar alerta de error al no encontrar.
 * @returns {Promise<string|null>} El ID del residente si se encuentra uno, o null.
 */
async function findResidenteIdPorNombre(nombre, mostrarError = true) {
    if (!nombre) {
        if (mostrarError) mostrarAlerta({ title: 'Dato Faltante', text: 'Por favor, ingrese el nombre del residente.', icon: 'warning' });
        return null;
    }

    const residentesRef = ref(db, 'sgss/residentes');
    const q = query(residentesRef, orderByChild('nombre'), equalTo(nombre));

    try {
        const snapshot = await get(q);
        if (snapshot.exists()) {
            const data = snapshot.val();
            const userIds = Object.keys(data);
            if (userIds.length === 1) {
                return userIds[0]; // Éxito: se encontró un único residente.
            } else {
                if (mostrarError) mostrarAlerta({ title: 'Nombre Duplicado', text: 'Se encontraron varios residentes con el mismo nombre. Por favor, sea más específico o contacte al administrador.', icon: 'warning' });
                return null;
            }
        } else {
            if (mostrarError) mostrarAlerta({ title: 'Residente no Encontrado', text: `No se encontró un residente con el nombre exacto "${nombre}".`, icon: 'error' });
            return null;
        }
    } catch (error) {
        console.error("Error buscando residente por nombre:", error);
        if (mostrarError) mostrarAlerta({ title: 'Error de Búsqueda', text: 'Ocurrió un error al buscar el residente en la base de datos.', icon: 'error' });
        return null;
    }
}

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
    residenteNombreInput.value = ''; 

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
    // Aplicar preferencias de interfaz al cargar el DOM
    aplicarPreferencias(obtenerPreferenciasActuales());

    qrCodeScanner = new Html5Qrcode("reader");

    onAuthStateChanged(auth, async (user) => {
        if (user) {
            // Usuario autenticado (anónimo o no)
            sessionManager.registrarSesionActiva(user.uid);
            
            // Obtener timeout específico para esta página
            const timeoutQR = await obtenerTimeoutQR();

            // Iniciar temporizador de inactividad
            if (timerDisplay) {
                const callbackCierre = () => sessionManager.desloguearUsuario('cierre_por_inactividad');
                // Pasa el timeout personalizado. Si es null, se usará el valor por defecto.
                sessionManager.iniciarTemporizador(timerDisplay.id, callbackCierre, timeoutQR);
                document.addEventListener('mousemove', () => sessionManager.actualizarActividadUsuario(timerDisplay.id, callbackCierre));
                document.addEventListener('keydown', () => sessionManager.actualizarActividadUsuario(timerDisplay.id, callbackCierre));
            }
            
            registrarLog('Guardia', 'SESION_ACTIVA', `Sesión activa para el usuario ${user.uid}.`);

        } else {
            // No hay usuario, intentar iniciar sesión anónima
            signInAnonymously(auth)
                .then(() => {
                    // onAuthStateChanged se volverá a disparar con el nuevo usuario
                    registrarLog('Guardia', 'LOGIN_ANONIMO', 'Iniciando sesión anónima para el guardia.');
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
        sessionManager.manejarSesionCerrada(); 
    });

    // 6.1 Escáner de Código QR (html5-qrcode)
    const onScanSuccess = (decodedText) => {
        qrCodeScanner.stop().then(async () => {
            // ⭐️ Nuevo: Lógica para separar ResidentID y QRID ⭐️
            const residenteNombreInput = document.getElementById('residenteNombreInput');
            const parts = decodedText.split('|');
            let qrIdValue = decodedText;
            let residenteIdValue = '';

            if (parts.length === 2) {
                residenteIdValue = parts[0];
                qrIdValue = parts[1];
                residenteNombreInput.value = residenteIdValue;
            } else if (parts.length === 1 && residenteNombreInput.value.trim()) {
                // Si el QR solo trae el QRID, usamos el residenteID ya tecleado.
                const inputValue = residenteNombreInput.value.trim();
                // Intentar resolver como nombre primero (sin alerta)
                residenteIdValue = await findResidenteIdPorNombre(inputValue, false);
                // Si no es nombre, usar como ID
                if (!residenteIdValue) {
                    residenteIdValue = inputValue;
                }
            }

            qrInput.value = qrIdValue;
            
            // ⭐️ Llamada CORREGIDA ⭐️
            consultarVisita(qrIdValue, residenteIdValue);
        }).catch(err => {
             console.error("Error al detener el escáner:", err);
             // Fallback simple en caso de error de scanner
             const parts = decodedText.split('|');
             let qrIdValue = decodedText;
             let residenteIdValue = '';
             if (parts.length === 2) {
                residenteIdValue = parts[0];
                qrIdValue = parts[1];
             }
             qrInput.value = decodedText;
             consultarVisita(qrIdValue, residenteIdValue || document.getElementById('residenteNombreInput').value.trim());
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

    // 6.2 Listeners para la consulta manual
    const handleManualSearch = async () => {
        const qrIdValue = qrInput.value.trim();
        const residenteNombreValue = residenteNombreInput.value.trim();

        if (!qrIdValue || !residenteNombreValue) {
            mostrarAlerta({ title: 'Datos Incompletos', text: 'Por favor, ingrese el nombre del residente y el ID del QR.', icon: 'warning' });
            return;
        }

        if (auth.currentUser) {
            Swal.fire({
                title: 'Buscando...',
                text: `Procesando datos para "${residenteNombreValue}"`,
                allowOutsideClick: false,
                didOpen: () => { Swal.showLoading(); }
            });

            // 1. Intentar buscar por Nombre
            let residenteId = await findResidenteIdPorNombre(residenteNombreValue, false);

            // 2. Si no se encuentra por nombre, verificar si es un ID válido
            if (!residenteId) {
                 try {
                     const potentialIdRef = ref(db, `sgss/residentes/${residenteNombreValue}`);
                     const snapshot = await get(potentialIdRef);
                     if (snapshot.exists()) {
                         residenteId = residenteNombreValue;
                     }
                 } catch (e) {
                     console.error("Error verificando ID directo:", e);
                 }
            }

            Swal.close();

            if (residenteId) {
                consultarVisita(qrIdValue, residenteId);
            } else {
                mostrarAlerta({ title: 'Residente no Encontrado', text: `No se encontró un residente con el nombre o ID "${residenteNombreValue}".`, icon: 'error' });
            }
        } else {
            mostrarAlerta({ title: 'Preparando Sistema', text: 'Por favor, espere un momento mientras se completa la autenticación de seguridad y se inicializa el escáner.', icon: 'info', timer: 1500 });
        }
    };

    consultarBtn.addEventListener('click', handleManualSearch);

    // Permitir consulta al presionar Enter en cualquiera de los inputs
    qrInput.addEventListener('keypress', (e) => {
        if (e.key === 'Enter') {
            handleManualSearch();
        }
    });

    residenteNombreInput.addEventListener('keypress', (e) => {
        if (e.key === 'Enter') {
            handleManualSearch();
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