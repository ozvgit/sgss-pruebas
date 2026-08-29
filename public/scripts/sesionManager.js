import { initializeFirebase } from './sConfig.js';
import { signOut } from 'https://www.gstatic.com/firebasejs/9.23.0/firebase-auth.js';
// --- CAMBIO INICIO: Se agregó 'get' a los imports ---
import { getDatabase, ref, remove, onValue, set, onDisconnect, get } from 'https://www.gstatic.com/firebasejs/9.23.0/firebase-database.js';
// --- CAMBIO FIN ---
import { getFunctions, httpsCallable } from 'https://www.gstatic.com/firebasejs/9.23.0/firebase-functions.js';
import { SessionSync } from './sessionSync.js';
// Asumimos que 'mostrarAlerta' y 'Swal' están disponibles globalmente o importados en sMenu.js

// Inicialización de Firebase (asegúrate de que esta configuración sea correcta)
const { database, auth } = initializeFirebase();
const functions = getFunctions();
const revocarSesiones = httpsCallable(functions, 'revocarSesiones');

// Variables de estado de la sesión
let ultimaActividadTimestamp = Date.now();
let temporizadorInactividad;
let alertaInactividadMostrada = false; // Específico para el timer de inactividad
let sesionCerrada = false; // Flag para evitar múltiples alertas de cierre
let sesionListenerUnsubscribe = null; // Para desvincular el listener de RTDB
let isTabVisible = true; // Flag para controlar la visibilidad de la pestaña
let ultimoTimeoutConfigurado = null; // Almacena el último timeout configurado para la página actual
let sesionBloqueada = false; // 🚩 Bandera para bloquear funcionalidad en pestañas duplicadas
// Constantes de tiempo
const MINUTOS_INACTIVIDAD = 5;
const tiempoParaAlerta = 1 * 60 * 1000; // 1 minuto antes de expirar

// ===============================================================
// FUNCIONES DE CONTROL DE SESIÓN
// ===============================================================

/**
 * Genera un ID de sesión único para esta pestaña/carga de página y lo guarda.
 * Esto es crucial para que cada nueva carga de página se identifique como una sesión nueva.
 */
export function obtenerIdSesion() { // 🚩 Lo exportamos para poder espiarlo en las pruebas
    // ✅ CORRECCIÓN: Usar sessionStorage para que cada pestaña tenga su propio ID.
    let sesionId = sessionStorage.getItem('sesionId');
    console.log(`[DIAG] obtenerIdSesion: Buscando en sessionStorage. Encontrado: ${sesionId}`);
    if (!sesionId) {
        // En un entorno de prueba, Jest puede no tener `crypto`. Usamos Math.random como fallback.
        sesionId = (typeof window !== 'undefined' && window.crypto && window.crypto.randomUUID)
            ? window.crypto.randomUUID()
            : Math.random().toString(36).substring(2, 15);
        sessionStorage.setItem('sesionId', sesionId);
        console.log(`[DIAG] obtenerIdSesion: No se encontró ID. Generando uno nuevo: ${sesionId}`);
    }
    return sesionId;
}

/**
 * Genera un ID único para la instancia del navegador y lo guarda en localStorage.
 * Este ID será compartido por todas las pestañas del mismo navegador.
 */
export function obtenerIdNavegador() {
    let browserId = localStorage.getItem('browserId');
    console.log(`[DIAG] obtenerIdNavegador: Buscando ID de navegador en localStorage.`);
    if (!browserId) {
        browserId = (typeof window !== 'undefined' && window.crypto && window.crypto.randomUUID)
            ? window.crypto.randomUUID()
            : `browser-${Math.random().toString(36).substring(2, 9)}`;
        localStorage.setItem('browserId', browserId);
        console.log(`[DIAG] obtenerIdNavegador: No se encontró. Generando y guardando nuevo ID de navegador: ${browserId}`);
    } else {
        console.log(`[DIAG] obtenerIdNavegador: Encontrado ID de navegador existente: ${browserId}`);
    }
    return browserId;
}


export async function registrarSesionActiva(uid) {
    // Llamamos a la función a través del objeto exportado para que jest.spyOn pueda interceptarla.
    console.log(`[DIAG] registrarSesionActiva: Iniciando para UID: ${uid}`);
    const miSesionId = sessionManager.obtenerIdSesion(); 
    const miBrowserId = sessionManager.obtenerIdNavegador();
    
    // ✅ CLAVE CORRECTA: Usa el UID del usuario como la clave en RTDB.
    const sesionRef = ref(database, `sesiones/${uid}`);

    // --- CAMBIO INICIO: Opción A (Bloqueo de Pestaña Duplicada) ---
    // Verificamos si ya existe una sesión activa en este mismo navegador antes de sobrescribirla.
    try {
        const snapshot = await get(sesionRef);
        const sesionExistente = snapshot.val();

        // Si existe una sesión, es del mismo navegador, pero el ID de sesión es diferente (otra pestaña)
        if (sesionExistente && sesionExistente.browserId === miBrowserId && sesionExistente.sesionId !== miSesionId) {
            // Verificamos si la otra pestaña está realmente viva usando SessionSync
            const isTabAlive = await SessionSync.check(false);

            if (isTabAlive) {
                console.warn(`[SEGURIDAD] Bloqueando pestaña duplicada. Sesión activa: ${sesionExistente.sesionId}`);
                sesionBloqueada = true; // 🔒 Activamos el bloqueo
                
                if (typeof Swal !== 'undefined') {
                    await Swal.fire({
                        title: 'Sesión ya abierta',
                        text: 'Ya tienes la aplicación abierta en otra pestaña. Por favor, úsala o ciérrala para continuar aquí.',
                        icon: 'warning',
                        allowOutsideClick: false,
                        allowEscapeKey: false,
                        showConfirmButton: false // Bloqueo total, sin botón de cerrar
                    });
                } else {
                    alert('Ya tienes una sesión abierta en otra pestaña.');
                }
                return; // 🛑 DETENER EJECUCIÓN: No registramos esta sesión ni iniciamos listeners.
            } else {
                console.log("[SEGURIDAD] Sesión en DB parece estancada (sin respuesta de pestaña). Asumiendo control.");
            }
        }
    } catch (error) {
        console.error("Error verificando sesión duplicada:", error);
    }
    // --- CAMBIO FIN ---

    // Desconecta cualquier listener anterior para evitar duplicados
    if (sesionListenerUnsubscribe) {
        sesionListenerUnsubscribe();
        console.log("[DIAG] registrarSesionActiva: Listener de sesión anterior desvinculado.");
    }
    
    // Inicializamos SessionSync para que esta pestaña responda a futuras verificaciones
    SessionSync.init(true);

    // 1. Escribimos PRIMERO para tomar control de la sesión en la BD.
    // Esto asegura que cuando empecemos a monitorear, veamos NUESTRA sesión y no la anterior.
    const sesionData = { sesionId: miSesionId, browserId: miBrowserId};
    console.log(`[DIAG] registrarSesionActiva: Escribiendo en DB (sesiones/${uid}) el objeto:`, sesionData);
    await set(sesionRef, sesionData);

    // 2. Configuramos la limpieza automática en caso de cierre abrupto.
    console.log(`[DIAG] registrarSesionActiva: Configurando onDisconnect para la sesión.`);
    onDisconnect(sesionRef).set(null);

    // 3. Empezamos a monitorear cambios (ej. si otro dispositivo nos saca).
    sesionListenerUnsubscribe = monitorearSesion(sesionRef, miSesionId, miBrowserId, desloguearUsuario);
}

export async function desloguearUsuario(motivo = 'cierre_manual') {
    // 🔒 Si la sesión está bloqueada (es duplicada), no hacemos nada.
    // Esto evita que esta pestaña borre la sesión válida de la base de datos.
    if (sesionBloqueada) return;

    if (sesionCerrada) {
        console.log(`[DEBUG] Intento de deslogueo múltiple bloqueado. Motivo: ${motivo}`);
        return;
    }

    sesionCerrada = true; 

    console.log(`[LOG] Iniciando cierre de sesión. Motivo: ${motivo}`);

    // 1. Detener todos los temporizadores y listeners.
    clearInterval(temporizadorInactividad);
    if (sesionListenerUnsubscribe) {
        sesionListenerUnsubscribe();
        sesionListenerUnsubscribe = null;
        console.log("[LOG] Listener de sesión en tiempo real detenido.");
    }
    
    const uid = auth.currentUser?.uid; // Obtenemos el UID del usuario actual.

    try {
        console.log(`[LOG0] UID a procesar para cierre: ${uid}`);
        // ✅ CORRECCIÓN: La referencia debe apuntar al UID del usuario.
        const userSesionRef = uid ? ref(database, `sesiones/${uid}`) : null;

        // 2. Eliminar el nodo de la base de datos ANTES de hacer signOut
        // para cumplir con las reglas de seguridad (".write": "auth != null").
        // Esta lógica se aplica a cualquier cierre iniciado por esta pestaña.
        // ✅ CORRECCIÓN: Solo eliminar el nodo de la BD si esta pestaña es la que está "cerrando su propia sesión"
        // (manual o inactividad), no si otra sesión ha tomado el control.
        if (motivo === 'cierre_manual' || motivo === 'cierre_por_inactividad') {
            const miSesionId = sessionManager.obtenerIdSesion(); // <-- CORRECCIÓN: Obtener el ID de sesión aquí.
            console.log(`[LOG] Esta pestaña (${miSesionId}) está cerrando su propia sesión. Eliminando registro de BD.`);
            if (userSesionRef) { // Solo intentamos borrar si tenemos una referencia válida.
                onDisconnect(userSesionRef).cancel();
                console.log(`[LOG] Operación onDisconnect cancelada. Motivo: ${motivo}`);

                console.log(`[LOG] Procediendo a eliminar el nodo de sesión en BD para UID: ${uid}`);
                await remove(userSesionRef); // Usamos remove() que es equivalente a set(null)
                console.log("[SUCCESS] Nodo de sesión eliminado de la BD exitosamente.");
            } else {
                // Esto puede ocurrir si el usuario ya se desautenticó antes de que se llamara a desloguearUsuario
                // o si el UID no estaba disponible por alguna razón.
                console.warn("[WARN] El usuario ya no está autenticado. No se puede eliminar el nodo de sesión de la BD.");
            }
        } else {
            // ✅ SOLUCIÓN: Si el cierre es forzado por otra pestaña, cancelamos nuestro onDisconnect
            // para no borrar la sesión del nuevo líder.
            if (userSesionRef) {
                onDisconnect(userSesionRef).cancel();
                console.log(`[LOG] Cierre forzado (${motivo}). Operación onDisconnect cancelada para no afectar a la nueva sesión.`);
            }
        }

        // 3. Ahora que la BD está limpia (o el onDisconnect cancelado), cerramos la sesión de autenticación.
        await signOut(auth);
        console.log("[LOG] Sesión de Firebase Auth cerrada (signOut).");

        // 4. Dispara un trigger para que OTRAS PESTAÑAS (en el mismo navegador) cierren sesión,
        //    SOLO si el cierre fue manual o por inactividad.
        if (motivo === 'cierre_manual' || motivo === 'cierre_por_inactividad') {
            localStorage.setItem('sesionLogoutTrigger', Date.now().toString());
            console.log("[LOG] Trigger de cierre para otras pestañas activado.");
        }

    } catch (error) {
        console.error("[ERROR] Fallo durante el proceso de deslogueo (Auth/DB):", error);
    } finally {
        // 5. Llama a la función de limpieza final (limpia localStorage, redirecciona, etc.).
        console.log("[LOG] Ejecutando limpieza final y redirección.");
        await manejarSesionCerrada(motivo);
    }
}
/**
 * Escucha cambios en el nodo de sesión del usuario en RTDB.
 * Si el ID de sesión cambia, significa que otro dispositivo/pestaña ha iniciado sesión.
 * @param {DatabaseReference} sesionRef - Referencia al nodo de sesión del usuario.
 * @param {string} miSesionId - El ID de la sesión actual.
 * @param {string} miBrowserId - El ID del navegador actual.
 * @param {function} desloguearCallback - La función a llamar para cerrar la sesión.
 */
export function monitorearSesion(sesionRef, miSesionId, miBrowserId, desloguearCallback) {
    console.log(`[DIAG] monitorearSesion: Iniciando listener para mi ID de sesión: ${miSesionId} y navegador: ${miBrowserId}`);
    const unsubscribe = onValue(sesionRef, (snapshot) => {
        const sesionActiva = snapshot.val();
        console.log(`[DIAG] monitorearSesion: Evento de DB recibido. Valor en DB:`, sesionActiva);
        
        if (sesionCerrada) return;

        // Si no hay sesión activa en la BD, o si el ID de sesión en la BD no es el de esta pestaña.
        if (!sesionActiva || sesionActiva.sesionId !== miSesionId) {
            // Ahora verificamos la causa.
            // Si la sesión activa en la BD tiene el MISMO ID de navegador que esta pestaña,
            // significa que otra pestaña en este mismo navegador acaba de tomar el control.
            if (sesionActiva && sesionActiva.browserId === miBrowserId) {
                console.warn(`[SEGURIDAD] Pestaña ${miSesionId} detecta que la pestaña líder ahora es ${sesionActiva.sesionId} (mismo navegador). Cerrando esta sesión.`);
                desloguearCallback('sesion_duplicada_navegador');
            } else {
                // Si el browserId es diferente (o no hay sesión), es un dispositivo/navegador distinto.
                console.warn("[SEGURIDAD] Detectada nueva sesión en OTRO NAVEGADOR/DISPOSITIVO o sesión eliminada. Cerrando esta pestaña.");
                desloguearCallback('nueva_sesion');
            }
        }
    });
    return unsubscribe; // Devolvemos la función para poder desvincular el listener.
}

    
export async function manejarSesionCerrada(motivo = 'desconocido') {
    localStorage.removeItem('datosUsuario');
    localStorage.removeItem('interfazPreferencias');
    localStorage.removeItem('lastActivity');
    localStorage.removeItem('sesionId');
    localStorage.removeItem('browserId'); // Limpiamos también el ID del navegador
    localStorage.removeItem('usuarioRol');
    // No removemos 'sesionLogoutTrigger' aquí para asegurar que otras pestañas lo lean.
    // Se limpiará naturalmente en el próximo inicio de sesión.

    // Mostrar alerta final antes de redirigir
    let titulo = 'Sesión Terminada';
    let texto = 'Tu sesión ha sido cerrada.';
    if (motivo === 'cierre_por_inactividad') {
        texto = 'Tu sesión ha expirado por inactividad.';
    } else if (motivo === 'nueva_sesion') {
        titulo = 'Sesión Duplicada';
        texto = 'Se ha iniciado una nueva sesión en otro dispositivo o pestaña. Esta sesión ha sido cerrada.';
    } else if (motivo === 'sesion_duplicada_navegador') {
        titulo = 'Sesión Transferida';
        texto = 'Has abierto la aplicación en una nueva pestaña. Tu sesión continuará allí.';
    }

    // Evitamos mostrar la alerta si es un cierre forzado por otra pestaña para no tener popups duplicados.
    if (typeof Swal !== 'undefined' && motivo !== 'cierre_forzado_otra_pestaña') {
        await Swal.fire({ title: titulo, text: texto, icon: 'info', confirmButtonText: 'Aceptar' });
    }
    
    // Redirigir con un parámetro para forzar el estado de logout en la página de destino.
    window.location.href = '/index.html?logout=true';
}

/**
 * Escucha los cambios de localStorage para detectar inicios/cierres de sesión en otras pestañas.
 * Esta función debe llamarse una vez al cargar sMenu.js.
 */
export function setupTabMonitoring(logoutCallback) {
    window.addEventListener('storage', (event) => {
        // Detectar si otra pestaña ha forzado el cierre de sesión (Logout Trigger)
        if (event.key === 'sesionLogoutTrigger' && event.newValue) {
            console.log(`[DIAG] setupTabMonitoring: Detectado evento 'storage' para la clave 'sesionLogoutTrigger'.`);
            console.log("Detectado: Cierre de sesión forzado por otra pestaña. Cerrando esta sesión.");
            // Llamamos directamente a desloguearUsuario para asegurar una limpieza completa.
            logoutCallback('cierre_forzado_otra_pestaña');
        }
    });
}

/**
 * Configura listeners para detectar si la pestaña está visible o no.
 * Pausa y reanuda el temporizador de inactividad para evitar cierres inesperados
 * cuando el navegador está en segundo plano.
 */
export function setupVisibilityChange(timerId, desloguearCallback) {
    if (sesionBloqueada) return; // 🔒 No monitorear visibilidad si está bloqueada

    document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') {
            isTabVisible = true;
            // Al volver a ser visible, reinicia el temporizador.
            // Este se encargará de recalcular el tiempo restante y cerrar la sesión si es necesario.
            iniciarTemporizador(timerId, desloguearCallback, ultimoTimeoutConfigurado);
        } else {
            isTabVisible = false;
            console.log("Pestaña oculta, pausando temporizador de inactividad.");
            clearInterval(temporizadorInactividad); // Pausamos para evitar que la alerta aparezca en segundo plano.
        }
    });
}


// ===============================================================
// FUNCIONES DE INACTIVIDAD
// ===============================================================

/**
 * Función central para manejar la actividad del usuario.
 * Solo actualiza la marca de tiempo de la última actividad.
 */
export function actualizarActividadUsuario(timerId, desloguearCallback) {
    if (sesionBloqueada) return; // 🔒 No actualizar actividad si está bloqueada
    if (!isTabVisible) return;

    ultimaActividadTimestamp = Date.now(); 
    if (alertaInactividadMostrada) {
        Swal.close();
        // Reinicia el temporizador usando el último timeout configurado
        iniciarTemporizador(timerId, desloguearCallback, ultimoTimeoutConfigurado);
    }
}

export function iniciarTemporizador(timerValueElementId, desloguearCallback, customTimeoutMinutes = null) {
    if (sesionBloqueada) return; // 🔒 No iniciar temporizadores si está bloqueada

    // No reiniciamos el timestamp aquí, solo al inicio real de la sesión o con actividad.
    alertaInactividadMostrada = false;
    clearInterval(temporizadorInactividad); // Limpiar cualquier temporizador anterior

    // Almacena el timeout para que otras funciones del módulo puedan usarlo (ej. visibilityChange)
    ultimoTimeoutConfigurado = customTimeoutMinutes;

    const minutosDeInactividad = customTimeoutMinutes !== null && !isNaN(customTimeoutMinutes) ? customTimeoutMinutes : MINUTOS_INACTIVIDAD;
    const tiempoInactividadTotal = minutosDeInactividad * 60 * 1000;
    console.log(`[SessionManager] Temporizador iniciado con ${minutosDeInactividad} minutos.`);

    const timerElement = document.getElementById(timerValueElementId);

    function actualizarTemporizador() {
        const tiempoTranscurrido = Date.now() - ultimaActividadTimestamp;
        const tiempoRestante = Math.max(0, tiempoInactividadTotal - tiempoTranscurrido);
        const minutos = Math.floor(tiempoRestante / 60000);
        const segundos = Math.floor((tiempoRestante % 60000) / 1000);
        const segundosConCero = segundos < 10 ? `0${segundos}` : segundos;

        if (timerElement) {
            timerElement.textContent = `${minutos}:${segundosConCero}`;
        }

        // Solo mostramos la alerta si la pestaña está visible
        if (isTabVisible && tiempoRestante <= tiempoParaAlerta && tiempoRestante > 0 && !alertaInactividadMostrada) {
            alertaInactividadMostrada = true;
            const extenderCallback = () => extenderSesion(timerValueElementId, desloguearCallback);
            mostrarAlertaExtension( // La alerta tiene su propio timer, el principal sigue corriendo.
                extenderCallback,
                desloguearCallback
            );
        } else if (tiempoRestante <= 0 && !sesionCerrada) {
            // Este es ahora el ÚNICO punto que puede cerrar la sesión por inactividad.
            clearInterval(temporizadorInactividad);
            console.log("Tiempo de inactividad agotado. Cerrando sesión desde el temporizador principal.");
            desloguearCallback('cierre_por_inactividad');
        }
    }
    temporizadorInactividad = setInterval(actualizarTemporizador, 1000);
    actualizarTemporizador();
}

export function mostrarAlertaExtension(extenderCallback, desloguearCallback) {
        Swal.fire({
            title: '¿Continuar?',
            text: 'Tu sesión está a punto de expirar por inactividad. ¿Deseas continuar?',
            icon: 'warning',
            showCancelButton: true,
            confirmButtonText: 'Sí, continuar',
            cancelButtonText: 'No, salir',
            timer: tiempoParaAlerta,
            timerProgressBar: true,
            allowOutsideClick: false,
            allowEscapeKey: false
        }).then((result) => {
            alertaInactividadMostrada = false; // Reseteamos el flag al cerrar la alerta.
            if (result.isConfirmed) {
                // El usuario hizo clic en "Sí, continuar".
                extenderCallback();
            } else if (result.dismiss === Swal.DismissReason.cancel) {
                // Si el usuario explícitamente hace clic en "No, salir".
                desloguearCallback('cierre_manual');
            }
            // Si el timer de la alerta se agota (result.dismiss === Swal.DismissReason.timer), no hacemos nada.
            // Dejamos que el temporizador principal, que sigue corriendo, se encargue del cierre.
        });    
}

export function extenderSesion(timerValueElementId, desloguearCallback) {
    ultimaActividadTimestamp = Date.now();
    // Reinicia el temporizador usando el último timeout configurado
    iniciarTemporizador(timerValueElementId, desloguearCallback, ultimoTimeoutConfigurado);
}
// --- Objeto Exportado ---
// Agrupamos todas las funciones en un solo objeto para exportar.
// Esto permite que `jest.spyOn` funcione correctamente.
export const sessionManager = {
    obtenerIdSesion,
    obtenerIdNavegador,
    registrarSesionActiva,
    monitorearSesion,
    desloguearUsuario,
    manejarSesionCerrada,
    setupTabMonitoring,
    setupVisibilityChange,
    actualizarActividadUsuario,
    iniciarTemporizador,
    mostrarAlertaExtension,
    extenderSesion
};

// --- Función de Ayuda para Pruebas ---
// Esta función NO se usa en producción. Se exporta para que Jest pueda resetear el estado del módulo.
export function _resetModuleState() {
    ultimaActividadTimestamp = Date.now();
    clearInterval(temporizadorInactividad);
    temporizadorInactividad = undefined;
    alertaInactividadMostrada = false;
    sesionCerrada = false;
    if (sesionListenerUnsubscribe) sesionListenerUnsubscribe();
    sesionListenerUnsubscribe = null;
    isTabVisible = true;    
    ultimoTimeoutConfigurado = null;
}
