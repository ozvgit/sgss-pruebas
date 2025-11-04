// =================================================================================
// IMPORTS
// =================================================================================
import { initializeApp, getApps, getApp } from "https://www.gstatic.com/firebasejs/9.23.0/firebase-app.js";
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
import { revocarSesiones, desloguearUsuario, obtenerIdSesion } from '../scripts/sesionManager.js';
import { getFunctions, httpsCallable } from "https://www.gstatic.com/firebasejs/9.23.0/firebase-functions.js";
// =================================================================================
// VARIABLES DE ÁMBITO GLOBAL/MÓDULO
// =================================================================================
let auth, database;
//let functionsInstance; 
let _app = null; // Instancia de la app de Firebase a nivel de módulo

// =================================================================================
// FUNCIONES DE UTILIDAD
// =================================================================================

function getFirebaseAppAndServices() {
   if (!_app) {
        // Llamamos a initializeFirebase() de sConfig.js y usamos sus resultados.
        const firebaseServices = initializeFirebase();
        _app = firebaseServices.app;
        auth = firebaseServices.auth;
        database = firebaseServices.database;
        
        // Inicializa la instancia de Cloud Functions y guárdala localmente
        const functionsInstance = getFunctions(_app, "us-central1"); 
        
        console.log("%cFirebase app and core services (Auth, Database, Functions) initialized.", "color: #32CD32; font-weight: bold;");

        // Retorna todas las instancias inicializadas
        return {
            auth: auth,
            database: database,
            // Necesitas re-obtener la instancia de funciones, también especificando la región.
            functions: getFunctions(_app, "us-central1") 
        };
    }
    
    // Si ya se inicializó, devolvemos las instancias existentes (necesitas re-obtener functions)
    return {
        auth: auth,
        database: database,
        functions: getFunctions(_app)
    };
}

async function logout() {
    try {
        await signOut(auth);
        console.log("Sesión cerrada.");
        // Después de cerrar sesión, recargamos la página para que onAuthStateChanged
        // detecte que no hay usuario y muestre el formulario de login.
        window.location.reload(); 
    } catch (error) {
        console.error("Error al cerrar sesión:", error);
        mostrarAlerta({
            text: 'Error al cerrar sesión.',
            icon: 'error',
            title: 'Error',
            customClass: { popup: 'mi-alerta-fondo-rojo' },
            showConfirmButton: true, // Esto corresponde al 'true'
            showCancelButton: false, // Esto corresponde al 'false'
            confirmButtonText: 'OK'  // Esto corresponde al 'OK'
        });
    }
}

function redirectToMenu() {
    // Evita la redirección si ya estamos en la página del menú
    //if (window.location.pathname.includes('menu.html') || window.location.pathname.includes('menu')) {
    //    console.log("Ya estamos en la página del menú. No hay redirección.");
    //    return;
    //}
    // Ajusta esta ruta a tu página de menú real (ej. 'menu.html' o '/menu')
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

    try {
        await sendPasswordResetEmail(auth, email);
        mostrarAlerta({
            text: `Se ha enviado un correo de restablecimiento de contraseña a ${email}. Por favor, revisa tu bandeja de entrada (y spam).`,
            icon: 'success',
            title: 'Correo Enviado',
            showConfirmButton: true,
            showCancelButton: false, // This is the default in your sUtils function, but good to keep for clarity if you wish.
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
                showCancelButton: false, // This is the default, but explicitly setting it is fine
                confirmButtonText: 'OK',
                customClass: { popup: 'mi-alerta-fondo-rojo' }
            });
    }
}

document.addEventListener('DOMContentLoaded', async function() {
    // 1. Asegúrate de que la app y todos los servicios básicos estén inicializados al inicio del DCL
    const services = getFirebaseAppAndServices(); // <-- Obtiene todas las instancias
    const functionsInstance = services.functions; // <-- Declara y asigna localmente

    // --- Selectores de elementos del DOM ---
    const loginForm = document.getElementById('loginForm');
    const loginEmailInput = document.getElementById('email');
    const loginPasswordInput = document.getElementById('password');
    const loginErrorElement = document.getElementById('login-error');
    const loginContainer = document.getElementById('loginContainer'); // Contenedor del formulario de login
    const appContent = document.getElementById('appContent');         // Contenedor principal de la aplicación (menú, etc.)
    const logoutButtonElement = document.getElementById('logoutButton'); // Botón de cerrar sesión
    const forgotPasswordLink = document.getElementById('enlaceOlvidoContrasena');
    const togglePassword = document.getElementById('togglePassword');
    const passwordInput = document.getElementById('password');
    const verificationCheck = document.getElementById('verificationCheck');
    const openPopupBtn = document.getElementById('openVerificationPopup');
    let isVerified = false; 

    // ===============================================================
    // ✅ ADECUACIÓN 1: LIMPIEZA FORZADA DE CAMPOS AL CARGAR LA PÁGINA (Anti-Autocompletado)
    // Esto asegura que el formulario de login esté vacío al inicio, incluso si el navegador autocompleta.
    // ===============================================================
    if (loginEmailInput) {
        loginEmailInput.value = '';
    }
    if (loginPasswordInput) {
        loginPasswordInput.value = '';
    }
    // Asegura que no haya foco en un campo precargado
    if (document.activeElement && document.activeElement.tagName === 'INPUT') {
        document.activeElement.blur();
    }
    
    // 2. Inicializar el estado de la UI (ocultar/mostrar según la lógica de autenticación)
    openPopupBtn.addEventListener('click', () => {
        Swal.fire({
            title: 'Verificación de Seguridad',
            html: 'Para continuar, por favor confirma que eres un usuario real. **Prueba de texto.**',
            icon: 'info',
            showCancelButton: true,
            confirmButtonText: 'Aceptar y Verificar',
            cancelButtonText: 'Cancelar'
        }).then((result) => {
            if (result.isConfirmed) {
                // Si el usuario acepta, se marca la casilla automáticamente
                isVerified = true;
                verificationCheck.checked = true;
                Swal.fire('¡Verificado!', 'Puedes proceder a Iniciar Sesión.', 'success');
            } else {
                // Si cancela o cierra, se desmarca
                isVerified = false;
                verificationCheck.checked = false;
            }
        });
    });
    if (loginContainer) loginContainer.style.display = 'block';
    if (appContent) appContent.style.display = 'none';
    if (loginErrorElement) loginErrorElement.style.display = 'none';
    if (logoutButtonElement) logoutButtonElement.style.display = 'none'; // Oculto hasta que se confirme el login
    if (forgotPasswordLink) {
        forgotPasswordLink.addEventListener('click', async (event) => {
            event.preventDefault(); // Evitar que el enlace haga una redirección

            const { value: email } = await Swal.fire({
                title: 'Restablecer Contraseña',
                input: 'email',
                inputLabel: 'Ingresa tu correo electrónico',
                inputPlaceholder: 'tu-correo@ejemplo.com',
                showCancelButton: true,
                confirmButtonText: 'Enviar',
                cancelButtonText: 'Cancelar',
                inputValidator: (value) => {
                    if (!value) {
                        return 'Necesitas ingresar un correo electrónico!';
                    }
                    // Simple regex for email validation (can be more robust)
                    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) {
                        return 'Por favor, ingresa un correo electrónico válido.';
                    }
                }
            });

            if (email) {
                await requestPasswordReset(email);
            }
        });
    }
        // --- Lógica de Toggle Password ---
    if (togglePassword && passwordInput) {
        togglePassword.addEventListener('click', () => {
            if (passwordInput.type === 'password') {
                passwordInput.type = 'text';
                togglePassword.innerHTML = '&#128065;'; // Ojo abierto
            } else {
                passwordInput.type = 'password';
                togglePassword.innerHTML = '&#x1F5E8;'; // Ojo cerrado
            }
        });
    }

    /*
    onAuthStateChanged(auth, async (user) => {
        
        // Asumiendo que 'loginContainer', 'appContent', y 'logoutButtonElement' están definidos
        // y que 'database' está inicializado (ej. const database = getDatabase(app);)

        if (user) {
            console.log("%c✅ [Auth]: Usuario autenticado:", "color: #32CD32; font-weight: bold;", user.uid);
            console.log("✅ [Auth]: Correo:", user.email);

            if (loginContainer) loginContainer.style.display = 'none';
            if (appContent) appContent.style.display = 'block';
            if (logoutButtonElement) logoutButtonElement.style.display = 'block';

            let userRolesFromClaims = [];
            let userDataFromDB = {};

            try {
                // ===============================================================
                // 1. LEER ROLES DESDE CUSTOM CLAIMS (Rápido y Seguro) 🔐
                // ===============================================================
                // El 'true' fuerza la actualización del token. Es CRUCIAL después del signInWithCustomToken.
                const tokenResult = await user.getIdTokenResult(true); 
                // Los roles son un array de strings (ej. ['admin', 'residente']) asignados en la CF
                userRolesFromClaims = tokenResult.claims.roles || []; 

                if (!Array.isArray(userRolesFromClaims) || userRolesFromClaims.length === 0) {
                    console.warn("⚠️ [Claims]: El Custom Claim 'roles' está ausente o vacío. Redirigiendo a login.");
                    mostrarAlerta({
                        text: 'No se pudieron determinar tus roles. Contacta al administrador.',
                        icon: 'warning',
                        title: 'Error de Rol',
                        showConfirmButton: true,
                        confirmButtonText: 'OK'
                    });
                    //await logout();
                    window.location.href = './index.html'; // ⬅️ Redirección
                    return;
                }
                console.log("✅ [Claims]: Roles obtenidos del token:", userRolesFromClaims);

                // ===============================================================
                // 2. OBTENER DATOS ADICIONALES (Nombre, Faltantes en el Token) 🧑
                // ===============================================================
                let dataFound = false;
                const userDetailsRef = ref(database, `sgss/catalogos/usuarios/${user.uid}`);
                console.log("🔍 [DB]: Buscando datos adicionales en:", userDetailsRef.toString());
                let userDetailsSnapshot = await get(userDetailsRef);

                if (userDetailsSnapshot.exists()) {
                    userDataFromDB = userDetailsSnapshot.val();
                    dataFound = true;
                    console.log("✅ [DB]: Datos de usuario encontrados. Nombre:", userDataFromDB.nombre);
                }
                    // 2b. SI NO SE ENCONTRÓ EN GENERAL, INTENTAR BUSCAR EN LA RUTA DE RESIDENTES
                if (!dataFound) {
                    const residenteDetailsRef = ref(database, `sgss/residentes/${user.uid}`);
                    console.log("🔍 [DB]: No encontrado en general. Buscando en RUTA RESIDENTES:", residenteDetailsRef.toString());
                    userDetailsSnapshot = await get(residenteDetailsRef); // Reusa la variable snapshot

                    if (userDetailsSnapshot.exists()) {
                        userDataFromDB = userDetailsSnapshot.val();
                        dataFound = true;
                        console.log("✅ [DB]: Datos encontrados en RUTA RESIDENTES. Nombre:", userDataFromDB.nombre);
                    }
                }

                if (!dataFound) {
                    // El usuario existe en Auth pero no en tu catálogo de usuarios
                    console.warn("❌ [DB]: No se encontraron datos completos de usuario en DB para:", user.uid, "Redirigiendo a login.");
                    mostrarAlerta({
                        text: 'Tus datos de usuario no están completos en el sistema. Contacta al administrador.',
                        icon: 'warning',
                        title: 'Datos de Usuario Incompletos',
                        showConfirmButton: true,
                        confirmButtonText: 'OK'
                    });
                    //await logout();
                    window.location.href = './index.html'; // ⬅️ Redirección
                    return;
                }

                // ===============================================================
                // 3. Crear y Guardar datos del usuario
                // ===============================================================
                const datosUsuario = {
                    uid: user.uid,
                    email: user.email,
                    nombre: userDataFromDB.nombre || 'Nombre no definido',
                    // Usamos los roles seguros del token, ¡no los de userDataFromDB.roles!
                    roles: userRolesFromClaims 
                };

                localStorage.setItem('datosUsuario', JSON.stringify(datosUsuario));
                console.log('✅ [Local Storage]: Datos de usuario completos guardados.');

                // 4. Redirección y Bienvenida
                await registrarLog('inicio_sesión', true, { email: user.email, roles: userRolesFromClaims });
                mostrarAlerta({
                    text: `Bienvenido, ${user.email}!`,
                    icon: 'success',
                    title: 'Inicio de Sesión Exitoso',
                    showConfirmButton: false
                });
                
                setTimeout(() => {
                    // Llamamos a la función que usa el array de roles para decidir la ruta
                    redirectToMenuByRole(userRolesFromClaims); 
                }, 1500);

            } catch (error) {
                console.error("❌ [Catch]: Error grave durante el proceso de login/claims:", error);
                
                // ===============================================================
                // 🛑 ADECUACIÓN 2: CAPTURA DEL ERROR DE PERMISOS CRÍTICO 🛑
                // Esto maneja el caso de copiar y pegar la URL en otro navegador.
                // ===============================================================
                if (error.code === 'auth/admin-restricted-operation') {
                    console.error("🚫 [Auth Error]: Permiso restringido. Forzando cierre de sesión y redirección.");
                    
                    mostrarAlerta({
                        text: 'Error de autenticación crítica. Serás redirigido para volver a iniciar sesión.',
                        icon: 'error',
                        title: 'Acceso Denegado',
                        showConfirmButton: true,
                        confirmButtonText: 'OK'
                    });
                    
                    //await logout(); 
                    //window.location.href = './index.html'; // ⬅️ REDIRECCIÓN CRÍTICA
                    return; 
                }

                // Manejo de errores genéricos
                mostrarAlerta({
                    text: 'Error al obtener tu información. Por favor, intenta de nuevo.',
                    icon: 'error',
                    title: 'Error de Sistema',
                    showConfirmButton: true,
                    confirmButtonText: 'OK'
                });
                //await logout();
                //window.location.href = './index.html'; // ⬅️ Redirección
            }
        } else {
            // No hay usuario autenticado o el usuario cerró sesión
            console.log("👋 [Auth]: No hay usuario autenticado. Mostrando formulario de login.");
            if (loginContainer) loginContainer.style.display = 'block';
            if (appContent) appContent.style.display = 'none';
            if (logoutButtonElement) logoutButtonElement.style.display = 'none';
            
            // Ya tienes esta limpieza, la mantenemos, aunque la forzamos al inicio del DOMContentLoaded.
            if (loginEmailInput) loginEmailInput.value = '';
            if (loginPasswordInput) loginPasswordInput.value = '';
        }
    });
    */

    onAuthStateChanged(auth, async (user) => {
        
        // Asumiendo que 'loginContainer', 'appContent', y 'logoutButtonElement' están definidos
        // y que 'database' está inicializado (ej. const database = getDatabase(app);)

        if (user) {
            console.log("%c✅ [Auth]: Usuario autenticado:", "color: #32CD32; font-weight: bold;", user.uid);
            console.log("✅ [Auth]: Correo:", user.email);

            if (loginContainer) loginContainer.style.display = 'none';
            if (appContent) appContent.style.display = 'block';
            if (logoutButtonElement) logoutButtonElement.style.display = 'block';

            let userRolesFromClaims = [];
            let userDataFromDB = {};

            try {
                // ===============================================================
                // 1. LEER ROLES DESDE CUSTOM CLAIMS (Rápido y Seguro) 🔐
                // ===============================================================
                // El 'true' fuerza la actualización del token. Es CRUCIAL después del signInWithCustomToken.
                const tokenResult = await user.getIdTokenResult(true); 
                // Los roles son un array de strings (ej. ['admin', 'residente']) asignados en la CF
                userRolesFromClaims = tokenResult.claims.roles || []; 

                if (!Array.isArray(userRolesFromClaims) || userRolesFromClaims.length === 0) {
                    console.warn("⚠️ [Claims]: El Custom Claim 'roles' está ausente o vacío. Redirigiendo a login.");
                    mostrarAlerta({
                        text: 'No se pudieron determinar tus roles. Contacta al administrador.',
                        icon: 'warning',
                        title: 'Error de Rol',
                        showConfirmButton: true,
                        confirmButtonText: 'OK'
                    });
                    //await logout();
                    window.location.href = './index.html'; // ⬅️ Redirección
                    return;
                }
                console.log("✅ [Claims]: Roles obtenidos del token:", userRolesFromClaims);

                // ===============================================================
                // 2. OBTENER DATOS ADICIONALES (Nombre, Faltantes en el Token) 🧑
                // ===============================================================
                let dataFound = false;
                const userDetailsRef = ref(database, `sgss/catalogos/usuarios/${user.uid}`);
                console.log("🔍 [DB]: Buscando datos adicionales en:", userDetailsRef.toString());
                let userDetailsSnapshot = await get(userDetailsRef);

                if (userDetailsSnapshot.exists()) {
                    userDataFromDB = userDetailsSnapshot.val();
                    dataFound = true;
                    console.log("✅ [DB]: Datos de usuario encontrados. Nombre:", userDataFromDB.nombre);
                }
                // 2b. SI NO SE ENCONTRÓ EN GENERAL, INTENTAR BUSCAR EN LA RUTA DE RESIDENTES
                if (!dataFound) {
                    const residenteDetailsRef = ref(database, `sgss/residentes/${user.uid}`);
                    console.log("🔍 [DB]: No encontrado en general. Buscando en RUTA RESIDENTES:", residenteDetailsRef.toString());
                    userDetailsSnapshot = await get(residenteDetailsRef); // Reusa la variable snapshot

                    if (userDetailsSnapshot.exists()) {
                        userDataFromDB = userDetailsSnapshot.val();
                        dataFound = true;
                        console.log("✅ [DB]: Datos encontrados en RUTA RESIDENTES. Nombre:", userDataFromDB.nombre);

                        // ===============================================================
                        // 🛑 ADECUACIÓN: VERIFICACIÓN DE ESTATUS DEL RESIDENTE 🛑
                        // Realiza una lectura directa al catálogo para obtener la descripción
                        // ===============================================================
                        const residenteEstatusId = userDataFromDB.id_estatus; 
                        let estatusDesc = 'desconocido';

                        if (residenteEstatusId) {
                            // 1. OBTENER LA DESCRIPCIÓN DEL ESTATUS DEL CATÁLOGO EN TIEMPO REAL
                            const estatusRef = ref(database, `sgss/catalogos/estatus/${residenteEstatusId}`);
                            const estatusSnapshot = await get(estatusRef);

                            if (estatusSnapshot.exists()) {
                                estatusDesc = estatusSnapshot.val().descripcion.toLowerCase();
                            } else {
                                console.warn(`⚠️ [Estatus Check]: ID de estatus ${residenteEstatusId} no encontrado en el catálogo.`);
                            }
                        }
                        
                        // 2. VERIFICACIÓN DE ACCESO
                        if (estatusDesc !== 'al corriente') {
                            
                            console.warn(`🚫 [Acceso Denegado]: Residente con ID ${user.uid} tiene estatus: ${estatusDesc}.`);

                            // 3. Mostrar Alerta de Error
                            await mostrarAlerta({
                                title: 'Acceso Restringido',
                                html: `Su estatus actual es **${estatusDesc.toUpperCase()}**. Por favor, contacte a la administración para reactivar su cuenta.`,
                                icon: 'error',
                                showConfirmButton: true
                            });

                            // 4. Cerrar la sesión de Firebase Auth
                            await logout(); // Asumiendo que esta función está accesible
                            
                            // 5. Detener la ejecución
                            return; 
                        }
                        // ===============================================================
                        // 🛑 FIN DE ADECUACIÓN 🛑
                        // ===============================================================
                    }
                }

                if (!dataFound) {
                    // El usuario existe en Auth pero no en tu catálogo de usuarios
                    console.warn("❌ [DB]: No se encontraron datos completos de usuario en DB para:", user.uid, "Redirigiendo a login.");
                    mostrarAlerta({
                        text: 'Tus datos de usuario no están completos en el sistema. Contacta al administrador.',
                        icon: 'warning',
                        title: 'Datos de Usuario Incompletos',
                        showConfirmButton: true,
                        confirmButtonText: 'OK'
                    });
                    //await logout();
                    window.location.href = './index.html'; // ⬅️ Redirección
                    return;
                }

                // ===============================================================
                // 3. Crear y Guardar datos del usuario
                // ===============================================================
                const datosUsuario = {
                    uid: user.uid,
                    email: user.email,
                    nombre: userDataFromDB.nombre || 'Nombre no definido',
                    // Usamos los roles seguros del token, ¡no los de userDataFromDB.roles!
                    roles: userRolesFromClaims 
                };

                localStorage.setItem('datosUsuario', JSON.stringify(datosUsuario));
                console.log('✅ [Local Storage]: Datos de usuario completos guardados.');

                // 4. Redirección y Bienvenida
                await registrarLog('inicio_sesión', true, { email: user.email, roles: userRolesFromClaims });
                mostrarAlerta({
                    text: `Bienvenido, ${user.email}!`,
                    icon: 'success',
                    title: 'Inicio de Sesión Exitoso',
                    showConfirmButton: false
                });
                
                setTimeout(() => {
                    // Llamamos a la función que usa el array de roles para decidir la ruta
                    redirectToMenuByRole(userRolesFromClaims); 
                }, 1500);

            } catch (error) {
                console.error("❌ [Catch]: Error grave durante el proceso de login/claims:", error);
                
                // ===============================================================
                // 🛑 CAPTURA DEL ERROR DE PERMISOS CRÍTICO 🛑
                // ===============================================================
                if (error.code === 'auth/admin-restricted-operation') {
                    console.error("🚫 [Auth Error]: Permiso restringido. Forzando cierre de sesión y redirección.");
                    
                    mostrarAlerta({
                        text: 'Error de autenticación crítica. Serás redirigido para volver a iniciar sesión.',
                        icon: 'error',
                        title: 'Acceso Denegado',
                        showConfirmButton: true,
                        confirmButtonText: 'OK'
                    });
                    
                    //await logout(); 
                    //window.location.href = './index.html'; // ⬅️ REDIRECCIÓN CRÍTICA
                    return; 
                }

                // Manejo de errores genéricos
                mostrarAlerta({
                    text: 'Error al obtener tu información. Por favor, intenta de nuevo.',
                    icon: 'error',
                    title: 'Error de Sistema',
                    showConfirmButton: true,
                    confirmButtonText: 'OK'
                });
                //await logout();
                //window.location.href = './index.html'; // ⬅️ Redirección
            }
        } else {
            // No hay usuario autenticado o el usuario cerró sesión
            console.log("👋 [Auth]: No hay usuario autenticado. Mostrando formulario de login.");
            if (loginContainer) loginContainer.style.display = 'block';
            if (appContent) appContent.style.display = 'none';
            if (logoutButtonElement) logoutButtonElement.style.display = 'none';
            
            // Ya tienes esta limpieza, la mantenemos, aunque la forzamos al inicio del DOMContentLoaded.
            if (loginEmailInput) loginEmailInput.value = '';
            if (loginPasswordInput) loginPasswordInput.value = '';
        }
    });
    
    // --- Manejador de envío del formulario de login ---
    if (loginForm) {
        loginForm.addEventListener('submit', async function(event) {
            event.preventDefault(); // Detenemos el envío para manejar el 2FA

            if (!isVerified) {
                // Lógica de verificación "Soy humano"
                Swal.fire({
                    icon: 'warning',
                    title: 'Verificación Requerida',
                    text: 'Debes marcar la casilla "Soy humano" y/o completar la verificación para poder entrar.',
                });
                return; 
            }
            
            const email = loginEmailInput.value;
            const password = loginPasswordInput.value;

            // Limpiar mensajes de error previos
            if (loginErrorElement) {
                loginErrorElement.textContent = '';
                loginErrorElement.style.display = 'none';
            }

            if (!email || !password) {
                // Lógica de campos vacíos
                if (loginErrorElement) {
                    loginErrorElement.textContent = 'Por favor, ingresa tu correo y contraseña.';
                    loginErrorElement.style.display = 'block';
                }
                mostrarAlerta({
                    text: 'Por favor, ingresa tu correo y contraseña.',
                    icon: 'warning',
                    title: 'Campos Vacíos'
                });
                return;
            }

            mostrarAlerta({
                title: 'Verificando y solicitando código...', // ⬅️ CAMBIO: El mensaje ahora es sobre el 2FA
                icon: 'info',
                showConfirmButton: false, 
                internalShowLoading: true 
            });

            try {
                // ✅ NUEVO PASO: Llamar a la Cloud Function para verificar y enviar el código 2FA
                const response = await request2FACode(functionsInstance,email, password);
                Swal.close(); 

                if (response.success) {
                    // Si la CF confirma que las credenciales son válidas y el código fue enviado:
                    promptFor2FACode(functionsInstance, email, loginEmailInput, loginPasswordInput); // Muestra el popup de ingreso de código
                } else {
                    // Error de credenciales o de envío de 2FA (viene de la Cloud Function)
                    
                    // Lógica de registro de log
                    await registrarLog('inicio_sesión', false, {
                        email: email, 
                        motivo: response.error || 'Credenciales no válidas (Error 2FA).'
                    });
                    
                    // Muestra alerta de error
                    mostrarAlerta({
                        text: response.error || "Correo o contraseña incorrectos.",
                        icon: 'error',
                        title: 'Error de Acceso',
                        showConfirmButton: true,
                        confirmButtonText: 'OK',
                        customClass: { popup: 'mi-alerta-fondo-rojo' }
                    });
                }
            } catch (error) {
                // Manejo de errores de conexión/red con la Cloud Function
                Swal.close(); 
                console.error("Error de red al solicitar 2FA:", error);

                // Lógica de registro de log
                await registrarLog('inicio_sesión', false, {
                    email: email, 
                    error_message: `Error de red/CF: ${error.message}`
                });

                // Muestra alerta de error
                mostrarAlerta({
                    text: 'Problema de conexión con el servidor. Por favor, verifica tu internet.',
                    icon: 'error',
                    title: 'Error de Red'
                });
            }
        });
    }

    // --- Manejador del botón de cerrar sesión ---
    if (logoutButtonElement) {
        logoutButtonElement.addEventListener('click', logout);
    }
});

async function request2FACode(functionsInstance, email, password) {
    // Usa el argumento, no la variable global
    const callable = httpsCallable(functionsInstance, 'request2FACode'); 
    try {
        const result = await callable({ email, password });
        return result.data;
    } catch (error) {
        console.error("Error al llamar a request2FACode:", error);
        return { success: false, error: "Error de conexión con el servidor (2FA)." };
    }
}


function redirectToMenuByRole(roles) {
    const rolesArray = Array.isArray(roles) ? roles.map(r => r.toLowerCase()) : (roles ? [roles.toLowerCase()] : []);

    // Mapeo de roles a destinos
    const roleDestinations = {
        'admin': { path: '../menu/menu.html', primaryRole: 'Admin' }, 
        'mantto': { path: '../menu/menu.html', primaryRole: 'Mantto' }, 
        'administracion': { path: '../Catalogos/Operativos/cResidentes.html', primaryRole: 'Administracion' }, 
        'residente': { path: '../Catalogos/Operativos/cQR.html', primaryRole: 'Residente' }, 
        'seguridad': { path: '../Catalogos/Operativos/cConsultaQR.html', primaryRole: 'seguridad' },         
        'monitoreo': { path: '../Catalogos/Operativos/cReporteVisitas.html', primaryRole: 'Monitoreo' }
    };

    let destinationInfo = { path: '', primaryRole: '' }; // Objeto para guardar el rol y el destino

    // Lógica de Prioridad de Roles (de mayor a menor importancia)
    // NOTA: Para roles que van al mismo menú (Admin y Mantto), el que tenga la prioridad más alta 
    // será el que se guarde como 'primaryRole'.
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
        // Manejar el caso por defecto (puedes redirigir a una página de error o menú base)
        destinationInfo = { path: '../error/no-access.html', primaryRole: 'default' };
    }
    
    const destination = destinationInfo.path;
    const primaryRole = destinationInfo.primaryRole;


    const currentPath = window.location.pathname.split('/').pop();
    const destinationFile = destination.split('/').pop();
    const finalRole = primaryRole.toLowerCase().trim(); // finalRole será "admin"
    if (currentPath.includes(destinationFile)) { 
        console.log("Ya estamos en la página de destino. No hay redirección.");
        
        // Aún así, guarda el rol por si la página necesita recargarse después
        localStorage.setItem('usuarioRol', finalRole);
        return;
    }

    // 🚩 PASO CRÍTICO: ALMACENAR EL ROL ANTES DE REDIRIGIR
    if (primaryRole) {
        localStorage.setItem('usuarioRol', finalRole);
        console.log(`Rol principal guardado en localStorage: ${finalRole}`);
    }

    console.log(`Redirigiendo a: ${destination} (por rol: ${rolesArray.join(', ')}).`);
    window.location.href = destination;
}

function promptFor2FACode(functionsInstance, email, loginEmailInput, loginPasswordInput) {
    Swal.fire({
        // ... (Tu configuración de Swal.fire)
        title: 'Código de Verificación (Doble Factor)',
        html: `Hemos enviado un código de acceso de 6 dígitos al correo: <strong>${email}</strong>. Por favor, revísalo.`,
        icon: 'info',
        input: 'text',
        inputLabel: 'Introduce el código de acceso:',
        inputPlaceholder: '######',
        showCancelButton: true,
        confirmButtonText: 'Verificar y Acceder',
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
            
            // 1. LLAMADA A LA CLOUD FUNCTION para verificar el código
            const callable = httpsCallable(functionsInstance, 'verify2FACode'); 
            let verifyResponse;
            
            try {
                // Aquí obtenemos { success: true, customToken: "...", roles: [...] }
                verifyResponse = await callable({ email, code: enteredCode });
            } catch (error) {
                // Manejo de errores de HttpsError (código expirado, etc.)
                const errorMessage = error.details || 'Problema de conexión al verificar el código.';
                console.error("Error al llamar a verify2FACode:", error);
                Swal.close();
                mostrarAlerta({ 
                    icon: 'error', 
                    title: 'Error de Verificación', 
                    text: errorMessage 
                });
                // Permite reintentar si no es un error fatal (como expiración)
                promptFor2FACode(functionsInstance, email, loginEmailInput, loginPasswordInput);
                return;
            }

            Swal.close(); // Cierra el spinner "Verificando Código..."

            if (verifyResponse.data.success && verifyResponse.data.customToken) {
                // 2. ✅ CÓDIGO CORRECTO Y TOKEN RECIBIDO: INICIO DE SESIÓN CON CUSTOM TOKEN
                try {
                    // ESTO REEMPLAZA A signInWithEmailAndPassword.
                    // Esto autentica al usuario y fuerza la actualización de su token 
                    // con los nuevos Custom Claims (roles).
                    await signInWithCustomToken(auth, verifyResponse.data.customToken);
                    
                    // Si el signIn es exitoso, el onAuthStateChanged listener se encargará de la redirección.
                    // Limpiamos los campos después de la autenticación exitosa.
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
                // 3. ❌ CÓDIGO INCORRECTO: Muestra el error y permite reintentar
                const errorMessage = verifyResponse.data.error || 'El código es incorrecto o ha expirado.';
                mostrarAlerta({ 
                    icon: 'error', 
                    title: 'Código Inválido', 
                    text: errorMessage 
                });
                
                // Vuelve a mostrar el prompt para ingresar el código.
                promptFor2FACode(functionsInstance, email, loginEmailInput, loginPasswordInput); 
            }
        }
    });
}
