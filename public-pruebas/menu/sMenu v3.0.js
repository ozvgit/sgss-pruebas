// sMenu.js - v2.16 (Session Monitoring & Inactivity Timer)

// ==============================================
// 1. Importaciones de Firebase y configuración
// ==============================================

import { getFunctions, httpsCallable } from 'https://www.gstatic.com/firebasejs/9.23.0/firebase-functions.js';
import { initializeFirebase, firebaseConfig } from '../scripts/sConfig.js'; 
import { onAuthStateChanged } from 'https://www.gstatic.com/firebasejs/9.23.0/firebase-auth.js';
// Las funciones de DB y SignOut ya no son necesarias aquí, se manejan en sesionManager.js

import { desloguearUsuario, 
         iniciarTemporizador, 
         actualizarActividadUsuario, 
         setupTabMonitoring,
         registrarSesionActiva,
         setupVisibilityChange
} from '../scripts/sesionManager.js'; 

import { interfaceImages } from '../scripts/mainUI.js';
import { aplicarPreferencias, obtenerPreferenciasActuales } from '../scripts/sInterfaz.js';

const { auth, database, app } = initializeFirebase();
const ID_ELEMENTO_TEMPORIZADOR = 'sessionTimer';
const functions = getFunctions(app);
const defaultBackgroundUrl = interfaceImages[0].url;

function mostrarMenu(datosUsuario) {
    console.log("Generando Menú Único...");
    const menuElement = document.getElementById('menu');
    if (!menuElement) {
        console.error("Elemento #menu no encontrado en el DOM.");
        return;
    }

    const rolUsuarioCrudo = datosUsuario && datosUsuario.rol ? datosUsuario.rol : '';
    const rolUsuario = rolUsuarioCrudo.toLowerCase().trim(); 
    const esAdmin = rolUsuario === 'admin';
    const esMantto = rolUsuario === 'mantto';

    console.warn(`[DEBUG ROL] Valor crudo: '${rolUsuarioCrudo}'`);
    console.warn(`[DEBUG ROL] Valor limpio: '${rolUsuario}'`);
    console.warn(`[DEBUG ROL] ¿Es Admin? ${esAdmin}`);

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
                    <li><a href="/gestion-usuarios">Usuarios</a></li>
                    ${esMantto ? '<li><a href="/gestion-estatus">Estatus</a></li>' : ''}
                </ul>
            </li>
            <li class="menu-item has-submenu">
                <span>
                    Catálogos Operativos
                    <i class="fas fa-chevron-down menu-icon"></i>
                </span>
                <ul class="submenu nested-submenu">
                    <li><a href="/zonas-habitacionales">Zonas Habitacionales</a></li>
                </ul>
            </li>`;
            
    let moduloCatalogosSoporte = 
            `<li class="menu-item has-submenu">
                <span>
                    Catálogos Soporte
                    <i class="fas fa-chevron-right menu-icon"></i>
                </span>
                <ul class="submenu nested-submenu">
                    <li><a href="/gestion-parametros">Parámetros</a></li>
                    <li><a href="/gestion-logs">Log</a></li>
                </ul>
            </li>`;
            
    let moduloCatalogosCierre = 
        `</ul>
    </li>`;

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
                        <li><a href="/reporte-visitas">Visitas</a></li>
                    </ul>
                </li>
            </ul>
        </li>`;

    otrosModulos += `
        <li class="menu-item has-submenu">
            <span>
                Módulo de Administración
                <i class="fas fa-chevron-down menu-icon"></i>
            </span>
            <ul class="submenu">
                <li>
                    <a href="/gestion-residentes">Gestión Residentes</a>
                </li>
            </ul>
        </li>`;

    if (!esAdmin) {
        otrosModulos += `
        <li class="menu-item has-submenu">
            <span>
                Módulo de Residentes
                <i class="fas fa-chevron-down menu-icon"></i>
            </span>
            <ul class="submenu">
                <li>
                    <a href="/generar-qr">Genera QR</a>
                </li>
            </ul>
        </li> 
    `;
    }

    let menuPrincipal = moduloCatalogosInicio;

    if (!esAdmin) {
        console.log("Incluyendo Catálogos Soporte (Rol NO Admin).");
        menuPrincipal += moduloCatalogosSoporte;
    } else {
        console.log("Excluyendo Catálogos Soporte (Rol Admin).");
    }
    
    menuPrincipal += moduloCatalogosCierre;
    menuPrincipal += otrosModulos;

    let menuHtml = 
    `<nav id="main-navigation" class="tron-menu">
        <ul>
            ${menuPrincipal}
        </ul>
    </nav>`;

    menuElement.innerHTML = menuHtml;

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

}

function mostrarDatosUsuario(datosUsuario) {
    const nombreUsuarioElement = document.getElementById('nombreUsuario');
    const rolesUsuarioElement = document.getElementById('rolesUsuario');
    
    if (nombreUsuarioElement && datosUsuario && datosUsuario.nombre) {
        nombreUsuarioElement.textContent = `Nombre: ${datosUsuario.nombre}`;
    } else {
        if (nombreUsuarioElement) nombreUsuarioElement.textContent = `Nombre: No disponible`;
    }
    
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

document.addEventListener('DOMContentLoaded', () => {
    window.history.pushState(null, "", window.location.href);

    // Inicializa el monitoreo de pestañas del mismo navegador.
    setupTabMonitoring(desloguearUsuario); 
    
    window.addEventListener('popstate', async (event) => {
        window.history.pushState(null, "", window.location.href);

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
            await desloguearUsuario('intento_regresar');
        }
    });

    const menuElement = document.getElementById('menu');
    if (menuElement) {
        menuElement.innerHTML = '';
    }

    onAuthStateChanged(auth, async (user) => {
        if (user) {
            console.log('Firebase: Usuario autenticado:', user.uid, user.email);
            
            try {
                // 1. REGISTRAR Y MONITOREAR LA SESIÓN ACTIVA
                await registrarSesionActiva(user.uid);

                // 2. INICIO DE TEMPORIZADOR Y LISTENERS DE INACTIVIDAD
                iniciarTemporizador(ID_ELEMENTO_TEMPORIZADOR, desloguearUsuario);
                
                // Envolvemos la función para pasar los parámetros requeridos por sesionManager.js
                const activityHandler = () => actualizarActividadUsuario(ID_ELEMENTO_TEMPORIZADOR, desloguearUsuario);
                document.addEventListener('mousemove', activityHandler); 
                document.addEventListener('keydown', activityHandler); 

                // 2.1 INICIO DEL MONITOR DE VISIBILIDAD DE PESTAÑA
                setupVisibilityChange(ID_ELEMENTO_TEMPORIZADOR, desloguearUsuario);

                // 3. VALIDACIÓN CRÍTICA DE DATOS DE USUARIO
                let datosUsuario = null;
                const rolGuardado = localStorage.getItem('usuarioRol');
                const storedDatosUsuario = localStorage.getItem('datosUsuario');
                const dataLoadAttempt = localStorage.getItem('dataLoadAttempt');

                if (storedDatosUsuario) {
                    try {
                        datosUsuario = JSON.parse(storedDatosUsuario);
                    } catch (e) {
                        console.error("Error al parsear datos de usuario de localStorage:", e);
                        datosUsuario = null;
                    }
                }
                
                if (!datosUsuario || !datosUsuario.uid || datosUsuario.uid !== user.uid || !rolGuardado) {
                    if (!dataLoadAttempt) {
                        console.warn('Datos de sesión incompletos. Intentando recargar datos...');
                        localStorage.setItem('dataLoadAttempt', 'true');
                        window.location.href = '../index.html'; 
                        return;
                    } else {
                        console.error('Fallo persistente en la carga de datos. Forzando cierre completo.');
                        localStorage.removeItem('dataLoadAttempt');
                        await desloguearUsuario();
                        return;
                    }
                }
                
                localStorage.removeItem('dataLoadAttempt'); 
                
                datosUsuario.rol = rolGuardado; 
                console.log(`[MENU INIT] Inyectando rol: ${datosUsuario.rol} al objeto datosUsuario.`);
                
                const preferencias = obtenerPreferenciasActuales();
                aplicarPreferencias(preferencias);

                mostrarDatosUsuario(datosUsuario);
                mostrarMenu(datosUsuario);

            } catch (error) {
                console.error("Error en la lógica principal al cargar el menú:", error);
                mostrarAlerta('Error Crítico', 'Ocurrió un error al cargar tu sesión. Intentando cerrar sesión...', 'error');
                await desloguearUsuario();
            }
        } else {
            console.log('Firebase: No hay usuario. Redirigiendo a index.html');
            if (!window.location.pathname.includes('index.html')) {
                window.location.href = '../index.html';
            }
        }
    });

    const menuHamburger = document.getElementById('menu-hamburger');
    if (menuHamburger) {
        menuHamburger.addEventListener('click', function() {
            const mainNavigation = document.getElementById('main-navigation');
            if (mainNavigation) {
                mainNavigation.classList.toggle('open');
            }
            this.classList.toggle('active');
        });
    }

    // Listener para el botón de cerrar sesión
    const btnVolver = document.getElementById('btnVolver');
    if (btnVolver) {
        btnVolver.addEventListener('click', async () => {
            await desloguearUsuario('cierre_manual');
        });
    }
});
