import { initializeFirebase } from './sConfig.js';
import { getAuth, signOut } from 'https://www.gstatic.com/firebasejs/9.23.0/firebase-auth.js';
import { getDatabase, ref, get, set, remove, onValue } from 'https://www.gstatic.com/firebasejs/9.23.0/firebase-database.js';
import { getFunctions, httpsCallable } from 'https://www.gstatic.com/firebasejs/9.23.0/firebase-functions.js';

// Inicialización de Firebase (asegúrate de que esta configuración sea correcta)
const { database, auth } = initializeFirebase();
const functions = getFunctions();
const revocarSesiones = httpsCallable(functions, 'revocarSesiones');

// Variables de estado de la sesión
let ultimaActividadTimestamp = Date.now();
let temporizadorInactividad;
let alertaInactividadMostrada = false;
let alertaCierreSesionMostrada = false; 

// Constantes de tiempo
const tiempoInactividadInicial = 600000; // 10 minutos
const tiempoParaAlerta = 60000; // 1 minuto antes de expirar

// Funciones de Lógica de Sesión
function obtenerIdSesion() {
    return localStorage.getItem('sesionId') || (localStorage.setItem('sesionId', Math.random().toString(36).substring(2, 15)), localStorage.getItem('sesionId'));
}

async function desloguearUsuario() {
    const { currentUser } = auth;
    if (currentUser) {
        const sesionId = localStorage.getItem('sesionId');
        if (sesionId) {
            await remove(ref(database, `sesiones/${sesionId}`));
            localStorage.removeItem('sesionId');
        }
        await auth.signOut();
    }
}

async function manejarSesionCerrada() {
    if (alertaCierreSesionMostrada) return;
    alertaCierreSesionMostrada = true;

    if (typeof Swal !== 'undefined') {
        await Swal.fire({
            title: 'Sesión Terminada',
            text: 'Tu sesión ha expirado o ha sido cerrada en otro dispositivo.',
            icon: 'info',
            confirmButtonText: 'Aceptar',
            allowOutsideClick: false,
            allowEscapeKey: false
        });
    }
    try {
        // Esto invalida la credencial de autenticación en el navegador.
        await signOut(auth); 
        console.log("Firebase: Sesión cerrada exitosamente.");
    } catch (error) {
        console.error("Error al cerrar la sesión de Firebase:", error);
    }
    localStorage.removeItem('datosUsuario');
    localStorage.removeItem('interfazPreferencias');
    localStorage.removeItem('lastActivity');
    localStorage.removeItem('sesionId');

    window.location.href = '/index.html';
}

// Funciones de Lógica de Inactividad
function actualizarActividadUsuario() {
    ultimaActividadTimestamp = Date.now();
}

function iniciarTemporizador(timerValueElementId, desloguearCallback) {
    clearInterval(temporizadorInactividad);
    ultimaActividadTimestamp = Date.now();
    alertaInactividadMostrada = false;

    const timerElement = document.getElementById(timerValueElementId);

    function actualizarTemporizador() {
        const tiempoTranscurrido = Date.now() - ultimaActividadTimestamp;
        const tiempoRestante = Math.max(0, tiempoInactividadInicial - tiempoTranscurrido);
        const minutos = Math.floor(tiempoRestante / 60000);
        const segundos = Math.floor((tiempoRestante % 60000) / 1000);
        const segundosConCero = segundos < 10 ? `0${segundos}` : segundos;

        if (timerElement) {
            timerElement.textContent = `${minutos}:${segundosConCero}`;
        }

        if (tiempoRestante <= tiempoParaAlerta && tiempoRestante > 0 && !alertaInactividadMostrada) {
            mostrarAlertaExtension(
                () => extenderSesion(timerValueElementId, desloguearCallback),
                desloguearCallback
            );
            alertaInactividadMostrada = true;
        } else if (tiempoRestante <= 0) {
            clearInterval(temporizadorInactividad);
            desloguearCallback();
        }
    }
    temporizadorInactividad = setInterval(actualizarTemporizador, 1000);
    actualizarTemporizador();
}

function mostrarAlertaExtension(extenderCallback, desloguearCallback) {
    if (typeof Swal !== 'undefined') {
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
            if (result.isConfirmed) {
                extenderCallback();
            } else {
                desloguearCallback();
            }
        });
    }
}

function extenderSesion(timerValueElementId, desloguearCallback) {
    console.log("Sesión extendida por 10 minutos.");
    ultimaActividadTimestamp = Date.now();
    alertaInactividadMostrada = false;
    iniciarTemporizador(timerValueElementId, desloguearCallback);
}

// --- Exports ---
export {
    obtenerIdSesion,
    iniciarTemporizador,
    extenderSesion,
    desloguearUsuario,
    manejarSesionCerrada,
    actualizarActividadUsuario,
    revocarSesiones // Exporta la función de Cloud Function
};