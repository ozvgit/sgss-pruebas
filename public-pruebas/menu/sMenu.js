// menu 2.0.js

// ==============================================
// 1. Importaciones de Firebase y configuración
// ==============================================

// Importa funciones específicas de Firebase Functions (para llamadas HTTPS)
import { getFunctions, httpsCallable } from 'https://www.gstatic.com/firebasejs/9.23.0/firebase-functions.js';

// Importa la configuración y la función de inicialización de Firebase
import { initializeFirebase, firebaseConfig } from '../scripts/sConfig.js'; 
// Importa módulos individuales de Firebase Auth (Autenticación: monitoreo de estado y cierre de sesión)
import { onAuthStateChanged, signOut } from 'https://www.gstatic.com/firebasejs/9.23.0/firebase-auth.js';
// Importa módulos individuales de Firebase Realtime Database (referencias, actualización, obtención, establecimiento, listener de valor y eliminación)
import { ref, update, get,set, onValue, remove  } from 'https://www.gstatic.com/firebasejs/9.23.0/firebase-database.js';

// Importa funciones de sesionManager para el control de la sesión (deslogueo, manejo de cierre, temporizador, actividad y obtención de ID de sesión)
import {      desloguearUsuario, 
    manejarSesionCerrada, 
    iniciarTemporizador, 
    actualizarActividadUsuario, obtenerIdSesion  } from '../scripts/sesionManager.js'; 

// Importa imágenes de la interfaz de usuario
import { interfaceImages } from '../scripts/mainUI.js'; 

// Obtener las instancias de auth, database y app inicializadas
const { auth, database, app } = initializeFirebase();
// ID del elemento donde se mostrará el temporizador de sesión
const ID_ELEMENTO_TEMPORIZADOR = 'sessionTimer';
// Obtener la instancia de Firebase Functions
const functions = getFunctions(app);
// URL de fondo predeterminada para la interfaz (primera imagen del array)
const defaultBackgroundUrl = interfaceImages[0].url;

// Preferencias de interfaz: Función para obtener las preferencias actuales desde localStorage o usar predeterminadas
function obtenerPreferenciasActuales() {
    try {
        const preferenciasGuardadas = localStorage.getItem('interfazPreferencias');
        if (preferenciasGuardadas) {
            // Combina las preferencias guardadas con las predeterminadas
            return { ...getDefaultPreferences(), ...JSON.parse(preferenciasGuardadas) };
        }
    } catch (error) {
        console.error('Error al cargar preferencias de interfaz desde localStorage:', error);
    }
    // Retorna las preferencias predeterminadas si no hay guardadas o si hay un error
    return getDefaultPreferences();
}

// Preferencias de interfaz: Definición de valores predeterminados
function getDefaultPreferences() {
    return {
        temaOscuro: false,
        tamanoFuente: 'medium',
        mostrarNotificaciones: true,
        fondoImagenUrl: defaultBackgroundUrl,
        logoTitleContainerColor: 'transparent'
    };
}

// Preferencias de interfaz: Aplicar los estilos al cuerpo del documento y elementos específicos
function aplicarPreferencias(preferencias) {
    const body = document.body;
    const tituloPrincipalElement = document.getElementById('tituloPrincipal');
    
    // Aplica el tema oscuro
    if (preferencias.temaOscuro) {
        body.classList.add('tema-oscuro');
    } else {
        body.classList.remove('tema-oscuro');
    }
    // Aplica el tamaño de fuente
    body.classList.remove('fuente-small', 'fuente-medium', 'fuente-large');
    body.classList.add(`fuente-${preferencias.tamanoFuente}`);
    
    // Aplica la imagen de fondo con sus estilos
    if (preferencias.fondoImagenUrl) {
        body.style.backgroundImage = `url('${preferencias.fondoImagenUrl}')`;
        body.style.backgroundSize = 'cover';
        body.style.backgroundRepeat = 'no-repeat';
        body.style.backgroundPosition = 'center center';
        body.style.backgroundAttachment = 'fixed'; // Hace que el fondo se quede fijo al hacer scroll
    } else {
        body.style.backgroundImage = 'none';
    }
    
    // Aplica el color del contenedor del título/logo
    if (tituloPrincipalElement) {
        tituloPrincipalElement.style.backgroundColor = preferencias.logoTitleContainerColor || 'transparent';
    }
    console.log('Preferencias de interfaz aplicadas:', preferencias);
}


// =====================================================================
// ✅ ADECUACIÓN: FUNCIÓN PRINCIPAL DE MENÚ UNIFICADA (Admin/Mantto)
// Se eliminó toda la lógica de roles (switch) y se generó un único menú.
// =====================================================================
function mostrarMenu(datosUsuario) {
    console.log("Generando Menú Único...");
    const menuElement = document.getElementById('menu');
    if (!menuElement) {
        console.error("Elemento #menu no encontrado en el DOM.");
        return;
    }


        // 🚩 1. IDENTIFICACIÓN Y LIMPIEZA DEL ROL (CORRECCIÓN CRÍTICA)
        const rolUsuarioCrudo = datosUsuario && datosUsuario.rol ? datosUsuario.rol : '';

        // 💥 CORRECCIÓN: Usa .toLowerCase() Y .trim() para asegurar una cadena limpia
        const rolUsuario = rolUsuarioCrudo.toLowerCase().trim(); 

        const esAdmin = rolUsuario === 'admin';

        console.warn(`[DEBUG ROL] Valor crudo: '${rolUsuarioCrudo}'`);
        console.warn(`[DEBUG ROL] Valor limpio: '${rolUsuario}'`);
        console.warn(`[DEBUG ROL] ¿Es Admin? ${esAdmin}`); // Esto DEBE ser 'true' si el rol es 'admin'


    // 2. FRAGMENTACIÓN DEL HTML

    // A. Inicio del Módulo de Catálogos (incluye Administrativos y Operativos)
    let moduloCatalogosInicio = 
    `<li class="menu-item has-submenu">
        <span>
            Módulo de Catálogos
            <i class="fas fa-chevron-down menu-icon"></i>
        </span>
        <ul class="submenu">
            <li class="menu-item has-submenu">
                <span>
                    Catálogos Administrativos
                    <i class="fas fa-chevron-right menu-icon"></i>
                </span>
                <ul class="submenu nested-submenu">
                    <li><a href="../../Catalogos/cUsuarios.html">Usuarios</a></li>
                    <li><a href="../../Catalogos/cEstatus.html">Estatus</a></li>
                </ul>
            </li>
            <li class="menu-item has-submenu">
                <span>
                    Catálogos Operativos
                    <i class="fas fa-chevron-right menu-icon"></i>
                </span>
                <ul class="submenu nested-submenu">
                    <li><a href="../../Catalogos/Operativos/cZonasHabitacionales.html">Zonas Habitacionales</a></li>
                </ul>
            </li>`;
            
    // B. Submenú de Catálogos Soporte (CONDICIONAL)
    let moduloCatalogosSoporte = 
            `<li class="menu-item has-submenu">
                <span>
                    Catálogos Soporte
                    <i class="fas fa-chevron-right menu-icon"></i>
                </span>
                <ul class="submenu nested-submenu">
                    <li><a href="../../Catalogos/cEscuelas.html">Parámetros</a></li>
                    <li><a href="../../Catalogos/cEscuelas.html">Log</a></li>
                </ul>
            </li>`;
            
    // C. Cierre del Módulo de Catálogos principal
    let moduloCatalogosCierre = 
        `</ul>
    </li>`;

    // D. Otros Módulos (Monitoreo, Administración, Residentes)
    let otrosModulos = 
    `
        <li class="menu-item has-submenu">
            <span>
                Módulo de Monitoreo
                <i class="fas fa-chevron-down menu-icon"></i>
            </span>
            <ul class="submenu">
                <li class="menu-item has-submenu">
                    <span>
                        Reportes
                        <i class="fas fa-chevron-right menu-icon"></i>
                    </span>
                    <ul class="submenu nested-submenu">
                        <li><a href="../../Catalogos/cUsuarios.html">Visitas</a></li>
                    </ul>
                </li>
            </ul>
        </li>
        <li class="menu-item has-submenu">
            <span>
                Módulo de Administración
                <i class="fas fa-chevron-down menu-icon"></i>
            </span>
            <ul class="submenu">
                <li>
                    <a href="../../Ventas/ventas.html">Gestión Residentes</a>
                </li>
            </ul>
        </li>
        <li class="menu-item has-submenu">
            <span>
                Módulo de Residentes
                <i class="fas fa-chevron-down menu-icon"></i>
            </span>
            <ul class="submenu">
                <li>
                    <a href="../../Ventas/ventas.html">Genera QR</a>
                </li>
            </ul>
        </li> 
    `;

    // 3. CONSTRUCCIÓN CONDICIONAL DEL MENÚ
    let menuPrincipal = moduloCatalogosInicio;

    if (!esAdmin) {
        // Añadir el Módulo de Soporte SOLO si NO es Admin (ej. es Mantto u otro)
        console.log("Incluyendo Catálogos Soporte (Rol NO Admin).");
        menuPrincipal += moduloCatalogosSoporte;
    } else {
        console.log("Excluyendo Catálogos Soporte (Rol Admin).");
    }
    
    // Cierra el módulo de Catálogos y añade el resto del menú
    menuPrincipal += moduloCatalogosCierre;
    menuPrincipal += otrosModulos;


    // 4. INSERCIÓN FINAL
    let menuHtml = 
    `<nav id="main-navigation" class="tron-menu">
        <ul>
            ${menuPrincipal}
        </ul>
    </nav>`;

    menuElement.innerHTML = menuHtml;

    // ... EL RESTO DE LA LÓGICA DE MANEJO DE EVENTOS (listeners) SE MANTIENE IGUAL ...
    const mainNavigation = document.getElementById('main-navigation');
    const menuParents = mainNavigation.querySelectorAll('.menu-item.has-submenu');
    menuParents.forEach(parentItem => {
        const clickableArea = parentItem.querySelector('span');
        if (clickableArea) {
            clickableArea.addEventListener('click', function(event) {
                if (event.target.tagName !== 'A' && !event.target.closest('a')) {
                    event.preventDefault();
                    event.stopPropagation();
                    parentItem.parentElement.querySelectorAll('.menu-item.active').forEach(sibling => {
                        if (sibling !== parentItem) {
                            sibling.classList.remove('active');
                            sibling.querySelectorAll('.active').forEach(nestedActive => nestedActive.classList.remove('active'));
                        }
                    });
                    parentItem.classList.toggle('active');
                }
            });
        }
    });

    document.addEventListener('click', function(event) {
        if (mainNavigation && !mainNavigation.contains(event.target)) {
            mainNavigation.querySelectorAll('.menu-item.active').forEach(item => {
                item.classList.remove('active');
                item.querySelectorAll('.active').forEach(nestedActive => nestedActive.classList.remove('active'));
            });
        }
    });

    const btnVolver = document.getElementById('btnVolver');
    if (btnVolver) {
        btnVolver.addEventListener('click', async function() {
            // Lógica para cerrar sesión
        });
    }
}

// Muestra el nombre y los roles del usuario en la interfaz
function mostrarDatosUsuario(datosUsuario) {
    const nombreUsuarioElement = document.getElementById('nombreUsuario');
    const rolesUsuarioElement = document.getElementById('rolesUsuario');
    
    // Muestra el nombre
    if (nombreUsuarioElement && datosUsuario && datosUsuario.nombre) {
        nombreUsuarioElement.textContent = `Nombre: ${datosUsuario.nombre}`;
    } else {
        if (nombreUsuarioElement) nombreUsuarioElement.textContent = `Nombre: No disponible`;
    }
    
    // ✅ ADECUACIÓN: Se simplificó la lógica de roles en la interfaz (aún muestra los roles guardados)
    if (rolesUsuarioElement && datosUsuario && datosUsuario.roles) {
        let rolesSelect = '<select>';
        datosUsuario.roles.forEach(rol => {
            if (rol) {
                rolesSelect += `<option value="${rol}">${rol}</option>`;
            }
        });
        rolesSelect += '</select>';
        rolesUsuarioElement.innerHTML = rolesSelect;
    } else {
        if (rolesUsuarioElement) rolesUsuarioElement.innerHTML = '<select><option>No hay roles</option></select>';
    }
}


// ==============================================
// 2. Funciones relacionadas con FCM (ELIMINADAS)
// (Se eliminaron completamente las funciones y variables de FCM)
// ==============================================

// Callback para manejar el modo de solo consulta (ej. deshabilitar botones de edición)
const soloConsultaCallback = (modoSoloConsulta) => {
    // Lógica para deshabilitar botones de edición, eliminación, etc.
    console.log(`Modo solo consulta: ${modoSoloConsulta}`);
    if (modoSoloConsulta) {
        // Por ejemplo, deshabilita los botones de agregar/editar
        const btnAgregar = document.getElementById('btnAgregar');
        if (btnAgregar) btnAgregar.disabled = true;
    }
};

// Callback para redirigir al usuario al menú principal (o la página anterior)
const volverMenuCallback = () => {
    // Lógica para redirigir al usuario al menú principal
    console.log('Volviendo al menú anterior...');
    window.location.href = './principal.html'; // Ajusta esta ruta si es necesario
};

// Función de utilidad para mostrar alertas usando SweetAlert2 (si está disponible)
function mostrarAlerta(Ptitulo, Pmensaje, Picono) {
    if (typeof Swal !== 'undefined') {
        Swal.fire({
            title: Ptitulo,
            text: Pmensaje,
            icon: Picono,
            confirmButtonText: 'Entendido'
        });
    } else {
        console.warn('SweetAlert2 no disponible, usando console.log para notificaciones.');
        console.log(`${Ptitulo}: ${Pmensaje}`);
    }
}


// ==============================================
// 3. Lógica Principal al Cargar el DOM
// ==============================================

document.addEventListener('DOMContentLoaded', () => {
    // Bloque para evitar que el usuario regrese a la página anterior con el botón de "atrás" del navegador
    window.history.pushState(null, "", window.location.href);
    // Listener para el evento de "atrás" (popstate)
    window.addEventListener('popstate', async (event) => {
        // Vuelve a empujar el estado para mantener al usuario en la página
        window.history.pushState(null, "", window.location.href);

        // Muestra una alerta de confirmación antes de forzar el cierre de sesión
        const result = await Swal.fire({
            title: '¿Quieres cerrar sesión?',
            text: "La sesión se cerrará automáticamente si intentas regresar.",
            icon: 'warning',
            showCancelButton: true,
            confirmButtonColor: '#3085d6',
            cancelButtonColor: '#d33',
            confirmButtonText: 'Sí, cerrar sesión',
            cancelButtonText: 'Cancelar'
        });

        if (result.isConfirmed) {
            console.log("Intento de regresar detectado y confirmado. Cerrando sesión...");
            // Llama a la función para cerrar sesión de Firebase y limpiar datos
            await desloguearUsuario();
        }
    });

    let listenersConfigurados = false;
    const menuElement = document.getElementById('menu');
    // Limpia el contenido del menú al inicio
    if (menuElement) {
        menuElement.innerHTML = '';
    }

    // Listener del estado de autenticación de Firebase
    onAuthStateChanged(auth, async (user) => {
        if (user) {
            console.log('Firebase: Usuario autenticado:', user.uid, user.email);
            const miSesionId = obtenerIdSesion();
            localStorage.setItem('sesionId', miSesionId); // Guarda el ID de la sesión local

            try {
                // Lógica para el manejo de sesiones concurrentes
                // 1. Obtener todas las sesiones existentes para este usuario
                const sesionesRef = ref(database, 'sesiones');
                const sesionesSnapshot = await get(sesionesRef);
                let sesionesUsuario = [];

                if (sesionesSnapshot.exists()) {
                    sesionesSnapshot.forEach((childSnapshot) => {
                        // Si el valor (UID) de la sesión coincide con el usuario actual
                        if (childSnapshot.val() === user.uid) {
                            sesionesUsuario.push(childSnapshot.key);
                        }
                    });
                }

                // 2. Eliminar sesiones anteriores (para asegurar una sola sesión activa)
                await Promise.all(sesionesUsuario.map(async (sesionId) => {
                    if (sesionId !== miSesionId) {
                        const sesionRef = ref(database, `sesiones/${sesionId}`);
                        await remove(sesionRef); // Elimina la sesión antigua
                    }
                }));

                // 3. Registrar la sesión actual en la base de datos
                await set(ref(database, `sesiones/${miSesionId}`), user.uid);
                console.log("Sesión registrada en la base de datos con ID:", miSesionId);

                // 4. Listener para el cierre de sesión remoto
                onValue(ref(database, `sesiones/${miSesionId}`), (snapshot) => {
                    if (!snapshot.exists()) {
                        console.log("Sesión eliminada. Cerrando sesión...");
                        manejarSesionCerrada(); // Función que cierra la sesión localmente
                    }
                });

                // Iniciar o reiniciar el temporizador de inactividad
                iniciarTemporizador(ID_ELEMENTO_TEMPORIZADOR, () => desloguearUsuario());
                console.log("sali SiniciarTemporizador...");
                // Agrega los listeners de actividad para reiniciar el temporizador
                document.addEventListener('mousemove', actualizarActividadUsuario);
                document.addEventListener('keydown', actualizarActividadUsuario);

                let datosUsuario = null;
                const storedDatosUsuario = localStorage.getItem('datosUsuario');
                console.log("storedDatosUsuario...",storedDatosUsuario);

                if (storedDatosUsuario) {
                    try {
                        datosUsuario = JSON.parse(storedDatosUsuario);
                    } catch (e) {
                        console.error("Error al parsear datos de usuario de localStorage:", e);
                        datosUsuario = null;
                    }
                }
                
                if (!datosUsuario || !datosUsuario.uid || datosUsuario.uid !== user.uid) {
                    console.warn('Datos de usuario de localStorage faltantes o no coinciden. Redirigiendo a index.html para recargar...');
                    await desloguearUsuario(); // Forzar cierre y redirección
                    return;
                }
                const rolGuardado = localStorage.getItem('usuarioRol');

                if (rolGuardado) {
                    // Asegura que el objeto 'datosUsuario' tenga la propiedad 'rol'
                    // Esto es CRÍTICO para que mostrarMenu funcione.
                    datosUsuario.rol = rolGuardado; 
                    console.log(`[MENU INIT] Inyectando rol: ${datosUsuario.rol} al objeto datosUsuario.`);
                } else {
                    // Si por alguna razón no está, forzar la salida
                    console.warn('Rol de usuario no encontrado en localStorage. Forzando cierre de sesión.');
                    await desloguearUsuario();
                    return;
                }
                // Cargar y aplicar preferencias de interfaz
                const preferencias = obtenerPreferenciasActuales();
                aplicarPreferencias(preferencias);

                // Mostrar datos y menú (Menú ahora es unificado)
                mostrarDatosUsuario(datosUsuario);
                mostrarMenu(datosUsuario);

            } catch (error) {
                console.error("Error en la lógica principal al cargar el menú:", error);
                mostrarAlerta('Error Crítico', 'Ocurrió un error al cargar tu sesión. Intentando cerrar sesión...', 'error');
                await desloguearUsuario();
            }
        } else {
            console.log('Firebase: No hay usuario. Redirigiendo a index.html');
            // Manejar la redirección solo si no es la página de acceso
            if (!window.location.pathname.includes('index.html')) {
                window.location.href = '../index.html';
            }
        }
    });

    // Inicializar listeners relacionados con la interfaz de usuario (se mantienen)
    const menuHamburger = document.getElementById('menu-hamburger');
    if (menuHamburger) {
        menuHamburger.addEventListener('click', function() {
            const mainNavigation = document.getElementById('main-navigation');
            if (mainNavigation) {
                mainNavigation.classList.toggle('open');
            }
            this.classList.toggle('active'); // Opcional: para cambiar el icono de la hamburguesa
        });
    }
});