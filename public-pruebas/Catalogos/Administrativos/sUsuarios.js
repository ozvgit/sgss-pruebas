// js/sUsuarios.js

// ===========================================
// 1. Importaciones de Firebase y configuración
// ===========================================
import { initializeApp } from 'https://www.gstatic.com/firebasejs/9.23.0/firebase-app.js';
import { getAuth, onAuthStateChanged } from 'https://www.gstatic.com/firebasejs/9.23.0/firebase-auth.js';
import { getDatabase, ref, get, set, remove, onValue } from 'https://www.gstatic.com/firebasejs/9.23.0/firebase-database.js';
import { getFunctions, httpsCallable } from "https://www.gstatic.com/firebasejs/9.23.0/firebase-functions.js";
// Importa la configuración de Firebase
import { firebaseConfig } from '../../scripts/sConfig.js';
import { mostrarAlerta, cerrarAlerta, mostrarConfirmacion } from '../../scripts/sUtils.js';

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const database = getDatabase(app);
// --- CAMBIO IMPORTANTE: Inicializamos la instancia de Cloud Functions ---
//const functions = getFunctions(app);
const functions = getFunctions(app, 'us-central1');

// Importaciones de sesionManager.js y Paginacion.js
import { sessionManager } from '../../scripts/sesionManager.js';
import { interfaceImages } from '../../scripts/mainUI.js';
import {
    reiniciarPaginacionPorTipo,
    obtenerPaginaDeDatos,
    avanzarPagina,
    retrocederPagina
} from '../../scripts/Paginacion.js';


// --- Variables Globales y Referencias al DOM (Nombres en Español) ---
let uidCreadorActual = null;
let idUsuarioEditando = null;
let _todosLosUsuariosOriginales = [];
let _usuariosFiltradosActuales = [];
let _usuariosFiltradosParaExportar = [];

let ESTATUS_ACTIVO_MAP_ID_TO_DESC = {};
let ESTATUS_ACTIVO_MAP_DESC_TO_ID = {};
let estatusActivoDisponibles = [];

let ROLES_MAP_ID_TO_DESC = {};
let ROLES_MAP_DESC_TO_ID = {};
let rolesDisponibles = [];
let ZONAS_MAP_ID_TO_NOMBRE = {};
let zonasDisponibles = [];
let zonaHabitacionalSeleccionada = null;

let estatusActivoLoadingPromise = null;
let rolesLoadingPromise = null;
let usuariosCargadosCompletamente = false;
const defaultBackgroundUrl = interfaceImages[0].url;


// ===========================================
// 2. Lógica principal, envuelta en DOMContentLoaded
// ===========================================
document.addEventListener('DOMContentLoaded', () => {
    const seccionCrudUsuarios = document.getElementById('seccion-crud-usuarios');
    const btnAgregarUsuario = document.getElementById('btnAgregarUsuario');
    const btnExportarExcelUsuarios = document.getElementById('btnExportarExcelUsuarios');
    const btnCargaMasivaUsuarios = document.getElementById('btnCargaMasivaUsuarios');
    const subirArchivoUsuarios = document.getElementById('subirArchivoUsuarios');

    const contenedorFormularioUsuario = document.getElementById('contenedorFormularioUsuario');
    const tituloFormularioUsuario = document.getElementById('tituloFormularioUsuario');
    const formularioUsuario = document.getElementById('formularioUsuario');
    const idUsuarioInput = document.getElementById('idUsuario');
    const emailUsuarioInput = document.getElementById('emailUsuario');
    const nombreUsuarioInput = document.getElementById('nombreUsuario');
    const estatusUsuarioSelect = document.getElementById('estatusUsuario');
    const rolesUsuarioSelect = document.getElementById('rolesUsuario');
    const btnGuardarUsuario = document.getElementById('btnGuardarUsuario');
    const btnCancelarFormularioUsuario = document.getElementById('btnCancelarFormularioUsuario');

    //let fcmTokenInput;
    //let fechaUltimoCambioPassInput;

    const inputBusquedaUsuarios = document.getElementById('inputBusquedaUsuarios');
    const filtroEstatusBusquedaUsuarios = document.getElementById('filtroEstatusBusquedaUsuarios');
    const filtroRolBusquedaUsuarios = document.getElementById('filtroRolBusquedaUsuarios');
    const contenedorTarjetasUsuarios = document.getElementById('contenedorTarjetasUsuarios');
    const mensajeCargandoUsuarios = document.getElementById('mensajeCargandoUsuarios');
    const mensajeSinUsuarios = document.getElementById('mensajeSinUsuarios');

    const botonPaginaAnteriorUsuarios = document.getElementById('botonPaginaAnteriorUsuarios');
    const infoPaginaUsuarios = document.getElementById('infoPaginaUsuarios');
    const botonPaginaSiguienteUsuarios = document.getElementById('botonPaginaSiguienteUsuarios');

    const timerDisplay = document.getElementById('timer-value');

    let floatingButtonsContainer = document.querySelector('.floating-buttons-container');
    let btnVolver = document.getElementById('btnVolver');

    const tituloPrincipalElement = document.getElementById('tituloPrincipal');
    const bienvenidaUsuarioElement = document.querySelector('.bienvenida-con-logo');
    const contenedorResultadosBusqueda = document.querySelector('.contenedor-resultados-busqueda');

   // --- Asignación de Eventos ---
    if (btnAgregarUsuario) btnAgregarUsuario.addEventListener('click', () => mostrarFormularioUsuario());
    if (btnExportarExcelUsuarios) btnExportarExcelUsuarios.addEventListener('click', () => { /* Lógica de exportación */ });
    if (btnCargaMasivaUsuarios) btnCargaMasivaUsuarios.addEventListener('click', () => { /* Lógica de carga masiva */ });
    if (formularioUsuario) formularioUsuario.addEventListener('submit', guardarUsuario);
    if (btnCancelarFormularioUsuario) btnCancelarFormularioUsuario.addEventListener('click', ocultarFormularioUsuario);

    // --- Eventos de Búsqueda y Filtro ---
// --- Eventos de Búsqueda y Filtro (CÓDIGO CORREGIDO) ---
if (inputBusquedaUsuarios) inputBusquedaUsuarios.addEventListener('input', () => {
    console.log('[Filtro] Aplicando filtro por texto...');
    const usuariosFiltrados = aplicarFiltrosUsuarios(_todosLosUsuariosOriginales);
    reiniciarPaginacionYRenderizar(usuariosFiltrados);
});

if (filtroEstatusBusquedaUsuarios) filtroEstatusBusquedaUsuarios.addEventListener('change', () => {
    console.log('[Filtro] Aplicando filtro por estatus...');
    const usuariosFiltrados = aplicarFiltrosUsuarios(_todosLosUsuariosOriginales);
    reiniciarPaginacionYRenderizar(usuariosFiltrados);
});

if (filtroRolBusquedaUsuarios) filtroRolBusquedaUsuarios.addEventListener('change', () => {
    console.log('[Filtro] Aplicando filtro por rol...');
    const usuariosFiltrados = aplicarFiltrosUsuarios(_todosLosUsuariosOriginales);
    reiniciarPaginacionYRenderizar(usuariosFiltrados);
});
    botonPaginaAnteriorUsuarios.addEventListener('click', () => {
        // Validamos la variable antes de paginar.
        const datosValidos = Array.isArray(_usuariosFiltradosActuales) ? _usuariosFiltradosActuales : [];
        
        // Ahora, llamamos a retrocederPagina y capturamos su valor de retorno
        const { items, hayPaginaAnterior, hayPaginaSiguiente, paginaActual: currentP, totalPaginas: totalP } = 
            retrocederPagina('usuarios', datosValidos);
            
        renderizarTarjetasUsuarios(items);
        actualizarBotonesPaginacion(hayPaginaAnterior, hayPaginaSiguiente, currentP, totalP);
        });


    // Evento para el botón de PÁGINA SIGUIENTE
    botonPaginaSiguienteUsuarios.addEventListener('click', () => {
        // Validamos la variable antes de paginar.
        const datosValidos = Array.isArray(_usuariosFiltradosActuales) ? _usuariosFiltradosActuales : [];
        
        // Ahora, llamamos a avanzarPagina y capturamos su valor de retorno
        const { items, hayPaginaAnterior, hayPaginaSiguiente, paginaActual: currentP, totalPaginas: totalP } = 
            avanzarPagina('usuarios', datosValidos);
            
        renderizarTarjetasUsuarios(items);
        actualizarBotonesPaginacion(hayPaginaAnterior, hayPaginaSiguiente, currentP, totalP);
    });
    
    // Botón "Volver"
    if (btnVolver) {
        btnVolver.addEventListener('click', () => {
            window.history.back();
        });
    }
    
    /*
    function mostrarFormularioUsuario(usuario = null) {
    contenedorFormularioUsuario.style.display = 'flex';
    seccionCrudUsuarios.scrollIntoView({ behavior: 'smooth', block: 'start' });

    if (contenedorResultadosBusqueda) {
        contenedorResultadosBusqueda.style.display = 'none';
    }

    formularioUsuario.reset();
    idUsuarioInput.value = '';
    idUsuarioEditando = null;
    tituloFormularioUsuario.textContent = 'Agregar Nuevo Usuario';

    llenarSelectsCatalogos();

    for (let i = 0; i < rolesUsuarioSelect.options.length; i++) {
        rolesUsuarioSelect.options[i].selected = false;
    }

    if (floatingButtonsContainer) {
        floatingButtonsContainer.style.display = 'none';
    }

    /*
    if (!fcmTokenInput) {
        const fcmTokenDiv = document.createElement('div');
        fcmTokenDiv.classList.add('grupo-formulario');
        fcmTokenDiv.innerHTML = `
            <label for="fcmTokenUsuario">FCM Token:</label>
            <input type="text" id="fcmTokenUsuario" name="fcmTokenUsuario" readonly>
        `;
        document.querySelector('.acciones-formulario').before(fcmTokenDiv);
        fcmTokenInput = document.getElementById('fcmTokenUsuario');
        fcmTokenInput.style.width = '100%'; 
        fcmTokenInput.style.height = '60px';

        //const fechaUltimoCambioPassDiv = document.createElement('div');
        //fechaUltimoCambioPassDiv.classList.add('grupo-formulario');
        //fechaUltimoCambioPassDiv.innerHTML = `
        //    <label for="fechaUltimoCambioPassUsuario">Fecha Último Cambio de Contraseña:</label>
        //    <input type="text" id="fechaUltimoCambioPassUsuario" name="fechaUltimoCambioPassUsuario" readonly>
        //`;
        //document.querySelector('.acciones-formulario').before(fechaUltimoCambioPassDiv);
        //fechaUltimoCambioPassInput = document.getElementById('fechaUltimoCambioPassUsuario');
    }
    

    // Campos del formulario
    emailUsuarioInput.disabled = false; // Habilitar por defecto
    estatusUsuarioSelect.disabled = false;
    rolesUsuarioSelect.disabled = false;

    if (usuario) {
        idUsuarioEditando = usuario.id;
        tituloFormularioUsuario.textContent = `Editar Usuario: ${usuario.nombre}`;
        idUsuarioInput.value = usuario.id;
        emailUsuarioInput.value = usuario.correo;
        nombreUsuarioInput.value = usuario.nombre;
        estatusUsuarioSelect.value = usuario.id_estatus;

        if (usuario.roles) {
            for (let i = 0; i < rolesUsuarioSelect.options.length; i++) {
                rolesUsuarioSelect.options[i].selected = usuario.roles.includes(rolesUsuarioSelect.options[i].value);
            }
        }

        //fcmTokenInput.value = usuario.fcmToken || 'N/A';
        //fechaUltimoCambioPassInput.value = usuario.fechaUltimoCambioPass ? new Date(usuario.fechaUltimoCambioPass).toLocaleString() : 'N/A';

        // Deshabilitar campos clave para edición si el usuario es el actual
        if (usuario.id === uidCreadorActual) {
            emailUsuarioInput.disabled = true;
            estatusUsuarioSelect.disabled = true;
            rolesUsuarioSelect.disabled = true;
            Swal.fire('Atención', 'No puedes editar tu propio email, estatus o roles desde esta pantalla.', 'warning');
        }
    }
    } 
    */

function mostrarFormularioUsuario(usuario = null) {
    // Mostrar el contenedor del formulario y hacer scroll
    contenedorFormularioUsuario.style.display = 'flex';
    seccionCrudUsuarios.scrollIntoView({ behavior: 'smooth', block: 'start' });

    // Ocultar resultados de búsqueda si existen
    if (contenedorResultadosBusqueda) {
        contenedorResultadosBusqueda.style.display = 'none';
    }

    // Resetear valores por defecto para un nuevo usuario
    formularioUsuario.reset();
    idUsuarioInput.value = '';
    idUsuarioEditando = null;
    zonaHabitacionalSeleccionada = null;
    tituloFormularioUsuario.textContent = 'Agregar Nuevo Usuario';

    // Llenar selects de catálogos (Estatus y Roles)
    llenarSelectsCatalogos();

    // --- INICIO: Inyectar Select de Zona Habitacional ---
    let zonaUsuarioSelect = document.getElementById('zonaUsuario');
    if (!zonaUsuarioSelect) {
        const zonaDiv = document.createElement('div');
        zonaDiv.classList.add('grupo-formulario');
        zonaDiv.innerHTML = `
            <label for="zonaUsuario">Zona Habitacional:</label>
            <select id="zonaUsuario" disabled style="width: 100%; height: 40px; border: 1px solid #ccc; border-radius: 4px; padding: 5px; background-color: #e9ecef; color: #555;">
                <option value="">No aplica</option>
            </select>
        `;
        const accionesFormulario = document.querySelector('.acciones-formulario');
        if (accionesFormulario) accionesFormulario.before(zonaDiv);
        else formularioUsuario.appendChild(zonaDiv);
        
        zonaUsuarioSelect = document.getElementById('zonaUsuario');
    }
    // Poblar Select Zona
    zonaUsuarioSelect.innerHTML = '<option value="">No aplica</option>';
    zonasDisponibles.forEach(z => {
        const op = document.createElement('option');
        op.value = z.id;
        op.textContent = z.nombre;
        zonaUsuarioSelect.appendChild(op);
    });
    // Resetear valor inicial
    zonaUsuarioSelect.value = "";
    // --- FIN: Inyectar Select de Zona Habitacional ---

    // Limpiar TODAS las selecciones de roles antes de cargar (necesario para selects múltiples)
    for (let i = 0; i < rolesUsuarioSelect.options.length; i++) {
        rolesUsuarioSelect.options[i].selected = false;
    }

    // Ocultar botones flotantes
    if (floatingButtonsContainer) {
        floatingButtonsContainer.style.display = 'none';
    }

    /* ... (Tu código comentado de fcmToken, etc.) ... */

    // Habilitar campos por defecto (para el caso de 'Agregar')
    emailUsuarioInput.disabled = false;
    estatusUsuarioSelect.disabled = false;
    rolesUsuarioSelect.disabled = false;

    // Listener para detectar selección de rol Administración
    rolesUsuarioSelect.onchange = async function() {
        // Buscar el rol de administración de manera más robusta
        const adminRole = rolesDisponibles.find(r => r.descripcion.toLowerCase() === 'administracion' || r.descripcion.toLowerCase() === 'administración');
        const adminRoleId = adminRole ? adminRole.id : ROLES_MAP_DESC_TO_ID['administracion'];

        const selectedValues = Array.from(this.selectedOptions).map(opt => opt.value);
        
        if (adminRoleId && selectedValues.includes(adminRoleId)) {
             const { value: zonaId, isDismissed } = await Swal.fire({
                title: 'Seleccione Zona Habitacional',
                input: 'select',
                inputOptions: zonasDisponibles.reduce((map, zona) => {
                    map[zona.id] = zona.nombre;
                    return map;
                }, {}),
                inputValue: zonaHabitacionalSeleccionada,
                showCancelButton: true,
                inputValidator: (value) => {
                    if (!value) return 'Debe seleccionar una zona para el rol de Administración';
                }
            });
            if (zonaId) {
                zonaHabitacionalSeleccionada = zonaId;
                // Sincronizar el select visible con la selección del popup
                if(zonaUsuarioSelect) zonaUsuarioSelect.value = zonaId;
            } else if (isDismissed) {
                // Si el usuario cancela la selección de zona, desmarcamos el rol de administración
                for (let i = 0; i < this.options.length; i++) {
                    if (this.options[i].value === adminRoleId) {
                        this.options[i].selected = false;
                    }
                }
                // Limpiamos zona
                zonaHabitacionalSeleccionada = null;
                if(zonaUsuarioSelect) zonaUsuarioSelect.value = "";
            }
        } else {
            // Si ya no está seleccionado el rol de administración, reseteamos la zona
            zonaHabitacionalSeleccionada = null;
            if(zonaUsuarioSelect) zonaUsuarioSelect.value = "";
        }
    };

    if (usuario) {
        // Modo Edición
        idUsuarioEditando = usuario.id;
        tituloFormularioUsuario.textContent = `Editar Usuario: ${usuario.nombre}`;
        idUsuarioInput.value = usuario.id;
        emailUsuarioInput.value = usuario.correo;
        nombreUsuarioInput.value = usuario.nombre;
        estatusUsuarioSelect.value = usuario.id_estatus;
        zonaHabitacionalSeleccionada = usuario.zona_habitacional_id || null;
        if(zonaUsuarioSelect) zonaUsuarioSelect.value = zonaHabitacionalSeleccionada || "";

        // ----------------------------------------------------
        // ✅ CORRECCIÓN CLAVE: PRESELECCIÓN DE ROLES
        // ----------------------------------------------------
        if (usuario.roles && Array.isArray(usuario.roles)) {
            
            // 1. Mapear el array de objetos de roles (ej: [{ key: 'ID1' }]) para obtener solo los IDs
            const rolesIdsUsuario = usuario.roles.map(rol => rol.key);

            // 2. Iterar sobre las opciones del select y seleccionar las que coincidan
            for (let i = 0; i < rolesUsuarioSelect.options.length; i++) {
                const opcionValue = rolesUsuarioSelect.options[i].value;
                
                // Si el ID de la opción está en la lista de IDs del usuario, se selecciona
                if (rolesIdsUsuario.includes(opcionValue)) {
                    rolesUsuarioSelect.options[i].selected = true;
                }
            }
        }
        // ----------------------------------------------------

        //fcmTokenInput.value = usuario.fcmToken || 'N/A';
        //fechaUltimoCambioPassInput.value = usuario.fechaUltimoCambioPass ? new Date(usuario.fechaUltimoCambioPass).toLocaleString() : 'N/A';
    }
}

    function llenarSelectsCatalogos() {
        filtroEstatusBusquedaUsuarios.innerHTML = '<option value="todos">Todos los Estatus</option>';
        estatusActivoDisponibles.forEach(est => {
            const optionFiltro = document.createElement('option');
            optionFiltro.value = est.id;
            optionFiltro.textContent = est.descripcion;
            filtroEstatusBusquedaUsuarios.appendChild(optionFiltro);
        });

        estatusUsuarioSelect.innerHTML = '<option value="">-- Seleccione un estatus --</option>';
        estatusActivoDisponibles.forEach(est => {
            const option = document.createElement('option');
            option.value = est.id;
            option.textContent = est.descripcion;
            estatusUsuarioSelect.appendChild(option);
        });

        filtroRolBusquedaUsuarios.innerHTML = '<option value="todos">Todos los Roles</option>';
        rolesDisponibles.forEach(rol => {
            const optionFiltro = document.createElement('option');
            optionFiltro.value = rol.id;
            optionFiltro.textContent = rol.descripcion;
            filtroRolBusquedaUsuarios.appendChild(optionFiltro);
        });

        rolesUsuarioSelect.innerHTML = '';
        rolesDisponibles.forEach(rol => {
            const option = document.createElement('option');
            option.value = rol.id;
            option.textContent = rol.descripcion;
            rolesUsuarioSelect.appendChild(option);
        });
    }

    function mostrarMensajeCargaUsuarios(mostrar) {
        mensajeCargandoUsuarios.style.display = mostrar ? 'block' : 'none';
        if (mostrar) {
            mensajeSinUsuarios.style.display = 'none';
        }
    }

    function mostrarMensajeSinUsuarios(mostrar) {
        mensajeSinUsuarios.style.display = mostrar ? 'block' : 'none';
    }

    async function cargarUsuarios(reiniciarPaginacionYFiltros = false) {
        // Si la carga no es forzada y ya tenemos datos, salimos (opcional, depende de tu lógica de caché)
        // if (!forzarCarga && _todosLosUsuariosOriginales.length > 0) {
        //     return;
        // }
         // Mostrar spinner o alerta de carga (asumiendo que tienes una función global 'mostrarAlerta')
        mostrarAlerta({
            title: 'Cargando Usuarios...',
            text: 'Obteniendo datos del servidor...',
            icon: 'info',
            internalShowLoading: true, 
            allowOutsideClick: false,
            showConfirmButton: false
        });

        try {
            // 💡 PASO 1: Referencia a la Cloud Function
            const obtenerUsuariosCallable = httpsCallable(functions, 'obtenerUsuariosAdmin');
            
            // 💡 PASO 2: Llamada a la Cloud Function
            const result = await obtenerUsuariosCallable({}); 
            const usuariosObjeto = result.data; 
            
            // 💡 PASO 3: Procesamiento de la respuesta
            if (!usuariosObjeto) {
                _todosLosUsuariosOriginales = [];
                renderizarTarjetasUsuarios([]);
                mostrarAlerta({
                    title: 'Información',
                    text: 'No se encontraron usuarios o la lista está vacía.',
                    icon: 'info'
                });
                return;
            }

            // Transformar el objeto { UID1: {}, UID2: {} } en el array [{id: UID1, ...}, {...}]
            const usuariosArray = Object.keys(usuariosObjeto).map(uid => ({
                id: uid,
                ...usuariosObjeto[uid]
            }));
            
            _todosLosUsuariosOriginales = usuariosArray;

            // 4. Ordenar, filtrar y copiar para exportación
            _todosLosUsuariosOriginales.sort((a, b) => (a.nombre || '').localeCompare(b.nombre || ''));
            _usuariosFiltradosActuales = aplicarFiltrosUsuarios(_todosLosUsuariosOriginales);
            _usuariosFiltradosParaExportar = [..._usuariosFiltradosActuales];

            // 5. Reiniciar paginación si se solicita
            if (reiniciarPaginacionYFiltros) {
                reiniciarPaginacionPorTipo('usuarios', _usuariosFiltradosActuales.length);
            }

            // 6. Obtener y renderizar la página actual de filtrados
            const { items, hayPaginaAnterior, hayPaginaSiguiente, paginaActual: currentP, totalPaginas: totalP } =
                obtenerPaginaDeDatos('usuarios', _usuariosFiltradosActuales);

            // 7. Manejar caso sin filtrados (después de la paginación)
            if (items.length === 0) {
                renderizarTarjetasUsuarios(items); // Renderiza un contenedor vacío
                // Se pasan los parámetros de paginación directamente
                actualizarBotonesPaginacion(hayPaginaAnterior, hayPaginaSiguiente, currentP, totalP);
                mostrarMensajeSinUsuarios(true); // Mostrar el mensaje de "sin datos"
                Swal.close(); // Ocultar el mensaje de carga
                return; // Salir de la función
            }

            // 8. Renderizar los ítems de la página actual y actualizar botones de paginación
            renderizarTarjetasUsuarios(items);
            actualizarBotonesPaginacion(hayPaginaAnterior, hayPaginaSiguiente, currentP, totalP);
            mostrarMensajeSinUsuarios(false);
            
            // Ocultar alerta/spinner
            Swal.close(); // Asumiendo que 'mostrarAlerta' usa SweetAlert o similar

        } catch (error) {
            console.error('Error al cargar usuarios:', error);
            
            // El error de permiso viene directamente del throw de la Cloud Function
            let errorMessage = error.message || 'Error desconocido al obtener la lista.';
            
            // Mostrar la alerta con el error de permiso
            mostrarAlerta({
                title: 'Error de Acceso',
                text: errorMessage,
                icon: 'error'
            });
            _todosLosUsuariosOriginales = [];
            renderizarTarjetasUsuarios([]);
        }
    }

    function renderizarTarjetasUsuarios(usuarios) {
        contenedorTarjetasUsuarios.innerHTML = '';
        if (usuarios.length === 0) {
            return;
        }

        usuarios.forEach(usuario => {
            const card = document.createElement('div');
            card.classList.add('card-usuario');

            const descripcionEstatus = ESTATUS_ACTIVO_MAP_ID_TO_DESC[usuario.id_estatus] || 'Desconocido';
            const claseEstatus = descripcionEstatus.toLowerCase() === 'activo' ? 'estatus-activa' : 'estatus-inactiva';
            const nombreZona = ZONAS_MAP_ID_TO_NOMBRE[usuario.zona_habitacional_id] || 'No aplica';

            // 🚨 CORRECCIÓN CLAVE para el ROL:
            // Mapeamos sobre el array de roles, accedemos a 'rol.key' para obtener el ID,
            // y luego usamos el ID para buscar la descripción en el mapa.
            const rolesHtml = (usuario.roles && usuario.roles.length > 0)
                ? usuario.roles.map(rol => {
                    const rolId = rol.key; // <-- Aquí se extrae el ID
                    return `<span class="role-tag">${ROLES_MAP_ID_TO_DESC[rolId] || 'Rol Desconocido'}</span>`;
                }).join('')
                : '<span class="role-tag no-roles">Sin Roles Asignados</span>';

            // --- ¡AQUÍ ESTÁN LAS CORRECCIONES EN EL INNERHTML! ---
            card.innerHTML = `
                <div class="card-header">
                    <h3>${usuario.nombre}</h3>
                    <div class="card-actions-start">
                        <button class="btn-editar" data-id="${usuario.id}" title="Editar">
                            <i class="fas fa-pencil-alt"></i>
                        </button>
                        <button class="btn-eliminar" data-id="${usuario.id}" title="Eliminar">
                            <i class="fas fa-trash-alt"></i>
                        </button>
                    </div>
                </div>
                <div class="card-body">
                    <p><strong>Correo:</strong> ${usuario.correo}</p> <p><strong>Estatus:</strong> <span class="card-estatus ${claseEstatus}">${descripcionEstatus}</span></p>
                    <p><strong>Zona:</strong> ${nombreZona}</p>
                    <p><strong>Roles:</strong> <div class="roles-list">${rolesHtml}</div></p>
                    <!--p><strong>FCM Token:</strong> ${usuario.fcmToken || 'N/A'}</p-->
                </div>
            `;

            contenedorTarjetasUsuarios.appendChild(card);
            
            // ... (Tu código de estilos en línea y listeners que tienes actualmente) ...
            
            const btnEditar = card.querySelector('.btn-editar');
            const btnEliminar = card.querySelector('.btn-eliminar');

            const commonButtonStyle = `
                width: 36px;
                height: 36px;
                border-radius: 50%;
                display: flex;
                align-items: center;
                justify-content: center;
                border: none;
                cursor: pointer;
                box-shadow: 0 2px 5px rgba(0,0,0,0.2);
                transition: background-color 0.3s ease, transform 0.2s ease;
                font-size: 16px;
                color: white;
            `;

            btnEditar.style.cssText = `
                ${commonButtonStyle}
                background-color: #ff9800;
            `;
            btnEliminar.style.cssText = `
                ${commonButtonStyle}
                background-color: #f44336;
            `;

            btnEditar.addEventListener('mouseover', () => {
                btnEditar.style.backgroundColor = '#e68900';
                btnEditar.style.transform = 'scale(1.05)';
            });
            btnEditar.addEventListener('mouseout', () => {
                btnEditar.style.backgroundColor = '#ff9800';
                btnEditar.style.transform = 'scale(1)';
            });

            btnEliminar.addEventListener('mouseover', () => {
                btnEliminar.style.backgroundColor = '#d32f2f';
                btnEliminar.style.transform = 'scale(1.05)';
            });
            btnEliminar.addEventListener('mouseout', () => {
                btnEliminar.style.backgroundColor = '#f44336';
                btnEliminar.style.transform = 'scale(1)';
            });

            card.querySelector('.btn-editar').addEventListener('click', () => editarUsuario(usuario.id));
            card.querySelector('.btn-eliminar').addEventListener('click', () => eliminarUsuario(usuario.id));
        });
    }

    function actualizarBotonesPaginacion(hayPaginaAnterior, hayPaginaSiguiente, paginaActual, totalPaginas) {
        botonPaginaAnteriorUsuarios.disabled = !hayPaginaAnterior;
        botonPaginaSiguienteUsuarios.disabled = !hayPaginaSiguiente;
        infoPaginaUsuarios.textContent = `Página ${paginaActual} de ${totalPaginas}`;
    }
    function obtenerPreferenciasActuales() {
        try {
            const preferenciasGuardadas = localStorage.getItem('interfazPreferencias');
            if (preferenciasGuardadas) {
                // Fusiona con valores predeterminados para asegurar que todas las claves existan.
                // Esto es útil si en el futuro añades nuevas preferencias.
                return { ...getDefaultPreferences(), ...JSON.parse(preferenciasGuardadas) };
            }
        } catch (error) {
            console.error('Error al cargar preferencias de interfaz desde localStorage:', error);
        }
        // Si no hay preferencias guardadas o hay un error, devuelve las predeterminadas.
        return getDefaultPreferences();
    }

    function getDefaultPreferences() {
        return {
            temaOscuro: false,
            tamanoFuente: 'medium',
            mostrarNotificaciones: true,
            // URL de la imagen de fondo por defecto
            fondoImagenUrl: defaultBackgroundUrl,
            // Color del contenedor del logo/título por defecto
            logoTitleContainerColor: 'transparent'
        };
    }

    function aplicarPreferencias(preferencias) {
        const body = document.body;
        // Ahora apuntamos directamente al H1 con id="tituloPrincipal"
        const tituloPrincipalElement = document.getElementById('tituloPrincipal'); 

        // Aplicar tema oscuro
        if (preferencias.temaOscuro) {
            body.classList.add('tema-oscuro');
        } else {
            body.classList.remove('tema-oscuro');
        }

        // Aplicar tamaño de fuente
        body.classList.remove('fuente-small', 'fuente-medium', 'fuente-large');
        body.classList.add(`fuente-${preferencias.tamanoFuente}`);

        // Aplicar imagen de fondo al body
        if (preferencias.fondoImagenUrl) {
            body.style.backgroundImage = `url('${preferencias.fondoImagenUrl}')`;
            body.style.backgroundSize = 'cover';
            body.style.backgroundRepeat = 'no-repeat';
            body.style.backgroundPosition = 'center center';
            body.style.backgroundAttachment = 'fixed';
        } else {
            body.style.backgroundImage = 'none';
        }

        // Aplicar color al #tituloPrincipal
        if (tituloPrincipalElement) {
            tituloPrincipalElement.style.backgroundColor = preferencias.logoTitleContainerColor || 'transparent';
        }
        console.log('Preferencias de interfaz aplicadas desde sProductos.js:', preferencias);
    }

    async function cargarEstatusActivo() {
        if (estatusActivoLoadingPromise) {
            return estatusActivoLoadingPromise;
        }

        estatusActivoLoadingPromise = new Promise(async (resolve, reject) => {
            try {
                const estatusRef = ref(database, 'sgss/catalogos/estatus');
                const snapshot = await get(estatusRef);

                ESTATUS_ACTIVO_MAP_ID_TO_DESC = {};
                ESTATUS_ACTIVO_MAP_DESC_TO_ID = {};
                estatusActivoDisponibles = [];

                if (snapshot.exists()) {
                    snapshot.forEach(childSnapshot => {
                        const estatus = childSnapshot.val();
                        const estatusId = childSnapshot.key;
                        if (estatus.tipo === 'catalogo' && (estatus.descripcion.toLowerCase() === 'activo' || estatus.descripcion.toLowerCase() === 'inactivo')) {
                            estatusActivoDisponibles.push({ id: estatusId, descripcion: estatus.descripcion });
                            ESTATUS_ACTIVO_MAP_ID_TO_DESC[estatusId] = estatus.descripcion;
                            ESTATUS_ACTIVO_MAP_DESC_TO_ID[estatus.descripcion.toLowerCase()] = estatusId;
                        }
                    });
                    estatusActivoDisponibles.sort((a, b) => a.descripcion.localeCompare(b.descripcion));
                    console.log("Estatus Activo/Inactivo cargados:", estatusActivoDisponibles);
                } else {
                    console.log("No hay estatus Activo/Inactivo disponibles en el catálogo.");
                }
                resolve();
            } catch (error) {
                console.error("Error al cargar estatus Activo/Inactivo:", error);
                Swal.fire('Error', 'No se pudieron cargar los estatus de Activo/Inactivo.', 'error');
                reject(error);
            } finally {
                estatusActivoLoadingPromise = null;
            }
        });
        return estatusActivoLoadingPromise;
    }

    async function cargarZonas() {
        try {
            const zonasRef = ref(database, 'sgss/catalogos/zonas_habitacionales');
            const snapshot = await get(zonasRef);
            zonasDisponibles = [];
            ZONAS_MAP_ID_TO_NOMBRE = {};
            if (snapshot.exists()) {
                snapshot.forEach(childSnapshot => {
                    const zona = childSnapshot.val();
                    zonasDisponibles.push({ id: childSnapshot.key, nombre: zona.nombre });
                    ZONAS_MAP_ID_TO_NOMBRE[childSnapshot.key] = zona.nombre;
                });
            }
        } catch (error) {
            console.error("Error al cargar zonas:", error);
        }
    }

    async function cargarRoles() {
        if (rolesLoadingPromise) {
            return rolesLoadingPromise;
        }

        rolesLoadingPromise = new Promise(async (resolve, reject) => {
            try {
                const rolesRef = ref(database, 'sgss/catalogos/roles');
                const snapshot = await get(rolesRef);

                ROLES_MAP_ID_TO_DESC = {};
                ROLES_MAP_DESC_TO_ID = {};
                rolesDisponibles = [];

                if (snapshot.exists()) {
                    snapshot.forEach(childSnapshot => {
                        const rol = childSnapshot.val();
                        const rolId = childSnapshot.key;
                        // Filtrar rol residente
                        if (rol.descripcion && rol.descripcion.toLowerCase() === 'residente') return;
                        rolesDisponibles.push({ id: rolId, descripcion: rol.descripcion });
                        ROLES_MAP_ID_TO_DESC[rolId] = rol.descripcion;
                        ROLES_MAP_DESC_TO_ID[rol.descripcion.toLowerCase()] = rolId;
                    });
                    rolesDisponibles.sort((a, b) => a.descripcion.localeCompare(b.descripcion));
                    console.log("Roles cargados:", rolesDisponibles);
                } else {
                    console.log("No hay roles disponibles en el catálogo.");
                }
                resolve();
            } catch (error) {
                console.error("Error al cargar roles:", error);
                Swal.fire('Error', 'No se pudieron cargar los roles.', 'error');
                reject(error);
            } finally {
                rolesLoadingPromise = null;
            }
        });
        return rolesLoadingPromise;
    }

    function reiniciarFiltrosUsuarios() {
        // Restablece el input de texto de búsqueda
        const inputBusqueda = document.getElementById('inputBusquedaUsuarios');
        if (inputBusqueda) {
            inputBusqueda.value = '';
        }
        
        // Restablece el select de estatus a 'todos'
        const selectEstatus = document.getElementById('filtroEstatusBusquedaUsuarios');
        if (selectEstatus) {
            selectEstatus.value = 'todos';
        }
        
        // Restablece el select de rol a 'todos'
        const selectRol = document.getElementById('filtroRolBusquedaUsuarios');
        if (selectRol) {
            selectRol.value = 'todos';
        }
    }

    /*
    function aplicarFiltrosUsuarios(usuarios) {
        let usuariosFiltrados = [...usuarios];
        const textoBusqueda = inputBusquedaUsuarios.value.toLowerCase();
        const idEstatusFiltro = filtroEstatusBusquedaUsuarios.value;
        const idRolFiltro = filtroRolBusquedaUsuarios.value;

        if (textoBusqueda) {
            usuariosFiltrados = usuariosFiltrados.filter(user =>
                user.correo.toLowerCase().includes(textoBusqueda) ||
                user.nombre.toLowerCase().includes(textoBusqueda)
            );
        }

        if (idEstatusFiltro && idEstatusFiltro !== 'todos') {
            usuariosFiltrados = usuariosFiltrados.filter(user => user.id_estatus === idEstatusFiltro);
        }

        if (idRolFiltro && idRolFiltro !== 'todos') {
            usuariosFiltrados = usuariosFiltrados.filter(user => user.roles && user.roles.includes(idRolFiltro));
        }
        return usuariosFiltrados;
    } */


function aplicarFiltrosUsuarios(usuarios) {
    let usuariosFiltrados = [...usuarios];
    const textoBusqueda = inputBusquedaUsuarios.value.toLowerCase();
    const idEstatusFiltro = filtroEstatusBusquedaUsuarios.value;
    const idRolFiltro = filtroRolBusquedaUsuarios.value;

    // 1. Filtro por Búsqueda (Correo y Nombre)
    if (textoBusqueda) {
        usuariosFiltrados = usuariosFiltrados.filter(user =>
            user.correo.toLowerCase().includes(textoBusqueda) ||
            user.nombre.toLowerCase().includes(textoBusqueda)
        );
    }

    // 2. Filtro por Estatus
    if (idEstatusFiltro && idEstatusFiltro !== 'todos') {
        usuariosFiltrados = usuariosFiltrados.filter(user => user.id_estatus === idEstatusFiltro);
    }

    // 3. Filtro por Rol (CORRECCIÓN CLAVE 🔑)
    if (idRolFiltro && idRolFiltro !== 'todos') {
        usuariosFiltrados = usuariosFiltrados.filter(user => 
            // 🚨 Corrección: Usamos .some() para chequear si ALGUNO de los objetos de rol
            // tiene un 'key' que coincida con el ID del filtro.
            user.roles && 
            Array.isArray(user.roles) &&
            user.roles.some(rolObjeto => rolObjeto.key === idRolFiltro)
        );
    }
    
    return usuariosFiltrados;
}

// Añade esta función a tu archivo js/sUsuarios.js
function reiniciarPaginacionYRenderizar(usuariosFiltrados) {
    // 1. Guarda los resultados filtrados
    _usuariosFiltradosActuales = usuariosFiltrados;

    // 2. Reinicia y obtiene la primera página
    reiniciarPaginacionPorTipo('usuarios'); 
    const { items, hayPaginaAnterior, hayPaginaSiguiente, paginaActual: currentP, totalPaginas: totalP } = 
        obtenerPaginaDeDatos('usuarios', _usuariosFiltradosActuales); 
        
    // 3. Renderiza y actualiza la UI
    renderizarTarjetasUsuarios(items);
    actualizarBotonesPaginacion(hayPaginaAnterior, hayPaginaSiguiente, currentP, totalP);
    
    // Muestra el mensaje de sin resultados si aplica
    // (Asegúrate de que 'mostrarMensajeSinUsuarios' esté definida en tu código)
    mostrarMensajeSinUsuarios(usuariosFiltrados.length === 0); 
}
    function validatePasswordStrength(password) {
        if (password.length < 8) {
            return 'La contraseña debe tener al menos 8 caracteres.';
        }
        if (!/[A-Z]/.test(password)) {
            return 'La contraseña debe contener al menos una letra mayúscula.';
        }
        if (!/[a-z]/.test(password)) {
            return 'La contraseña debe contener al menos una letra minúscula.';
        }
        if (!/[0-9]/.test(password)) {
            return 'La contraseña debe contener al menos un número.';
        }
        if (!/[!@#$%^&*(),.?":{}|<>]/.test(password)) {
            return 'La contraseña debe contener al menos un carácter especial (!@#$%^&*(),.?":{}|<>).';
        }
        return null;
    }

    async function promptForPasswordChange(isNewUser) {
        const title = isNewUser ? 'Establecer Contraseña para Nuevo Usuario' : 'Cambiar Contraseña (Opcional)';
        const htmlContent = `
            <div style="text-align: left;">
                <label for="swal-input1" style="font-weight: bold; margin-bottom: 5px; display: block;">Contraseña:</label>
                <div style="position: relative;">
                    <input id="swal-input1" class="swal2-input" type="password" placeholder="Ingrese la contraseña" autocomplete="new-password">
                    <i class="fas fa-eye password-toggle-icon" style="position: absolute; right: 10px; top: 50%; transform: translateY(-50%); cursor: pointer;"></i>
                </div>
                <label for="swal-input2" style="font-weight: bold; margin-top: 10px; margin-bottom: 5px; display: block;">Confirmar Contraseña:</label>
                <div style="position: relative;">
                    <input id="swal-input2" class="swal2-input" type="password" placeholder="Confirme la contraseña" autocomplete="new-password">
                    <i class="fas fa-eye password-toggle-icon" style="position: absolute; right: 10px; top: 50%; transform: translateY(-50%); cursor: pointer;"></i>
                </div>
                <small style="color: grey; font-size: 0.8em; margin-top: 10px; display: block;">
                    ${isNewUser ? 'La contraseña debe ser fuerte (mín. 8 caracteres, mayúscula, minúscula, número, especial).' : 'Dejar en blanco para no cambiar la contraseña.'}
                </small>
            </div>
        `;

        // Cambiar el texto del botón "Crear Usuario" a "Guardar Contraseña"
        const confirmButtonText = 'Guardar Contraseña';

        const { value: password } = await mostrarAlerta({
            title: title,
            html: htmlContent,
            icon: 'warning',
            focusConfirm: false,
            showCancelButton: true,
            cancelButtonText: 'Cancelar',
            confirmButtonText: confirmButtonText,
            allowOutsideClick: false,
            allowEscapeKey: false,
            customClass: {
                popup: 'mi-alerta-fondo-rojo'
            },
            didOpen: () => {
                // Lógica para el toggle de contraseña (sigue siendo la misma)
                const toggleIcons = Swal.getPopup().querySelectorAll('.password-toggle-icon');
                toggleIcons.forEach(icon => {
                    icon.addEventListener('click', () => {
                        const input = icon.previousElementSibling;
                        if (input.type === 'password') {
                            input.type = 'text';
                            icon.classList.remove('fa-eye');
                            icon.classList.add('fa-eye-slash');
                        } else {
                            input.type = 'password';
                            icon.classList.remove('fa-eye-slash');
                            icon.classList.add('fa-eye');
                        }
                    });
                });
            },
            preConfirm: () => {
                const passwordInput = Swal.getPopup().querySelector('#swal-input1').value;
                const confirmPasswordInput = Swal.getPopup().querySelector('#swal-input2').value;
                if (!isNewUser && !passwordInput && !confirmPasswordInput) {
                    return null;
                }
                if (passwordInput !== confirmPasswordInput) {
                    Swal.showValidationMessage('Las contraseñas no coinciden.');
                    return false;
                }
                const passwordError = validatePasswordStrength(passwordInput);
                if (passwordError) {
                    Swal.showValidationMessage(`Contraseña débil: ${passwordError}`);
                    return false;
                }
                return passwordInput;
            }
        });
        
        // Cambiar 'formValues' por 'password' aquí y en la siguiente línea
        if (password === undefined) { 
            return undefined;
        }
        return password;
    }

    function ocultarFormularioUsuario() {
        contenedorFormularioUsuario.style.display = 'none';
        if (contenedorResultadosBusqueda) {
            contenedorResultadosBusqueda.style.display = 'block';
        }
        if (floatingButtonsContainer) {
            floatingButtonsContainer.style.display = 'flex';
        }
    }

    function editarUsuario(id) {
        const usuario = _todosLosUsuariosOriginales.find(u => u.id === id);
        if (usuario) {
            mostrarFormularioUsuario(usuario);
        } else {
            Swal.fire('Error', 'No se encontró el usuario para editar.', 'error');
        }
    }

    // --- FUNCIÓN DE ELIMINAR CON DEPURACIÓN ADICIONAL ---
    // Esta versión usa Swal.fire directamente para aislar el problema.
    function eliminarUsuario(id) {
        // 1. Encontrar el usuario y validar
        const usuario = _todosLosUsuariosOriginales.find(u => u.id === id);
        if (!usuario) {
            Swal.fire({
                title: 'Error',
                text: 'No se encontró el usuario a eliminar.',
                icon: 'error'
            });
            return;
        }
    
        console.log(`[DEBUG - ${new Date().toISOString()}] 1. Mostrando diálogo de confirmación para eliminar a: ${usuario.nombre}`);
    
        // 2. Mostrar la confirmación de SweetAlert
        Swal.fire({
            title: `¿Estás seguro de eliminar a ${usuario.nombre}?`,
            text: "¡No podrás revertir esta acción!",
            icon: 'warning',
            iconColor: '#d33', // Icono rojo intenso para indicar peligro
            background: '#fff5f5', // Fondo del cuadro de diálogo con tono rojizo suave
            backdrop: 'rgba(220, 53, 69, 0.4)', // Fondo de pantalla ROJO semitransparente (Alarma visual)
            showCancelButton: true,
            confirmButtonColor: '#d33', 
            cancelButtonColor: '#3085d6',
            confirmButtonText: 'Sí, eliminar',
            cancelButtonText: 'Cancelar',
        }).then(async (result) => {
            
            console.log(`[DEBUG - ${new Date().toISOString()}] 2. El usuario interactuó con el diálogo. Resultado:`, JSON.stringify(result));
    
            // 3. Proceder a la eliminación si se confirma
            if (result.isConfirmed) {
                console.log(`[DEBUG - ${new Date().toISOString()}] 3. El usuario CONFIRMÓ. Mostrando alerta de 'Eliminando...'`);
                
                // Usamos Swal.fire directamente para la alerta de carga
                Swal.fire({
                    title: 'Eliminando...',
                    text: 'Por favor, espera.',
                    icon: 'info',
                    allowOutsideClick: false,
                    showConfirmButton: false,
                    didOpen: () => {
                        Swal.showLoading();
                    }
                });
    
                try {
                    console.log(`[DEBUG - ${new Date().toISOString()}] 4. Obteniendo token para eliminar.`);
                    if (!auth.currentUser) {
                        throw new Error("Usuario no autenticado para realizar la acción.");
                    }
                    
                    const token = await auth.currentUser.getIdToken();
                    const url = `https://us-central1-sgss-corporativo1616.cloudfunctions.net/eliminarUsuarioFinal`;
    
                    console.log(`[DEBUG - ${new Date().toISOString()}] 5. Enviando petición FETCH a la Cloud Function.`);
                    const response = await fetch(url, {
                        method: 'POST',
                        headers: {
                            'Content-Type': 'application/json',
                            'Authorization': `Bearer ${token}` 
                        },
                        body: JSON.stringify({ uid: id })
                    });
    
                    const responseData = await response.json();
                    console.log(`[DEBUG - ${new Date().toISOString()}] 6. Respuesta recibida del backend. Status: ${response.status}`, responseData);
    
                    if (response.ok && responseData.success) {
                        Swal.fire({
                            title: '¡Eliminado!',
                            text: responseData.message,
                            icon: 'success'
                        });
                        cargarUsuarios(true);
                    } else {
                        throw new Error(responseData.message || `Error HTTP ${response.status}: Fallo en la solicitud.`);
                    }
    
                } catch (error) {
                    console.error(`[DEBUG - ${new Date().toISOString()}] 7. CATCH: Ocurrió un error en el proceso de eliminación.`, error);
                    Swal.fire({
                        title: 'Error',
                        text: error.message,
                        icon: 'error'
                    });
                }
            } else {
                console.log(`[DEBUG - ${new Date().toISOString()}] 3. El usuario CANCELÓ o cerró el diálogo. No se realiza ninguna acción.`);
                // Si la pantalla sigue bloqueada después de este log, el problema es externo a esta función.
            }
        });
    }

    async function guardarUsuario(event) {
    // Si la función se llama desde un formulario, previene el envío por defecto
    if (event) {
        event.preventDefault();
    }
    
    // 1. Obtener datos usando las variables de referencia del DOM
    const idUsuario = idUsuarioEditando; 
    
    const dataToSend = {
        correo: emailUsuarioInput.value,
        nombre: nombreUsuarioInput.value,
        id_estatus: estatusUsuarioSelect.value,
        zona_habitacional_id: zonaHabitacionalSeleccionada,
        // Convertir el Array de IDs de rol al formato { key: "ID" }
        roles: Array.from(rolesUsuarioSelect.selectedOptions).map(option => ({ key: option.value })), 
    };

    // LOG 1: Verificar los datos del formulario ANTES de la validación
    console.log('--- LOG 1: Datos Obtenidos del Formulario ---');
    console.log('idUsuario (editando):', idUsuario);
    console.log('dataToSend (parcial):', dataToSend);
    console.log('-----------------------------------');


    // 2. Validación mínima de datos
    if (!dataToSend.correo || !dataToSend.nombre || !dataToSend.id_estatus || dataToSend.roles.length === 0) {
        console.error('--- LOG ERROR: Validación de campos obligatorios FALLIDA. ---');
        mostrarAlerta({
            title: 'Error',
            text: 'Por favor, complete todos los campos obligatorios.',
            icon: 'warning'
        });
        return;
    }
    
    // 3. Manejo del Password (Integración del Prompt)
    let finalPassword = null;

    if (!idUsuario) { // Solo si es ALTA (Creación de nuevo usuario)
        // LLAMADA AL PROMPT O MODAL DE CONTRASEÑA
        finalPassword = await promptForPasswordChange(true); 
        
        // LOG 2: Resultado del prompt
        console.log('--- LOG 2: Password obtenida del prompt ---');
        console.log('Password:', finalPassword ? 'OBTENIDA' : 'VACÍA/CANCELADA');
        console.log('------------------------------------------');
        
        if (!finalPassword) {
            mostrarAlerta({
                title: 'Error',
                text: 'La contraseña es obligatoria para un usuario nuevo y no fue proporcionada.',
                icon: 'error'
            });
            return;
        }
    } 
    
    // Asignar el password al payload (solo se usará para el flujo de Alta)
    const dataToSendPlano = {
        ...dataToSend,
        password: finalPassword 
    };
    
    // 4. Obtener Token de Autenticación (usando sintaxis v9: auth.currentUser)
    const user = auth.currentUser; 
    
    if (!user) {
        console.error('LOG ERROR: Usuario no autenticado al intentar guardar.');
        mostrarAlerta({
            title: 'Error',
            text: 'Debe iniciar sesión para realizar esta acción.',
            icon: 'error'
        });
        return;
    }
    
    try {
        const token = await user.getIdToken();
        
        // ----------------------------------------------------------------------
        // 5. Determinar URL y Método (ADECUACIÓN CLAVE: Alta vs. Edición)
        // ----------------------------------------------------------------------
        const functionUrlBase = 'https://us-central1-sgss-corporativo1616.cloudfunctions.net/';
        let endpoint = 'crearUsuario'; // Default: ALTA
        let method = 'POST';

        if (idUsuario) {
            // Flujo de EDICIÓN
            endpoint = 'modificarUsuario'; // Cloud Function para modificación
            method = 'PUT'; // Método más apropiado para actualizar un recurso completo
            
            // **IMPORTANTE:** Agregar el ID al payload para que la función sepa a quién modificar.
            dataToSendPlano.idUsuario = idUsuario; 
            
            // Eliminamos la alerta de bloqueo temporal.
        }
    
        const fullUrl = functionUrlBase + endpoint;
        
        // LOG 3: Autenticación y Payload Final
        console.log('--- LOG 3: Token de Auth y Payload Final ---');
        console.log('Token obtenido.');
        console.log(`Endpoint: ${endpoint} | Método: ${method}`);
        console.log('Payload FINAL a enviar:', dataToSendPlano);
        console.log('------------------------------------------');

        // LOG 4: Llamada al FETCH
        console.log(`--- LOG 4: Iniciando FETCH a ${fullUrl} ---`);
        
        const response = await fetch(fullUrl, {
            method: method,
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${token}` 
            },
            body: JSON.stringify(dataToSendPlano) // Enviamos el objeto JSON
        });

        // 6. Manejo Robusto de la Respuesta HTTP
        let result = {};
        const contentType = response.headers.get("content-type");
        
        // LOG 5: Respuesta de FETCH (Status)
        console.log(`--- LOG 5: Respuesta de FETCH recibida. Status: ${response.status} ---`);

        if (contentType && contentType.includes("application/json")) {
            result = await response.json().catch(e => { 
                console.error("LOG ERROR: Fallo al parsear JSON:", e);
                return { status: 'error', message: 'Respuesta del servidor no válida (JSON mal formado).' };
            });
        } else if (response.status !== 204) {
            const text = await response.text();
            console.error("LOG ERROR: Respuesta no-JSON del servidor:", text);
            result = { status: 'error', message: text || `Error inesperado: Status ${response.status}.` };
        }
        
        // 7. Evaluar Éxito o Fracaso
        if (response.ok) { 
            // LOG 6: Éxito
            console.log('--- LOG 6: Operación EXITOSA. ---');
            console.log('Mensaje del Servidor:', result.message);

            if (idUsuario === uidCreadorActual) {
                await mostrarAlerta({
                    title: 'Sesión Finalizada',
                    text: 'Has modificado tu propio perfil. Por seguridad, debes iniciar sesión nuevamente.',
                    icon: 'warning',
                    confirmButtonText: 'Entendido',
                    allowOutsideClick: false,
                    allowEscapeKey: false
                });
                await sessionManager.desloguearUsuario();
                return;
            }

            mostrarAlerta({
                title: '¡Éxito!',
                text: result.message || 'Operación completada con éxito.',
                icon: 'success'
            });
            cargarUsuarios(true);
            ocultarFormularioUsuario();
        } else {
            // LOG 6: Fracaso
            console.error('--- LOG 6: Operación FALLIDA (Status 4xx/5xx). ---');
            const errorMessage = result.message || `Error del servidor: Status ${response.status}`;
            console.error('Mensaje de Error:', errorMessage);
            throw new Error(errorMessage);
        }

    } catch (error) {
        // LOG 7: Error de Red o Excepción
        console.error("--- LOG 7: Excepción (Red/Código). ---");
        console.error("Error al guardar usuario (Fetch/Red/Excepción):", error);
        
        // Utilizamos mostrarAlerta aquí para el manejo final del error
        mostrarAlerta({
            title: 'Error Crítico',
            text: error.message || 'Error de conexión con el servidor. Revise la Consola.',
            icon: 'error'
        }); 
    }
    }

    // --- Manejo de Autenticación y Carga de Datos ---
    onAuthStateChanged(auth, async (user) => {
        if (user) {
            uidCreadorActual = user.uid;
            console.log('UID del usuario actual (Usuarios):', uidCreadorActual);

            // ✅ Se llama a registrarSesionActiva para iniciar el monitoreo.
            sessionManager.registrarSesionActiva(user.uid);

            try {
                console.log("Invocando a sessionManager para registrar y monitorear la sesión.");

                // Iniciar o reiniciar el temporizador de inactividad
                sessionManager.iniciarTemporizador(timerDisplay.id, () => sessionManager.desloguearUsuario('cierre_por_inactividad'));

                // Agrega los listeners de actividad
                document.addEventListener('mousemove', () => sessionManager.actualizarActividadUsuario(timerDisplay.id, () => sessionManager.desloguearUsuario('cierre_por_inactividad')));
                document.addEventListener('keydown', () => sessionManager.actualizarActividadUsuario(timerDisplay.id, () => sessionManager.desloguearUsuario('cierre_por_inactividad')));

            } catch (error) {
                console.error('Error durante la inicialización de la sesión o la llamada a Cloud Function:', error);
                await sessionManager.desloguearUsuario(); // Desloguear si hay un problema crítico
                return;
            }

            const preferenciasIniciales = obtenerPreferenciasActuales();
            aplicarPreferencias(preferenciasIniciales);
            await Promise.all([cargarEstatusActivo(), cargarRoles(), cargarZonas()]);
            llenarSelectsCatalogos();
            
            // --- ¡CAMBIO CRUCIAL AQUÍ! ---
            // Reinicia los filtros a su estado inicial ANTES de cargar los usuarios.
            reiniciarFiltrosUsuarios();
            // Cargar estatus y productos después de que el usuario esté autenticado y las preferencias cargadas
            await cargarUsuarios(true); // Carga tus estatus aquí
        
        } else {
            uidCreadorActual = null;
            console.log('Usuario no autenticado (Usuarios).');
            sessionManager.manejarSesionCerrada();
        }
    });

});
