// =================================================================================
// IMPORTS
// =================================================================================
import { initializeApp, getApps, getApp } from "https://www.gstatic.com/firebasejs/9.23.0/firebase-app.js";
import { getDatabase, ref, get, remove, update, set } from "https://www.gstatic.com/firebasejs/9.23.0/firebase-database.js";
import { 
    getAuth, 
    signInWithEmailAndPassword, 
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
    const appContent = document.getElementById('appContent');         // Contenedor principal de la aplicación (menú, etc.)
    const logoutButtonElement = document.getElementById('logoutButton'); // Botón de cerrar sesión
    const forgotPasswordLink = document.getElementById('enlaceOlvidoContrasena');
    const togglePassword = document.getElementById('togglePassword');
    const passwordInput = document.getElementById('password');
    const verificationCheck = document.getElementById('verificationCheck');
    const openPopupBtn = document.getElementById('openVerificationPopup');
    let isVerified = false; 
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
    // --- Manejador de estado de autenticación ---
    // Este listener se ejecuta cada vez que el estado de autenticación cambia (al cargar la página, al iniciar sesión, al cerrar sesión).
  /*  
    onAuthStateChanged(auth, async (user) => {
        if (user) {
            console.log("Usuario autenticado:", user.uid);

            if (loginContainer) loginContainer.style.display = 'none';
            if (appContent) appContent.style.display = 'block';
            if (logoutButtonElement) logoutButtonElement.style.display = 'block';

            try {
                // Fetch ALL user data from their UID path, not just roles
                const userDetailsRef = ref(database, `sgss/catalogos/usuarios/${user.uid}`);
                const userDetailsSnapshot = await get(userDetailsRef);

                if (userDetailsSnapshot.exists()) {
                    const userDataFromDB = userDetailsSnapshot.val();
                    let rolesDescripcionesArray = [];

                    // Construct rolesDescripciones array based on the structure you expect
                    // Assuming userDataFromDB.roles is an array of { key: "..." }
                    if (userDataFromDB.roles && Array.isArray(userDataFromDB.roles) && userDataFromDB.roles.length > 0) {
                        // Fetch descriptions for all roles
                        for (const roleEntry of userDataFromDB.roles) {
                            if (roleEntry.key) {
                                const roleDescRef = ref(database, `sgss/catalogos/roles/${roleEntry.key}/descripcion`);
                                const roleDescSnapshot = await get(roleDescRef);
                                if (roleDescSnapshot.exists()) {
                                    rolesDescripcionesArray.push({ descripcion: roleDescSnapshot.val() });
                                } else {
                                    console.warn(`Descripción de rol no encontrada para la key: ${roleEntry.key}`);
                                }
                            }
                        }
                    } else {
                        console.warn("El usuario no tiene roles asignados o el formato es incorrecto.");
                        mostrarAlerta({
                            text: 'No tienes roles asignados o tu información de rol está incompleta. Contacta al administrador.',
                            icon: 'warning',
                            title: 'Rol No Asignado',
                            showConfirmButton: true,
                            showCancelButton: false, // Default in sUtils, but no harm in keeping it for clarity
                            confirmButtonText: 'OK',
                            customClass: { popup: 'mi-alerta-fondo-rojo' }
                        });
                        await logout();
                        return; // Important: exit if roles are missing
                    }

                    // Construct the full datosUsuario object
                    const datosUsuario = {
                        uid: user.uid,
                        email: user.email,
                        nombre: userDataFromDB.nombre || 'Nombre no definido', // Ensure 'nombre' is set
                        rolesDescripciones: rolesDescripcionesArray
                    };

                    // Save the complete datosUsuario object to localStorage
                    localStorage.setItem('datosUsuario', JSON.stringify(datosUsuario));
                    console.log('Datos de usuario completos guardados en localStorage:', datosUsuario);

                    // Now, proceed with showing the alert and redirecting
                    // Ensure you check if rolesDescripcionesArray has at least one valid role to show the welcome alert
                    if (rolesDescripcionesArray.length > 0) {
                        await registrarLog('inicio_sesión', true, { email: user.email, roles: rolesDescripcionesArray });
                        mostrarAlerta({
                            text: `Bienvenido, ${user.email}!`,
                            icon: 'success',
                            title: 'Inicio de Sesión Exitoso',
                            showConfirmButton: false // This directly replaces the 'false' for the confirm button
                        });
                        setTimeout(() => {
                            redirectToMenu();
                        }, 1500);
                    } else {
                         // If for some reason, rolesDescripcionesArray is empty after fetching
                         console.warn("No se pudieron determinar roles válidos para el usuario. Redirigiendo a login.");
                         await registrarLog('inicio_sesión', false, { email: user.email, motivo: 'No se encontraron roles válidos para el usuario.' });


                         mostrarAlerta({
                            text: 'No se pudieron determinar tus roles. Contacta al administrador.',
                            icon: 'warning',
                            title: 'Error de Rol',
                            showConfirmButton: true,
                            showCancelButton: false, // This is the default in sUtils, but keeping it is fine
                            confirmButtonText: 'OK',
                            customClass: { popup: 'mi-alerta-fondo-rojo' }
                        });
                         await logout();
                    }

                } else {
                    // No user details found at all under sggm/catalogos/usuarios/{uid}
                    console.warn("Firebase DB: No se encontraron datos completos de usuario en DB para:", user.uid, "Redirigiendo a login.");
                    mostrarAlerta({
                        text: 'Tus datos de usuario no están completos en el sistema. Contacta al administrador.',
                        icon: 'warning',
                        title: 'Datos de Usuario Incompletos',
                        showConfirmButton: true,
                        showCancelButton: false, // This is the default in your sUtils function, but can be kept for clarity.
                        confirmButtonText: 'OK',
                        customClass: { popup: 'mi-alerta-fondo-rojo' }
                    });
                    await logout();
                }
            } catch (error) {
                console.error("Error al leer datos completos del usuario o roles:", error);
                mostrarAlerta({
                    text: 'Error al obtener tu información de usuario. Por favor, intenta de nuevo.',
                    icon: 'error',
                    title: 'Error de Datos de Usuario',
                    showConfirmButton: true,
                    showCancelButton: false, // This is the default in your sUtils function, but can be kept for clarity.
                    confirmButtonText: 'OK',
                    customClass: { popup: 'mi-alerta-fondo-rojo' }
                });
                await logout();
            }
        } else {
            // No user authenticated or user logged out
            console.log("No hay usuario autenticado.");
            if (loginContainer) loginContainer.style.display = 'block';
            if (appContent) appContent.style.display = 'none';
            if (logoutButtonElement) logoutButtonElement.style.display = 'none';
            if (loginEmailInput) loginEmailInput.value = '';
            if (loginPasswordInput) loginPasswordInput.value = '';
        }
    });
*/

// --- Manejador de estado de autenticación ---
// Este listener se ejecuta cada vez que el estado de autenticación cambia.
onAuthStateChanged(auth, async (user) => {
    
    // Asumiendo que 'loginContainer', 'appContent', y 'logoutButtonElement' están definidos
    // en el ámbito del DOMContentLoaded.

    if (user) {
        console.log("%c✅ [Auth]: Usuario autenticado:", "color: #32CD32; font-weight: bold;", user.uid);
        console.log("✅ [Auth]: Correo:", user.email);

        if (loginContainer) loginContainer.style.display = 'none';
        if (appContent) appContent.style.display = 'block';
        if (logoutButtonElement) logoutButtonElement.style.display = 'block';

        try {
            // 1. Obtener datos completos del usuario
            const userDetailsRef = ref(database, `sgss/catalogos/usuarios/${user.uid}`);
            console.log("🔍 [DB]: Buscando datos en:", userDetailsRef.toString());
            const userDetailsSnapshot = await get(userDetailsRef);

            if (userDetailsSnapshot.exists()) {
                const userDataFromDB = userDetailsSnapshot.val();
                console.log("✅ [DB]: Datos de usuario encontrados. Nombre:", userDataFromDB.nombre);
                
                let rolesDescripcionesArray = [];

                // 2. Procesar Roles
                if (userDataFromDB.roles && Array.isArray(userDataFromDB.roles) && userDataFromDB.roles.length > 0) {
                    
                    console.log("✅ [Roles]: Procesando", userDataFromDB.roles.length, "roles.");
                    
                    for (const roleEntry of userDataFromDB.roles) {
                        if (roleEntry.key) {
                            console.log("🔍 [Roles]: Buscando descripción para key:", roleEntry.key);
                            
                            // Asegúrate que esta ruta coincida con tu estructura de DB:
                            // sgss/catalogos/roles/{key}/descripcion
                            const roleDescRef = ref(database, `sgss/catalogos/roles/${roleEntry.key}/descripcion`);
                            console.log("🔍 [Roles]: Ruta de descripción a buscar:", roleDescRef.toString()); 
                            
                            const roleDescSnapshot = await get(roleDescRef);
                            
                            if (roleDescSnapshot.exists()) {
                                const roleDesc = roleDescSnapshot.val();
                                rolesDescripcionesArray.push({ descripcion: roleDesc });
                                console.log("✅ [Roles]: Descripción encontrada:", roleDesc);
                            } else {
                                console.warn(`⚠️ [Roles]: Descripción de rol no encontrada para la key: ${roleEntry.key} en la ruta esperada.`);
                            }
                        }
                    }
                    
                    console.log("✅ [Roles]: Array final de descripciones:", rolesDescripcionesArray);
                    
                } else {
                    // No tiene roles asignados
                    console.warn("⚠️ [Roles]: El usuario no tiene roles asignados o el formato es incorrecto. Saliendo.");
                    mostrarAlerta({
                        text: 'No tienes roles asignados o tu información de rol está incompleta. Contacta al administrador.',
                        icon: 'warning',
                        title: 'Rol No Asignado',
                        showConfirmButton: true,
                        confirmButtonText: 'OK',
                        customClass: { popup: 'mi-alerta-fondo-rojo' }
                    });
                    await logout();
                    return; // Importante: Salir si los roles faltan o están mal.
                }

                // 3. Crear y Guardar datos del usuario
                const datosUsuario = {
                    uid: user.uid,
                    email: user.email,
                    nombre: userDataFromDB.nombre || 'Nombre no definido',
                    rolesDescripciones: rolesDescripcionesArray
                };

                localStorage.setItem('datosUsuario', JSON.stringify(datosUsuario));
                console.log('✅ [Local Storage]: Datos de usuario completos guardados en localStorage.');

                // 4. Redirección y Bienvenida
                if (rolesDescripcionesArray.length > 0) {
                    await registrarLog('inicio_sesión', true, { email: user.email, roles: rolesDescripcionesArray });
                    mostrarAlerta({
                        text: `Bienvenido, ${user.email}!`,
                        icon: 'success',
                        title: 'Inicio de Sesión Exitoso',
                        showConfirmButton: false
                    });
                    setTimeout(() => {
                        redirectToMenu();
                    }, 1500);
                } else {
                     // Caso en el que el array de rolesDescripciones terminó vacío por alguna razón inesperada.
                     console.warn("⚠️ [Roles]: El array final de roles está vacío a pesar de tener keys en DB. Redirigiendo a login.");
                     await registrarLog('inicio_sesión', false, { email: user.email, motivo: 'No se encontraron descripciones válidas para los roles del usuario.' });

                     mostrarAlerta({
                        text: 'No se pudieron determinar tus roles. Contacta al administrador.',
                        icon: 'warning',
                        title: 'Error de Rol',
                        showConfirmButton: true,
                        confirmButtonText: 'OK',
                        customClass: { popup: 'mi-alerta-fondo-rojo' }
                    });
                     await logout();
                }

            } else {
                // No se encontraron datos de usuario en sgss/catalogos/usuarios/{uid}
                console.warn("❌ [DB]: No se encontraron datos completos de usuario en DB para:", user.uid, "Redirigiendo a login.");
                mostrarAlerta({
                    text: 'Tus datos de usuario no están completos en el sistema. Contacta al administrador.',
                    icon: 'warning',
                    title: 'Datos de Usuario Incompletos',
                    showConfirmButton: true,
                    confirmButtonText: 'OK',
                    customClass: { popup: 'mi-alerta-fondo-rojo' }
                });
                await logout();
            }
        } catch (error) {
            console.error("❌ [Catch]: Error al leer datos completos del usuario o roles:", error);
            mostrarAlerta({
                text: 'Error al obtener tu información de usuario. Por favor, intenta de nuevo.',
                icon: 'error',
                title: 'Error de Datos de Usuario',
                showConfirmButton: true,
                confirmButtonText: 'OK',
                customClass: { popup: 'mi-alerta-fondo-rojo' }
            });
            await logout();
        }
    } else {
        // No hay usuario autenticado o el usuario cerró sesión
        console.log("👋 [Auth]: No hay usuario autenticado. Mostrando formulario de login.");
        if (loginContainer) loginContainer.style.display = 'block';
        if (appContent) appContent.style.display = 'none';
        if (logoutButtonElement) logoutButtonElement.style.display = 'none';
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
                // ❌ SE ELIMINA el signInWithEmailAndPassword directo.
                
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
            // ❌ Se eliminaron los cases específicos de 'auth/' (user-not-found, wrong-password, etc.) 
            // ya que ahora la Cloud Function devuelve un error genérico de credenciales.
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
        allowOutsideClick: false, // No permite cerrar haciendo clic fuera
        allowEscapeKey: false,    // No permite cerrar con la tecla ESC
        
        // Función para validar el input antes de enviar
        preConfirm: (code) => {
            if (!code || code.length !== 6 || isNaN(code)) {
                Swal.showValidationMessage(`Introduce un código válido de 6 dígitos.`);
                return false;
            }
            return code; // Devuelve el código ingresado para ser usado en el then()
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
            // Usando la instancia modular que inicializaste: functionsInstance
            const callable = httpsCallable(functionsInstance, 'verify2FACode'); 
            let verifyResponse;
            
            try {
                verifyResponse = await callable({ email, code: enteredCode });
            } catch (error) {
                // Manejo de errores de conexión o errores HTTP lanzados por la CF
                console.error("Error al llamar a verify2FACode:", error);
                Swal.close();
                mostrarAlerta({ 
                    icon: 'error', 
                    title: 'Error de Red', 
                    text: 'Problema de conexión al verificar el código.' 
                });
                return;
            }

            Swal.close(); // Cierra el spinner "Verificando Código..."

            if (verifyResponse.data.success) {
                // 2. ✅ CÓDIGO CORRECTO: Realizamos el login final con Firebase Auth
                try {
                    // Usamos las credenciales almacenadas en los inputs para el signIn
                    await signInWithEmailAndPassword(auth, loginEmailInput.value, loginPasswordInput.value);
                    
                    // Si el signIn es exitoso, el onAuthStateChanged listener se encargará de la redirección.
                    // Opcionalmente, puedes mostrar una alerta de éxito aquí:
                    // mostrarAlerta({ icon: 'success', title: 'Acceso Exitoso', text: 'Bienvenido.' });
                    
                } catch (e) {
                    console.error("Error en el signIn final después del 2FA:", e);
                    mostrarAlerta({ 
                        icon: 'error', 
                        title: 'Error de Sesión', 
                        text: 'El código era correcto, pero falló el inicio de sesión final. Intente de nuevo.' 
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
                
                // Vuelve a mostrar el prompt para ingresar el código, permitiendo el reintento
                // Se debe reintentar con el mismo email y inputs originales.
                promptFor2FACode(functionsInstance,email, loginEmailInput, loginPasswordInput); 
            }
        }
    });
}