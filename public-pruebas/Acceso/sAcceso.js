// sAcceso.js - v2.16 (Single Session Integration.)

// =================================================================================
// IMPORTS
// =================================================================================
import { initializeApp, getApps, getApp, deleteApp } from "https://www.gstatic.com/firebasejs/9.23.0/firebase-app.js";
import { getDatabase, ref, get, remove, update, set } from "https://www.gstatic.com/firebasejs/9.23.0/firebase-database.js";
import { 
    getAuth, 
    signInWithEmailAndPassword, 
    signInWithCustomToken,
    signOut, 
    onAuthStateChanged, 
    setPersistence,
    browserLocalPersistence,
    sendPasswordResetEmail
} from "https://www.gstatic.com/firebasejs/9.23.0/firebase-auth.js";

// Asegúrate de que esta ruta sea correcta y que sConfig.js exporte 'app', 'auth', y 'database'
import { initializeFirebase } from '../scripts/sConfig.js'; 
import { mostrarAlerta, cerrarAlerta } from '../scripts/sUtils.js';
import { registrarLog } from '../scripts/slogManager.js';
import { desloguearUsuario, obtenerIdSesion, registrarSesionActiva } from '../scripts/sesionManager.js';
import { getFunctions, httpsCallable } from "https://www.gstatic.com/firebasejs/9.23.0/firebase-functions.js";
import { SessionSync } from '../scripts/sessionSync.js';
//import { NetworkMonitor } from '../scripts/networkMonitor.js';

// =================================================================================
// VARIABLES DE ÁMBITO GLOBAL/MÓDULO
// =================================================================================
let auth, database;
let _app = null; // Instancia de la app de Firebase a nivel de módulo

let ESTATUS_MAP = {}; // Mapa para cachear los estatus


// =================================================================================
// FUNCIONES DE UTILIDAD
// =================================================================================

function getFirebaseAppAndServices() {
   if (!_app) {
        const firebaseServices = initializeFirebase();
        _app = firebaseServices.app;
        auth = firebaseServices.auth;
        database = firebaseServices.database;
        
        const functionsInstance = getFunctions(_app, "us-central1"); 
        
        console.log("%cFirebase app and core services (Auth, Database, Functions) initialized.", "color: #32CD32; font-weight: bold;");

        return {
            auth: auth,
            database: database,
            functions: getFunctions(_app, "us-central1") 
        };
    }
    
    return {
        auth: auth,
        database: database,
        functions: getFunctions(_app)
    };
}

async function loadEstatusMap() {
    if (Object.keys(ESTATUS_MAP).length > 0) return; // No recargar si ya está lleno
    try {
        const estatusRef = ref(database, 'sgss/catalogos/estatus');
        const snapshot = await get(estatusRef);
        if (snapshot.exists()) {
            const data = snapshot.val();
            for (const id in data) {
                ESTATUS_MAP[id] = data[id].descripcion.toLowerCase();
            }
            console.log("Mapa de estatus cargado:", ESTATUS_MAP);
        }
    } catch (error) {
        console.error("Error al cargar el mapa de estatus:", error);
        // No bloqueamos el login, pero sí advertimos.
    }
}

async function logout() {
    console.log("Iniciando cierre de sesión forzado desde sAcceso.js...");
    
    // Asume que desloguearUsuario() limpia la sesión en la base de datos
    await desloguearUsuario('cierre_manual_login_page').catch(err => {
        console.warn("Error al desloguear de la DB/Server, continuando con Firebase Auth:", err);
    });

    // 🛑 1. CIERRE DE SESIÓN DE FIREBASE AUTH
    if (auth) {
        await signOut(auth).catch(err => console.error("Error al cerrar sesión de Firebase:", err));
    }

    // 🛑 2. LIMPIEZA DE ALMACENAMIENTO (CKEY: donde Firebase guarda la persistencia)
    localStorage.clear(); 
    sessionStorage.clear();

    // 🛑 3. REDIRECCIÓN CON EL FLAG DE LIMPIEZA
    // Esto fuerza la recarga de index.html con el parámetro que activará la limpieza final.
    window.location.href = './index.html?logout=true'; 
}

function redirectToMenu() {
    window.location.href = '../menu/menu.html'; 
}

async function requestPasswordReset(email) {
    if (!auth) {
        console.error("Firebase Auth no está inicializado.");
        mostrarAlerta({
            text: 'Error interno: El sistema de autenticación no está listo.',
            icon: 'error',
            title: 'Error del Sistema'
        });  
      return;
    }

    if (!email) {
        mostrarAlerta({
            text: 'Por favor, introduce tu correo electrónico para restablecer la contraseña.',
            icon: 'warning',
            title: 'Correo Requerido'
        });        
        return;
    }

    const emailTrimmed = email.trim();
    try {
        await sendPasswordResetEmail(auth, emailTrimmed);
        mostrarAlerta({
            text: `Se ha enviado un correo de restablecimiento de contraseña a ${emailTrimmed}. Por favor, revisa tu bandeja de entrada (y spam). Si no recibes el correo, verifica que la dirección esté registrada.`,
            icon: 'success',
            title: 'Correo Enviado',
            showConfirmButton: true,
            showCancelButton: false,
            confirmButtonText: 'Entendido'
        });
        console.log("Correo de restablecimiento enviado a:", email);
    } catch (error) {
        console.error("Error al enviar correo de restablecimiento:", error.code, error.message);
        let errorMessage = 'Ocurrió un error al intentar restablecer tu contraseña. Por favor, inténtalo de nuevo.';

        switch (error.code) {
            case 'auth/invalid-email':
                errorMessage = 'El formato del correo electrónico es inválido.';
                break;
            case 'auth/user-not-found':
                errorMessage = 'No se encontró una cuenta con ese correo electrónico.';
                break;
            case 'auth/missing-email':
                errorMessage = 'Por favor, introduce un correo electrónico.';
                break;
            case 'auth/network-request-failed':
                errorMessage = 'Problema de conexión a la red. Por favor, verifica tu internet.';
                break;
            default:
                errorMessage = `Error: ${error.message}`;
                break;
        }
            mostrarAlerta({
                text: errorMessage,
                icon: 'error',
                title: 'Error al Restablecer Contraseña',
                showConfirmButton: true,
                showCancelButton: false,
                confirmButtonText: 'OK',
                customClass: { popup: 'mi-alerta-fondo-rojo' }
            });
    }
}

document.addEventListener('DOMContentLoaded', async function() {
    // 1. Inicialización de Servicios
    const services = getFirebaseAppAndServices(); 
    const functionsInstance = services.functions; 
    const auth = services.auth;
    const database = services.database; 

    // --- Selectores de elementos del DOM ---
    const loginForm = document.getElementById('loginForm');
    const loginEmailInput = document.getElementById('email');
    const loginPasswordInput = document.getElementById('password');
    const loginErrorElement = document.getElementById('login-error');
    const loginContainer = document.getElementById('loginContainer'); 
    const appContent = document.getElementById('appContent');        
    const logoutButtonElement = document.getElementById('logoutButton'); 
    const forgotPasswordLink = document.getElementById('enlaceOlvidoContrasena');
    const togglePassword = document.getElementById('togglePassword');
    const passwordInput = document.getElementById('password');
    const verificationCheck = document.getElementById('verificationCheck');
    const openPopupBtn = document.getElementById('openVerificationPopup');
    let isVerified = false; 

const urlParams = new URLSearchParams(window.location.search);
    if (urlParams.has('logout')) {
        console.log("Logout detectado en URL. Ejecutando limpieza y recarga forzada...");
        
        // 1. Limpieza de sesión de Firebase
        await signOut(auth).catch(err => console.warn("Error en signOut forzado:", err));

        // 2. Limpieza de Almacenamiento Local (por si acaso)
        localStorage.clear();
        sessionStorage.clear();

        // 3. 🛑 CLAVE: REDIRECCIÓN DURA
        // Esto fuerza al navegador a recargar el index.html sin el parámetro 'logout'.
        // Al recargar, onAuthStateChanged verá que no hay sesión.
        window.location.href = './index.html'; 
        
        // Detiene la ejecución del resto del script DOMContentLoaded en esta carga.
        return; 
    }

    // 🚩 FIX: Detectar si venimos de un logout forzado para evitar el ciclo de re-login.
    //const urlParams = new URLSearchParams(window.location.search);
    //if (urlParams.has('logout')) {
    //    console.log("Logout detectado en URL. Forzando cierre de sesión final...");
        // Forzamos un signOut aquí para limpiar cualquier sesión persistente que onAuthStateChanged podría detectar.
    //    await signOut(auth).catch(err => console.warn("Error menor en signOut forzado:", err));
        // Limpiamos la URL para que una recarga manual no vuelva a ejecutar esto.
    //    window.history.replaceState({}, document.title, "/index.html");
    //}
    // ===============================================================
    // 2. CONFIGURACIÓN INICIAL DE UI Y EVENTOS BÁSICOS
    // ===============================================================

    // Función para limpiar campos
    const limpiarCampos = () => {
        if (loginEmailInput) loginEmailInput.value = '';
        if (loginPasswordInput) loginPasswordInput.value = '';
    };

    limpiarCampos();
    
    // Limpieza retardada múltiple para asegurar que el autocompletado del navegador no rellene los campos
    // Se realizan varios intentos para vencer la persistencia de algunos navegadores (Chrome, Edge)
    [100, 300, 500, 800].forEach(delay => setTimeout(limpiarCampos, delay));

    if (document.activeElement && document.activeElement.tagName === 'INPUT') {
        document.activeElement.blur();
    }
    
    if (loginContainer) loginContainer.style.display = 'block';
    if (appContent) appContent.style.display = 'none';
    if (loginErrorElement) loginErrorElement.style.display = 'none';
    if (logoutButtonElement) logoutButtonElement.style.display = 'none'; 

    if (togglePassword && passwordInput) {
        togglePassword.addEventListener('click', () => {
            if (passwordInput.type === 'password') {
                passwordInput.type = 'text';
                togglePassword.innerHTML = '&#128065;'; 
            } else {
                passwordInput.type = 'password';
                togglePassword.innerHTML = '&#x1F5E8;'; 
            }
        });
    }

    openPopupBtn.addEventListener('click', () => {
        Swal.fire({
            title: 'Aviso de Privacidad',
            html: `
                <!-- 1. Contenedor con scroll que el usuario DEBE desplazar -->
                <div id="pdf-scroll-container" style="height: 40vh; overflow-y: scroll; border: 1px solid #ccc; background: #555; padding: 5px;">
                    <!-- 2. Iframe que contiene el PDF. Es más alto que el contenedor para forzar el scroll. -->
                    <iframe src="../documentos/Aviso_de_Privacidad.pdf" width="100%" height="150%" style="border:none;">
                        <p>Tu navegador no soporta iframes. Por favor, descarga el <a href="../documentos/Aviso_de_Privacidad.pdf">Aviso de Privacidad aquí</a>.</p>
                    </iframe>
                </div>
                <div style="margin-top: 15px;">
                    <input type="checkbox" id="chk-aceptar" disabled>
                     <label for="chk-aceptar" style="color: #333; font-weight: bold;">He leído y acepto el Aviso de Privacidad.</label>
                </div>
            `,
            icon: 'info',
            width: '80%',
            showCancelButton: true,
            confirmButtonText: 'Aceptar y Verificar',
            reverseButtons: true,
            cancelButtonText: 'Cancelar',
            didOpen: () => {
                const container = document.getElementById('pdf-scroll-container');
                const checkbox = document.getElementById('chk-aceptar');
                const confirmBtn = Swal.getConfirmButton();
                
                confirmBtn.disabled = true;

                container.addEventListener('scroll', () => {
                    // Se habilita el checkbox cuando el usuario llega al final del DIV contenedor
                    if (container.scrollTop + container.clientHeight >= container.scrollHeight - 10) { // -10 de tolerancia
                        checkbox.disabled = false;
                    }
                });

                checkbox.addEventListener('change', () => {
                    // El botón de confirmar solo se habilita si el checkbox está marcado
                    confirmBtn.disabled = !checkbox.checked;
                });
            },
            preConfirm: () => {
                const checkbox = document.getElementById('chk-aceptar');
                if (!checkbox.checked) {
                    Swal.showValidationMessage('Debes marcar la casilla para confirmar que has leído el aviso.');
                    return false;
                }
                return true;
            }
        }).then((result) => {
            isVerified = result.isConfirmed;
            if (verificationCheck) verificationCheck.checked = isVerified;
            if (isVerified) {
                Swal.fire('¡Verificado!', 'Puedes proceder a Iniciar Sesión.', 'success');
            }
        });
    });
    
    if (forgotPasswordLink) {
        forgotPasswordLink.addEventListener('click', async (event) => {
            event.preventDefault(); 
            const { value: email } = await Swal.fire({
                title: 'Restablecer Contraseña',
                input: 'email',
                inputLabel: 'Ingresa tu correo electrónico',
                inputPlaceholder: 'tu-correo@ejemplo.com',
                showCancelButton: true,
                confirmButtonText: 'Enviar',
                cancelButtonText: 'Cancelar',
                inputValidator: (value) => {
                    if (!value) return 'Necesitas ingresar un correo electrónico!';
                    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) return 'Por favor, ingresa un correo electrónico válido.';
                }
            });

            if (email) {
                await requestPasswordReset(email);
            }
        });
    }

    // ===============================================================
    // 3. 🔑 MANEJADOR DE ENVÍO DEL FORMULARIO DE LOGIN (2FA) 🔑
    // ===============================================================
    if (loginForm) {
        loginForm.addEventListener('submit', async function(event) {
            event.preventDefault(); 

            if (!isVerified) {
                mostrarAlerta({
                    icon: 'warning',
                    title: 'Verificación Requerida',
                    text: 'Debes aceptar el aviso de privacidad para poder entrar.',
                });
                return; 
            }
            
            const email = loginEmailInput.value.trim();
            const password = loginPasswordInput.value;

            if (loginErrorElement) {
                loginErrorElement.textContent = '';
                loginErrorElement.style.display = 'none';
            }

            if (!email || !password) {
                mostrarAlerta({
                    text: 'Por favor, ingresa tu correo y contraseña.',
                    icon: 'warning',
                    title: 'Campos Vacíos'
                });
                return;
            }

            if (password.length < 6) {
                mostrarAlerta({
                    text: 'La contraseña debe tener al menos 6 caracteres.',
                    icon: 'warning',
                    title: 'Contraseña Inválida'
                });
                return;
            }

            mostrarAlerta({
                title: 'Verificando credenciales...',
                icon: 'info',
                showConfirmButton: false, 
                internalShowLoading: true 
            });

            try {
                // 1. Validar contraseña contra Firebase Auth usando una instancia temporal
                // Esto evita iniciar sesión en la instancia principal antes del 2FA
                const tempApp = initializeApp(_app.options, 'verifyPass');
                const tempAuth = getAuth(tempApp);
                try {
                    await signInWithEmailAndPassword(tempAuth, email, password);
                    await deleteApp(tempApp); // Credenciales válidas, limpiamos la app temporal
                } catch (authError) {
                    await deleteApp(tempApp).catch(() => {}); // Asegurar limpieza
                    
                    let msg = "Credenciales incorrectas.";
                    if (authError.code === 'auth/wrong-password') msg = "La contraseña es incorrecta.";
                    if (authError.code === 'auth/user-not-found') msg = "El usuario no existe.";
                    if (authError.code === 'auth/too-many-requests') msg = "Demasiados intentos. Intente más tarde.";
                    
                    await mostrarAlerta({
                        icon: 'error',
                        title: 'Error de Acceso',
                        text: msg
                    });
                    return; // Detener el proceso si la contraseña no es válida
                }

                /*
                const response = await request2FACode(functionsInstance, email, password);
                Swal.close(); 

                if (response.success) {
                    promptFor2FACode(functionsInstance, email, loginEmailInput, loginPasswordInput);
                } else {
                    await registrarLog('inicio_sesión', false, {
                        email: email, 
                        motivo: response.error || 'Credenciales no válidas (Error 2FA).'
                    });
                    
                    mostrarAlerta({
                        text: response.error || "Correo o contraseña incorrectos.",
                        icon: 'error',
                        title: 'Error de Acceso',
                        showConfirmButton: true,
                    });
                }
                */
        const response = await request2FACode(functionsInstance, email, password);
        
        // Solo cerramos el "Verificando..." si la respuesta fue exitosa
        // Si hubo error, el siguiente Swal.fire reemplazará al actual automáticamente
        if (response.success) {
            Swal.close(); 
            promptFor2FACode(functionsInstance, email, loginEmailInput, loginPasswordInput);
        } else {
            // Registro en log (importante mantener el await)
            await registrarLog('inicio_sesión', false, {
                email: email, 
                motivo: response.error || 'Credenciales no válidas.'
            });
            
            // CORRECCIÓN: Usar await para que el código se detenga aquí
            await Swal.fire({
                icon: 'error',
                title: 'Acceso Denegado',
                text: response.error || "El correo o la contraseña son incorrectos.",
                confirmButtonText: 'Reintentar',
                allowOutsideClick: false
            });
            
            // Limpiar el password después de que el usuario cierre el error
            if (loginPasswordInput) {
                loginPasswordInput.value = '';
                loginPasswordInput.focus();
            }
        }
                
                    /*
                    const response = await request2FACode(functionsInstance, email, password);
                    Swal.close(); 

                    if (response.success) {
                        promptFor2FACode(functionsInstance, email, loginEmailInput, loginPasswordInput);
                    } else {
                        // Registro en log
                        await registrarLog('inicio_sesión', false, {
                            email: email, 
                            motivo: response.error || 'Credenciales no válidas.'
                        });
                        
                        // MOSTRAR ALERTA EN INTERFACE
                        await Swal.fire({
                            icon: 'error',
                            title: 'Acceso Denegado',
                            text: response.error || "El correo o la contraseña son incorrectos.",
                            confirmButtonText: 'Reintentar'
                        });
                        
                        // Limpiar contraseña para seguridad
                        if (loginPasswordInput) loginPasswordInput.value = '';
                    }*/

                } catch (error) {
                    Swal.close(); 
                    console.error("Error de red al solicitar 2FA:", error);

                    await registrarLog('inicio_sesión', false, {
                        email: email, 
                        error_message: `Error de red/CF: ${error.message}`
                    });

                    mostrarAlerta({
                        text: 'Problema de conexión con el servidor. Por favor, verifica tu internet.',
                        icon: 'error',
                        title: 'Error de Red'
                    });
                }
            });
    }

    // ===============================================================
    // 4. MANEJADOR DE ESTADO DE AUTENTICACIÓN (onAuthStateChanged)
    // ===============================================================
    onAuthStateChanged(auth, async (user) => {
        if (user) {
            // --------------------------------------------------------------------------------
            // 🛑 DETECCIÓN DE SESIÓN EN OTRA PESTAÑA (Usando sessionSync.js)
            // --------------------------------------------------------------------------------
/*
            const isDuplicated = await SessionSync.check(false);

            if (isDuplicated) {
                console.warn("⛔ Se detectó otra sesión activa en este navegador.");
                if (loginContainer) loginContainer.style.display = 'none';
                
                await Swal.fire({
                    title: 'Sesión Duplicada',
                    text: 'No es posible abrir una sesión porque ya está otra abierta en el mismo navegador.',
                    icon: 'error',
                    confirmButtonText: 'Entendido',
                    allowOutsideClick: false,
                    allowEscapeKey: false
                });
                return; // Detener ejecución y no redirigir
            }
            // --------------------------------------------------------------------------------
*/
            console.log("%c✅ [Auth]: Usuario autenticado:", "color: #32CD32; font-weight: bold;", user.uid);

            // Cargar el mapa de estatus una vez al inicio
            await loadEstatusMap();

            //if (loginContainer) loginContainer.style.display = 'none';
            //if (appContent) appContent.style.display = 'block';
            //if (logoutButtonElement) logoutButtonElement.style.display = 'block';

            let userRolesFromClaims = [];
            let userDataFromDB = {};

            try {
                const tokenResult = await user.getIdTokenResult(true); 
                userRolesFromClaims = tokenResult.claims.roles || []; 

                if (!Array.isArray(userRolesFromClaims) || userRolesFromClaims.length === 0) {
                    console.warn("⚠️ [Claims]: Roles no encontrados. Redirigiendo.");
                    mostrarAlerta({ text: 'No se pudieron determinar tus roles. Contacta al administrador.', icon: 'warning', title: 'Error de Rol'});
                    await logout();
                    window.location.href = './index.html';
                    return;
                }
                
                let dataFound = false; // Flag para saber si se encontraron datos del usuario
                const userDetailsRef = ref(database, `sgss/catalogos/usuarios/${user.uid}`);
                let userDetailsSnapshot = await get(userDetailsRef);

                if (userDetailsSnapshot.exists()) {
                    userDataFromDB = userDetailsSnapshot.val();
                    dataFound = true;
                } else { // Si no es un usuario, podría ser un residente
                    const residenteDetailsRef = ref(database, `sgss/residentes/${user.uid}`);
                    userDetailsSnapshot = await get(residenteDetailsRef);
                    if (userDetailsSnapshot.exists()) {
                        userDataFromDB = userDetailsSnapshot.val();
                        dataFound = true;
                    }
                }

                if (!dataFound) {
                    console.warn("❌ [DB]: No se encontraron datos de usuario en DB. Redirigiendo.");
                    await mostrarAlerta({ text: 'Tus datos de usuario no están completos en el sistema. Contacta al administrador.', icon: 'warning', title: 'Datos de Usuario Incompletos'});
                    await logout();
                    return;
                }

                // =======================================================
                // 🔒 VALIDACIÓN DE SEGURIDAD: PRIMER ACCESO / PASSWORD 🔒
                // =======================================================
                // Solo aplica para roles 'residente' y 'administracion'
                const rolesSujetosACambio = ['residente', 'administracion'];
                const tieneRolSujeto = userRolesFromClaims.some(rol => rolesSujetosACambio.includes((rol || '').toLowerCase()));

                // Si el usuario tiene uno de los roles sujetos a cambio Y no tiene fecha de último cambio
                if (tieneRolSujeto && !userDataFromDB.fechaUltimoCambioPass) {
                    console.log("🔒 [Seguridad]: Se requiere cambio de contraseña obligatorio para rol restringido.");
                    
                    // Limpiar campos de login por seguridad
                    if (loginEmailInput) loginEmailInput.value = '';
                    if (loginPasswordInput) loginPasswordInput.value = '';

                    await Swal.fire({
                        title: 'Actualización de Seguridad Requerida',
                        html: `
                            <div style="text-align: left; font-size: 0.95em; color: #333;">
                                <p>Detectamos que es tu primer inicio de sesión o que tu contraseña ha expirado.</p>
                                <p>Por seguridad, debes establecer una nueva contraseña <b>fuerte</b> antes de continuar.</p>
                                <ul style="margin-top: 10px; margin-bottom: 15px; color: #555; font-size: 0.9em;">
                                    <li>Mínimo 8 caracteres</li>
                                    <li>Al menos una mayúscula y una minúscula</li>
                                    <li>Al menos un número</li>
                                    <li>Al menos un carácter especial (@$!%*?&)</li>
                                </ul>
                            </div>
                            <input type="password" id="swal-pass1" class="swal2-input" placeholder="Nueva Contraseña">
                            <input type="password" id="swal-pass2" class="swal2-input" placeholder="Confirmar Contraseña">
                            <div style="margin-top: 10px; display: flex; align-items: center; justify-content: center;">
                                <input type="checkbox" id="chk-ver-pass" style="margin-right: 5px;">
                                <label for="chk-ver-pass" style="font-size: 0.9em; color: #333; cursor: pointer;">Mostrar contraseñas</label>
                            </div>
                        `,
                        icon: 'warning',
                        confirmButtonText: 'Cambiar Contraseña',
                        allowOutsideClick: false,
                        allowEscapeKey: false,
                        showLoaderOnConfirm: true,
                        didOpen: () => {
                            const chk = document.getElementById('chk-ver-pass');
                            const p1 = document.getElementById('swal-pass1');
                            const p2 = document.getElementById('swal-pass2');
                            chk.addEventListener('change', () => {
                                const type = chk.checked ? 'text' : 'password';
                                p1.type = type;
                                p2.type = type;
                            });
                        },
                        preConfirm: async () => {
                            const p1 = document.getElementById('swal-pass1').value;
                            const p2 = document.getElementById('swal-pass2').value;

                            if (!p1 || !p2) return Swal.showValidationMessage('Por favor, completa ambos campos.');
                            if (p1 !== p2) return Swal.showValidationMessage('Las contraseñas no coinciden.');
                            
                            // Validación Regex Cliente (Espejo del servidor)
                            const regex = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[@$!%*?&])[A-Za-z\d@$!%*?&]{8,}$/;
                            if (!regex.test(p1)) return Swal.showValidationMessage('La contraseña no cumple con los requisitos de seguridad.');

                            try {
                                // Llamada a la Cloud Function
                                const changePassFn = httpsCallable(functionsInstance, 'cambiarPasswordPrimerAcceso');
                                const result = await changePassFn({ newPassword: p1 });
                                return result.data;
                            } catch (error) {
                                const errorMsg = error.message || 'Error desconocido al actualizar.';
                                Swal.showValidationMessage(errorMsg);
                            }
                        }
                    });

                    // Si el cambio fue exitoso, forzamos logout para que reingrese con la nueva pass
                    await Swal.fire({
                        title: '¡Contraseña Actualizada!',
                        text: 'Tu contraseña ha sido actualizada correctamente. Por seguridad, inicia sesión nuevamente con tus nuevas credenciales.',
                        icon: 'success',
                        confirmButtonText: 'Ir al Login',
                        allowOutsideClick: false
                    });

                    await logout();
                    return; // Detenemos la ejecución aquí
                }
                // =======================================================

                // =======================================================
                // ⭐️ NUEVA LÓGICA DE VALIDACIÓN DE ACCESO ⭐️
                // =======================================================
                const userRole = (userRolesFromClaims[0] || '').toLowerCase();
                const zonaId = userDataFromDB.zona_habitacional_id;
                let zonaEstatusDesc = 'activo'; // Asumir 'activo' si no hay zona o no se encuentra
                let nombreZona = 'Desconocida';

                if (zonaId) {
                    const zonaRef = ref(database, `sgss/catalogos/zonas_habitacionales/${zonaId}`);
                    const zonaSnapshot = await get(zonaRef);
                    if (zonaSnapshot.exists()) {
                        const zonaData = zonaSnapshot.val();
                        nombreZona = zonaData.nombre || nombreZona;
                        const zonaEstatusId = zonaData.id_estatus;
                        if (zonaEstatusId && ESTATUS_MAP[zonaEstatusId]) {
                            zonaEstatusDesc = ESTATUS_MAP[zonaEstatusId];
                        }
                    } else {
                        console.warn(`La zona habitacional con ID ${zonaId} no fue encontrada.`);
                        zonaEstatusDesc = 'inactivo'; // Tratar zona no encontrada como inactiva por seguridad
                    }
                }

                // --- Validación para rol 'administracion' ---
                if (userRole === 'administracion' && zonaEstatusDesc === 'inactivo') {
                    await mostrarAlerta({ title: 'Acceso Denegado', html: `El acceso para la administración de la zona <b>${nombreZona}</b> está actualmente inactivo.`, icon: 'error' });
                    await logout();
                    return;
                }

                // --- Validación para rol 'residente' ---
                if (userRole === 'residente') {
                    const residenteEstatusId = userDataFromDB.id_estatus;
                    const residenteEstatusDesc = residenteEstatusId ? ESTATUS_MAP[residenteEstatusId] : '';

                    if (residenteEstatusDesc === 'con deuda') {
                        await mostrarAlerta({ title: 'Acceso Restringido', html: 'Su acceso ha sido restringido por un adeudo pendiente. Por favor, contacte a la administración.', icon: 'warning' });
                        await logout();
                        return;
                    }
                    if (zonaEstatusDesc === 'inactivo') {
                        await mostrarAlerta({ title: 'Acceso Denegado', html: `El fraccionamiento al que pertenece se encuentra inactivo en el sistema. Contacte a la administración.`, icon: 'error' });
                        await logout();
                        return;
                    }
                }
                // =======================================================
                // FIN DE LA VALIDACIÓN
                // =======================================================

                const datosUsuario = {
                    uid: user.uid,
                    email: user.email,
                    nombre: userDataFromDB.nombre || 'Nombre no definido',
                    roles: userRolesFromClaims 
                };

                localStorage.setItem('datosUsuario', JSON.stringify(datosUsuario));
                localStorage.setItem('usuarioRol', userRolesFromClaims[0] || 'residente');
                
                console.log('✅ [Local Storage]: Datos de usuario, Rol y Sesión ID guardados.');

                await registrarLog('inicio_sesión', true, { email: user.email, roles: userRolesFromClaims });

                redirectToMenuByRole(userRolesFromClaims); 

            } catch (error) {
                console.error("❌ [Catch]: Error grave durante el proceso de login/claims:", error);
                
                if (error.code === 'auth/admin-restricted-operation') {
                    await mostrarAlerta({ text: 'Error de autenticación crítica. Serás redirigido.', icon: 'error', title: 'Acceso Denegado'});
                } else {
                    await mostrarAlerta({ text: 'Error al obtener tu información. Por favor, intenta de nuevo.', icon: 'error', title: 'Error de Sistema'});
                }
                await logout();
            }
        } else {
            console.log("👋 [Auth]: No hay usuario autenticado. Mostrando formulario de login.");
            if (loginContainer) loginContainer.style.display = 'block';
            if (appContent) appContent.style.display = 'none';
            if (logoutButtonElement) logoutButtonElement.style.display = 'none';
            
            if (loginEmailInput) loginEmailInput.value = '';
            if (loginPasswordInput) loginPasswordInput.value = '';
        }
    });

    if (logoutButtonElement) {
        logoutButtonElement.addEventListener('click', logout);
    }
});

/*
async function request2FACode(functionsInstance, email, password) {
    const callable = httpsCallable(functionsInstance, 'request2FACode'); 
    try {
        const result = await callable({ email, password });
        return result.data;
    } catch (error) {
        console.error("Error al llamar a request2FACode:", error);
        return { success: false, error: "Error de conexión con el servidor (2FA)." };
    }
}
*/
async function request2FACode(functionsInstance, email, password) {
    const callable = httpsCallable(functionsInstance, 'request2FACode'); 
    try {
        const result = await callable({ email, password });
        return result.data; // Esto devuelve { success: true } o { success: false, error: "..." }
    } catch (error) {
        console.error("Error al llamar a request2FACode:", error);
        // IMPORTANTE: Retornar el mensaje real que viene del servidor
        return { 
            success: false, 
            error: error.message || "Error de conexión con el servidor (2FA)." 
        };
    }
}



function redirectToMenuByRole(roles) {
    const rolesArray = Array.isArray(roles) ? roles.map(r => r.toLowerCase()) : (roles ? [roles.toLowerCase()] : []);

    const roleDestinations = {
        'admin': { path: '/menu', primaryRole: 'Admin' }, 
        'mantto': { path: '/menu', primaryRole: 'Mantto' }, 
        'administracion': { path: '/gestion-residentes', primaryRole: 'Administracion' }, 
        'residente': { path: '/generar-qr', primaryRole: 'Residente' }, 
        'seguridad': { path: '/consultar-qr', primaryRole: 'Seguridad' },         
        'monitoreo': { path: '/reporte-visitas', primaryRole: 'Monitoreo' }
    };

    let destinationInfo = { path: '', primaryRole: '' };

    if (rolesArray.includes('admin')) {
        destinationInfo = roleDestinations['admin'];
    } else if (rolesArray.includes('administracion')) {
        destinationInfo = roleDestinations['administracion'];
    } else if (rolesArray.includes('residente')) {
        destinationInfo = roleDestinations['residente'];
    } else if (rolesArray.includes('mantto')) {
        destinationInfo = roleDestinations['mantto'];
    } else if (rolesArray.includes('monitoreo')) {
        destinationInfo = roleDestinations['monitoreo'];
    } else if (rolesArray.includes('seguridad')) {
        destinationInfo = roleDestinations['seguridad'];
    } else {
        destinationInfo = { path: '../error/no-access.html', primaryRole: 'default' };
    }
    
    const destination = destinationInfo.path;
    const finalRole = destinationInfo.primaryRole ? destinationInfo.primaryRole.toLowerCase().trim() : 'residente';

    // 1. Guardar el rol en localStorage
    localStorage.setItem('usuarioRol', finalRole);
    console.log(`[LOG-1] Rol principal guardado en localStorage: ${finalRole}`);

    // 2. Determinar la ruta actual y el destino limpio
    const currentPath = window.location.pathname.toLowerCase().replace(/\/$/, ''); // Ej: /gestion-residentes
    const cleanDestination = destination.toLowerCase().replace(/\/$/, '');         // Ej: /gestion-residentes

    // --- Lógica de Verificación Estricta (Anti-Doble Redirección) ---

    // 🛑 Caso 1: Si ya estamos EXACTAMENTE en la página de destino (Ej: /gestion-residentes == /gestion-residentes)
    if (currentPath === cleanDestination) {
        console.log(`Ya estamos en la página de destino (${currentPath}). Deteniendo el proceso.`);
        return; // Detiene la función, evita la doble ejecución de log/redirección.
    }

    // 🛑 Caso 2: Si estamos en la página de LOGIN (/ o /index.html). Forzar redirección.
    if (currentPath === '/' || currentPath.endsWith('/index.html')) {
        console.log(`Estamos en la página de login. Redirigiendo a: ${destination}`);
        window.location.href = destination; // Redirección dura (MPA) OBLIGATORIA
        return; 
    }

    // 3. Caso de Path Incorrecto o Intermedio (Ej: Rol Admin en /portal-residente)
    console.log(`Path incorrecto (${currentPath}) detectado. Redirigiendo a: ${destination}`);
    window.location.href = destination;
}

/*
function promptFor2FACode(functionsInstance, email, loginEmailInput, loginPasswordInput) {
    Swal.fire({
        title: 'Código de Verificación (Doble Factor)',
        html: `Hemos enviado un código de acceso de 6 dígitos al correo: <strong>${email}</strong>. Por favor, revísalo.`,
        icon: 'info',
        input: 'text',
        inputLabel: 'Introduce el código de acceso:',
        inputPlaceholder: '######',
        showCancelButton: true,
        confirmButtonText: 'Verificar y Acceder',
        reverseButtons: true,
        allowOutsideClick: false, 
        allowEscapeKey: false, 
        preConfirm: (code) => {
            if (!code || code.length !== 6 || isNaN(code)) {
                Swal.showValidationMessage(`Introduce un código válido de 6 dígitos.`);
                return false;
            }
            return code; 
        }
    }).then(async (result) => {
        if (result.isConfirmed) {
            const enteredCode = result.value;
            
            mostrarAlerta({ 
                title: 'Verificando Código...', 
                icon: 'info', 
                showConfirmButton: false, 
                internalShowLoading: true 
            });
            
            const callable = httpsCallable(functionsInstance, 'verify2FACode'); 
            let verifyResponse;
            
            try {
                verifyResponse = await callable({ email, code: enteredCode });
            } catch (error) {
                const errorMessage = error.details || 'Problema de conexión al verificar el código.';
                console.error("Error al llamar a verify2FACode:", error);
                Swal.close();
                mostrarAlerta({ 
                    icon: 'error', 
                    title: 'Error de Verificación', 
                    text: errorMessage 
                });
                promptFor2FACode(functionsInstance, email, loginEmailInput, loginPasswordInput);
                return;
            }

            Swal.close();

            if (verifyResponse.data.success && verifyResponse.data.customToken) {
                try {
                    await signInWithCustomToken(auth, verifyResponse.data.customToken);
                    
                    if (loginEmailInput) loginEmailInput.value = '';
                    if (loginPasswordInput) loginPasswordInput.value = '';
                    
                } catch (e) {
                    console.error("Error al iniciar sesión con Custom Token:", e);
                    mostrarAlerta({ 
                        icon: 'error', 
                        title: 'Error de Sesión', 
                        text: 'El código era correcto, pero falló el inicio de sesión. Intente de nuevo.' 
                    });
                }
            } else {
                const errorMessage = verifyResponse.data.error || 'El código es incorrecto o ha expirado.';
                mostrarAlerta({ 
                    icon: 'error', 
                    title: 'Código Inválido', 
                    text: errorMessage 
                });
                
                promptFor2FACode(functionsInstance, email, loginEmailInput, loginPasswordInput); 
            }
        }
    });
}*/

function promptFor2FACode(functionsInstance, email, loginEmailInput, loginPasswordInput) {
    Swal.fire({
        title: 'Código de Verificación (Doble Factor)',
        html: `Hemos enviado un código de acceso de 6 dígitos al correo: <strong>${email}</strong>. Por favor, revísalo.`,
        icon: 'info',
        input: 'text',
        inputLabel: 'Introduce el código de acceso:',
        inputPlaceholder: '######',
        showCancelButton: true,
        confirmButtonText: 'Verificar y Acceder',
        cancelButtonText: 'Cancelar',
        reverseButtons: true,
        allowOutsideClick: false, 
        allowEscapeKey: false, 
        preConfirm: (code) => {
            if (!code || code.length !== 6 || isNaN(code)) {
                Swal.showValidationMessage(`Introduce un código válido de 6 dígitos.`);
                return false;
            }
            return code; 
        }
    }).then(async (result) => {
        if (result.isConfirmed) {
            const enteredCode = result.value;
            
            // 1. Mostrar estado de carga
            Swal.fire({
                title: 'Verificando Código...',
                allowOutsideClick: false,
                didOpen: () => {
                    Swal.showLoading();
                }
            });
            
            const callable = httpsCallable(functionsInstance, 'verify2FACode'); 
            
            try {
                const verifyResponse = await callable({ email, code: enteredCode });

                if (verifyResponse.data.success && verifyResponse.data.customToken) {
                    await signInWithCustomToken(auth, verifyResponse.data.customToken);
                    
                    if (loginEmailInput) loginEmailInput.value = '';
                    if (loginPasswordInput) loginPasswordInput.value = '';
                    
                    Swal.close(); // Todo salió bien
                } else {
                    // Caso: La función respondió pero el código es lógicamente incorrecto
                    const errorMsg = verifyResponse.data.error || 'El código es incorrecto o ha expirado.';
                    await Swal.fire({ 
                        icon: 'error', 
                        title: 'Código Inválido', 
                        text: errorMsg 
                    });
                    // Reiniciar el proceso después de que el usuario cierre el error
                    return promptFor2FACode(functionsInstance, email, loginEmailInput, loginPasswordInput);
                }

            } catch (error) {
                // Caso: Error de Firebase (Expiración, red, etc.)
                console.error("Error al llamar a verify2FACode:", error);
                
                // Extraer mensaje de Firebase
                const firebaseError = error.message || 'Problema de conexión al verificar el código.';
                
                await Swal.fire({ 
                    icon: 'error', 
                    title: 'Error de Verificación', 
                    text: firebaseError 
                });
                
                // Reiniciar el proceso después de que el usuario cierre el error
                return promptFor2FACode(functionsInstance, email, loginEmailInput, loginPasswordInput);
            }
        }
    });
}
