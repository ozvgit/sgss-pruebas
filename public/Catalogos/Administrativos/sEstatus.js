// 1. Importaciones de Firebase y configuración
import { initializeApp } from 'https://www.gstatic.com/firebasejs/9.23.0/firebase-app.js';
import { getAuth, onAuthStateChanged } from 'https://www.gstatic.com/firebasejs/9.23.0/firebase-auth.js';
import { getDatabase, ref, get } from 'https://www.gstatic.com/firebasejs/9.23.0/firebase-database.js';
import { firebaseConfig } from '../../scripts/sConfig.js';

// 2. Importaciones de utilidades
import {
    obtenerIdSesion,
    manejarSesionCerrada,
    iniciarTemporizador,
    actualizarActividadUsuario,
    desloguearUsuario
} from '../../scripts/sesionManager.js';
import {
    reiniciarPaginacionPorTipo,
    obtenerPaginaDeDatos,
    avanzarPagina,
    retrocederPagina
} from '../../scripts/Paginacion.js';
import { mostrarAlerta, cerrarAlerta } from '../../scripts/sUtils.js';
import { registrarLog } from '../../scripts/slogManager.js';
import { interfaceImages } from '../../scripts/mainUI.js';

// 3. Inicialización de Firebase
const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const database = getDatabase(app);

// 4. Referencias al DOM
const timerDisplay = document.getElementById('timer-value');
const seccionCrud = document.getElementById('seccion-crud');
const contenedorFormulario = document.getElementById('contenedorFormulario');
const tituloFormulario = document.getElementById('tituloFormulario');
const formulario = document.getElementById('formulario');
const idInput = document.getElementById('id');
const claveInput = document.getElementById('clave');
const descripcionInput = document.getElementById('descripcion');
const tipoSelect = document.getElementById('tipo');
const estatuselect = document.getElementById('estatus');
const btnGuardar = document.getElementById('btnGuardar');
const btnCancelarFormulario = document.getElementById('btnCancelarFormulario');
const contenedorResultadosBusqueda = document.querySelector('.contenedor-resultados-busqueda');
const inputBusqueda = document.getElementById('inputBusqueda');
const filtroTipoBusqueda = document.getElementById('filtroTipoBusqueda');
const contenedorTarjetas = document.getElementById('contenedorTarjetas');
const mensajeCargando = document.getElementById('mensajeCargando');
const mensajeSin = document.getElementById('mensajeSin');
const botonPaginaAnterior = document.getElementById('botonPaginaAnterior');
const infoPagina = document.getElementById('infoPagina');
const botonPaginaSiguiente = document.getElementById('botonPaginaSiguiente');
let floatingButtonsContainer = document.querySelector('.floating-buttons-container');
let btnVolver = document.getElementById('btnVolver');
const btnAgregar = document.getElementById('btnAgregar');
const btnExportarExcel = document.getElementById('btnExportarExcel');

// 5. Variables Globales
let uidCreadorActual = null;
let idEditando = null;
let _todosLosOriginales = [];
let _FiltradosActuales = [];
let _FiltradosParaExportar = [];

export let ESTATUS_CATALOGO_MAP_ID_TO_DESC = {};
export let ESTATUS_CATALOGO_MAP_DESC_TO_ID = {};
export let estatusDisponiblesCatalogo = [];
let estatusLoadingPromise = null;
const defaultBackgroundUrl = interfaceImages[0].url;

// =================================================================
// FUNCIONES DE INTERFAZ Y PREFERENCIAS (Reutilizadas)
// =================================================================

function obtenerPreferenciasActuales() {
    try {
        const preferenciasGuardadas = localStorage.getItem('interfazPreferencias');
        return preferenciasGuardadas ? { ...getDefaultPreferences(), ...JSON.parse(preferenciasGuardadas) } : getDefaultPreferences();
    } catch (error) {
        console.error('Error al cargar preferencias:', error);
        return getDefaultPreferences();
    }
}

function getDefaultPreferences() {
    return {
        temaOscuro: false,
        tamanoFuente: 'medium',
        fondoImagenUrl: defaultBackgroundUrl,
        logoTitleContainerColor: 'transparent'
    };
}

function aplicarPreferencias(preferencias) {
    const body = document.body;
    const tituloPrincipalElement = document.getElementById('tituloPrincipal');
    body.classList.toggle('tema-oscuro', preferencias.temaOscuro);
    body.classList.remove('fuente-small', 'fuente-medium', 'fuente-large');
    body.classList.add(`fuente-${preferencias.tamanoFuente}`);
    body.style.backgroundImage = preferencias.fondoImagenUrl ? `url('${preferencias.fondoImagenUrl}')` : 'none';
    if (tituloPrincipalElement) {
        tituloPrincipalElement.style.backgroundColor = preferencias.logoTitleContainerColor || 'transparent';
    }
}

// =================================================================
// FUNCIONES DE CARGA DE DATOS
// =================================================================

async function cargarEstatusDeConfiguracion() {
    if (estatusLoadingPromise) return estatusLoadingPromise;

    estatusLoadingPromise = new Promise(async (resolve, reject) => {
        try {
            const estatusRef = ref(database, 'sgss/catalogos/estatus');
            const snapshot = await get(estatusRef);

            ESTATUS_CATALOGO_MAP_ID_TO_DESC = {};
            ESTATUS_CATALOGO_MAP_DESC_TO_ID = {};
            estatusDisponiblesCatalogo = [];

            if (snapshot.exists()) {
                snapshot.forEach(childSnapshot => {
                    const estatus = childSnapshot.val();
                    const estatusId = childSnapshot.key;

                    // Llenar el mapa con TODOS los estatus para asegurar que la descripción se muestre correctamente
                    ESTATUS_CATALOGO_MAP_ID_TO_DESC[estatusId] = estatus.descripcion;

                    if (estatus.tipo === 'catalogo') {
                        estatusDisponiblesCatalogo.push({ id: estatusId, descripcion: estatus.descripcion });
                        ESTATUS_CATALOGO_MAP_DESC_TO_ID[estatus.descripcion] = estatusId;
                    }
                });
                estatusDisponiblesCatalogo.sort((a, b) => a.descripcion.localeCompare(b.descripcion));
            }
            resolve();
        } catch (error) {
            console.error("Error al cargar estatus de configuración:", error);
            Swal.fire('Error', 'No se pudieron cargar los estatus de configuración.', 'error');
            reject(error);
        } finally {
            estatusLoadingPromise = null;
        }
    });
    return estatusLoadingPromise;
}

async function cargarCatalogo(reiniciarPaginacionYFiltros = false) {
    mostrarMensajeCarga(true);
    mostrarMensajeSin(false);

    try {
        await cargarEstatusDeConfiguracion();
    } catch (error) {
        mostrarMensajeCarga(false);
        return;
    }

    if (reiniciarPaginacionYFiltros || _todosLosOriginales.length === 0) {
        try {
            const Ref = ref(database, 'sgss/catalogos/estatus');
            const snapshot = await get(Ref);
            _todosLosOriginales = [];
            if (snapshot.exists()) {
                snapshot.forEach(childSnapshot => {
                    _todosLosOriginales.push({
                        id: childSnapshot.key,
                        ...childSnapshot.val()
                    });
                });
            }
        } catch (error) {
            console.error("Error al cargar estatus desde Firebase:", error);
            Swal.fire('Error', 'No se pudieron cargar los datos de estatus.', 'error');
            _todosLosOriginales = [];
        }
    }

    _todosLosOriginales.sort((a, b) => a.clave.localeCompare(b.clave));
    _FiltradosActuales = aplicarFiltros(_todosLosOriginales);
    _FiltradosParaExportar = [..._FiltradosActuales];

    if (reiniciarPaginacionYFiltros) {
        reiniciarPaginacionPorTipo('estatus', _FiltradosActuales.length);
    }

    const { items, hayPaginaAnterior, hayPaginaSiguiente, paginaActual, totalPaginas } =
        obtenerPaginaDeDatos('estatus', _FiltradosActuales);

    renderizarTarjetas(items);
    actualizarBotonesPaginacion(hayPaginaAnterior, hayPaginaSiguiente, paginaActual, totalPaginas);
    mostrarMensajeCarga(false);
    mostrarMensajeSin(items.length === 0);
}

function aplicarFiltros(estatus) {
    let filtrados = [...estatus];
    const textoBusqueda = inputBusqueda.value.toLowerCase();
    const tipoFiltro = filtroTipoBusqueda.value;

    if (textoBusqueda) {
        filtrados = filtrados.filter(item =>
            item.clave.toLowerCase().includes(textoBusqueda) ||
            item.descripcion.toLowerCase().includes(textoBusqueda)
        );
    }

    if (tipoFiltro && tipoFiltro !== 'todos') {
        filtrados = filtrados.filter(item => item.tipo === tipoFiltro);
    }
    return filtrados;
}

// =================================================================
// FUNCIONES DE RENDERIZADO (TARJETAS, MENSAJES, PAGINACIÓN)
// =================================================================

function renderizarTarjetas(estatus) {
    contenedorTarjetas.innerHTML = '';
    if (estatus.length === 0) return;

    estatus.forEach(item => {
        const card = document.createElement('div');
        card.className = 'card';
        // Aplicar estilos directamente para mantener la consistencia visual
        Object.assign(card.style, {
            marginBottom: '15px', border: '1px solid #ddd', borderRadius: '8px',
            padding: '15px', boxShadow: '0 2px 5px rgba(0,0,0,0.1)', minHeight: '120px',
            display: 'flex', flexDirection: 'column', justifyContent: 'space-between'
        });

        const descripcionEstatusRegistro = ESTATUS_CATALOGO_MAP_ID_TO_DESC[item.id_estatus] || 'Desconocido';
        const claseEstatus = descripcionEstatusRegistro.toLowerCase() === 'activo' ? 'estatus-activa' : 'estatus-inactiva';

        card.innerHTML = `
            <div class="card-header" style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 10px;">
                <h3 style="margin: 0;"><span class="card-clave">${item.clave}</span> - ${item.descripcion}</h3>
                <div class="card-actions-start" style="display: flex; gap: 8px;">
                    <button class="btn-editar" data-id="${item.id}" title="Editar"><i class="fas fa-pencil-alt"></i></button>
                    <button class="btn-eliminar" data-id="${item.id}" title="Eliminar"><i class="fas fa-trash-alt"></i></button>
                </div>
            </div>
            <div class="card-body">
                <p style="margin: 0;"><strong>Tipo:</strong> <span style="font-weight: bold; color: #0056b3;">${item.tipo}</span></p>
                <p style="margin: 0;"><strong>Descripción del Estatus:</strong> <span class="card-estatus ${claseEstatus}">${descripcionEstatusRegistro}</span></p>
            </div>
        `;

        contenedorTarjetas.appendChild(card);

        const btnEditar = card.querySelector('.btn-editar');
        const btnEliminar = card.querySelector('.btn-eliminar');

        const commonButtonStyle = `
            width: 36px; height: 36px; border-radius: 50%; display: flex;
            align-items: center; justify-content: center; border: none; cursor: pointer;
            box-shadow: 0 2px 5px rgba(0,0,0,0.2); transition: background-color 0.3s ease, transform 0.2s ease;
            font-size: 16px; color: white;
        `;

        btnEditar.style.cssText = `${commonButtonStyle} background-color: #ff9800;`;
        btnEliminar.style.cssText = `${commonButtonStyle} background-color: #f44336;`;

        const addHoverEffect = (btn, hoverColor, originalColor) => {
            btn.addEventListener('mouseover', () => {
                btn.style.backgroundColor = hoverColor;
                btn.style.transform = 'scale(1.05)';
            });
            btn.addEventListener('mouseout', () => {
                btn.style.backgroundColor = originalColor;
                btn.style.transform = 'scale(1)';
            });
        };

        addHoverEffect(btnEditar, '#e68900', '#ff9800');
        addHoverEffect(btnEliminar, '#d32f2f', '#f44336');

        btnEditar.addEventListener('click', () => editar(item.id));
        btnEliminar.addEventListener('click', () => eliminar(item.id));
    });
}

function mostrarMensajeCarga(mostrar) {
    mensajeCargando.style.display = mostrar ? 'block' : 'none';
    if (mostrar) mensajeSin.style.display = 'none';
}

function mostrarMensajeSin(mostrar) {
    mensajeSin.style.display = mostrar ? 'block' : 'none';
}

function actualizarBotonesPaginacion(hayPaginaAnterior, hayPaginaSiguiente, paginaActual, totalPaginas) {
    botonPaginaAnterior.disabled = !hayPaginaAnterior;
    botonPaginaSiguiente.disabled = !hayPaginaSiguiente;
    infoPagina.textContent = `Página ${paginaActual} de ${totalPaginas}`;
}

// =================================================================
// FUNCIONES DE FORMULARIO
// =================================================================

function mostrarFormulario(item = null) {
    contenedorFormulario.style.display = 'block';
    seccionCrud.scrollIntoView({ behavior: 'smooth' });
    if (contenedorResultadosBusqueda) contenedorResultadosBusqueda.style.display = 'none';
    if (floatingButtonsContainer) floatingButtonsContainer.style.display = 'none';

    formulario.reset();
    idInput.value = '';
    idEditando = null;
    tituloFormulario.textContent = 'Agregar Nuevo Estatus';

    claveInput.readOnly = false;
    Object.assign(claveInput.style, { backgroundColor: '', color: '', fontWeight: '' });

    estatuselect.innerHTML = '';
    estatusDisponiblesCatalogo.forEach(estatus => {
        const option = document.createElement('option');
        option.value = estatus.id;
        option.textContent = estatus.descripcion;
        estatuselect.appendChild(option);
    });

    if (item) {
        tituloFormulario.textContent = 'Editar Estatus';
        idInput.value = item.id;
        idEditando = item.id;
        claveInput.value = item.clave;
        descripcionInput.value = item.descripcion;
        tipoSelect.value = item.tipo;
        estatuselect.value = item.id_estatus;

        claveInput.readOnly = true;
        Object.assign(claveInput.style, { backgroundColor: '#FFFACD', color: 'black', fontWeight: 'bold' });
    } else {
        const idActivo = ESTATUS_CATALOGO_MAP_DESC_TO_ID['activo'];
        if (idActivo) estatuselect.value = idActivo;
    }
}

function ocultarFormulario() {
    contenedorFormulario.style.display = 'none';
    formulario.reset();
    idEditando = null;
    if (floatingButtonsContainer) floatingButtonsContainer.style.display = 'flex';
    if (contenedorResultadosBusqueda) contenedorResultadosBusqueda.style.display = 'block';
}

// =================================================================
// FUNCIONES CRUD (CREATE, UPDATE, DELETE, EXPORT)
// =================================================================

async function callCloudFunctionCRUD(operacion, nombreCatalogo, datosPayload = {}) {
    const CLOUD_FUNCTION_URL = 'https://crudcatalogo-w3eizwvdda-uc.a.run.app';
    const bodyPayload = { operacion, nombreCatalogo, ...datosPayload };

    try {
        const currentUser = auth.currentUser;
        if (!currentUser) throw new Error("UNAUTHENTICATED: El usuario no está logueado.");

        const idToken = await currentUser.getIdToken();

        const response = await fetch(CLOUD_FUNCTION_URL, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${idToken}`
            },
            body: JSON.stringify(bodyPayload)
        });

        const result = await response.json();
        if (!response.ok) {
            throw new Error(result.details || result.error || `Error HTTP: ${response.statusText}`);
        }
        return result;

    } catch (error) {
        console.error(`Error en callCloudFunctionCRUD (Operación: ${operacion}):`, error);
        throw error;
    }
}

async function guardar(event) {
    event.preventDefault();
    if (!uidCreadorActual) {
        mostrarAlerta({ title: 'Error', html: 'Usuario no detectado. Inicie sesión.', icon: 'error' });
        return;
    }

    const clave = claveInput.value.trim().toUpperCase();
    const descripcion = descripcionInput.value.trim();
    const tipo = tipoSelect.value;
    const id_estatus = estatuselect.value;

    if (!clave || !descripcion || !tipo || !id_estatus) {
        mostrarAlerta({ title: 'Advertencia', html: 'Complete todos los campos.', icon: 'warning' });
        return;
    }

    const claveExiste = _todosLosOriginales.some(b => b.clave.toUpperCase() === clave && b.id !== idEditando);
    if (claveExiste) {
        mostrarAlerta({ title: 'Advertencia', html: 'La clave ya existe.', icon: 'warning' });
        return;
    }

    const datosPayload = { clave, descripcion, tipo, id_estatus, fechaActualizacion: Date.now(), actualizadoPor: uidCreadorActual };
    let operacion = idEditando ? 'actualizar' : 'agregar';
    let logOperation = idEditando ? 'UPDATE' : 'CREATE';
    let logId = idEditando || 'temp-id';

    try {
        if (idEditando) {
            await callCloudFunctionCRUD(operacion, 'estatus', { id: idEditando, datos: datosPayload });
        } else {
            datosPayload.fechaCreacion = Date.now();
            datosPayload.creadoPor = uidCreadorActual;
            const resultadoCF = await callCloudFunctionCRUD(operacion, 'estatus', { datos: datosPayload });
            logId = resultadoCF.id;
        }

        registrarLog(`${logOperation}-${logId}`, `Estatus ${descripcion}`, true, uidCreadorActual, { clave, descripcion, tipo });
        mostrarAlerta({ title: '¡Éxito!', html: `Estatus ${idEditando ? 'actualizado' : 'agregado'} correctamente.`, icon: 'success' });

        ocultarFormulario();
        cargarCatalogo(true);

    } catch (error) {
        registrarLog(`${logOperation}-FAIL-${logId}`, `Estatus ${descripcion}`, false, uidCreadorActual, { motivo: error.message });
        mostrarAlerta({ title: 'Error', html: `Hubo un problema al guardar: ${error.message}`, icon: 'error' });
    }
}

async function editar(id) {
    const item = _todosLosOriginales.find(b => b.id === id);
    if (item) {
        mostrarFormulario(item);
    } else {
        mostrarAlerta({ title: 'Error', html: 'Dato no encontrado para edición.', icon: 'error' });
    }
}

async function eliminar(id) {
    const item = _todosLosOriginales.find(b => b.id === id);
    if (!item) {
        mostrarAlerta({ title: 'Error', html: 'El dato a eliminar no se encontró.', icon: 'error' });
        return;
    }

    const result = await mostrarAlerta({
        title: '¿Estás seguro?',
        html: `¡Estás a punto de eliminar el estatus <b>${item.descripcion}</b> (Clave: ${item.clave})!`,
        icon: 'warning',
        showCancelButton: true,
        confirmButtonText: 'Sí, eliminarlo',
        cancelButtonText: 'Cancelar'
    });

    if (result.isConfirmed) {
        try {
            await callCloudFunctionCRUD('eliminar', 'estatus', { id });
            registrarLog(`DELETE-${id}`, 'Eliminación de Estatus', true, uidCreadorActual, { clave: item.clave, descripcion: item.descripcion });
            mostrarAlerta({ title: '¡Eliminado!', html: 'El estatus ha sido eliminado.', icon: 'success' });
            cargarCatalogo(true);
        } catch (error) {
            registrarLog(`DELETE-FAIL-${id}`, 'Eliminación de Estatus', false, uidCreadorActual, { motivo: error.message });
            mostrarAlerta({ title: 'Error', html: `Hubo un problema al eliminar: ${error.message}`, icon: 'error' });
        }
    }
}

async function exportarExcel() {
    const confirmChoice = await mostrarAlerta({
        title: 'Opciones de Exportación',
        html: `La exportación se realizará como CSV y el enlace expirará en 5 minutos.`,
        icon: 'question',
        showCancelButton: true,
        confirmButtonText: 'Sí, Exportar',
        cancelButtonText: 'Cancelar'
    });

    if (confirmChoice.isConfirmed) {
        mostrarAlerta({ title: 'Generando archivo...', html: 'Preparando el archivo CSV.', icon: 'info', showConfirmButton: false, allowOutsideClick: false });

        try {
            const resultado = await callCloudFunctionCRUD('exportar', 'estatus');
            cerrarAlerta();

            if (resultado.downloadUrl) {
                window.open(resultado.downloadUrl, '_blank');
                mostrarAlerta({ title: '¡Descarga Lista!', html: `Su archivo CSV se ha generado. El enlace expira en 5 minutos.`, icon: 'success' });
                registrarLog(`EXPORT-SUCCESS-${Date.now()}`, 'Exportación de Estatus (CSV)', true, uidCreadorActual, {});
            } else {
                throw new Error(resultado.message || "El servidor no devolvió una URL.");
            }
        } catch (error) {
            cerrarAlerta();
            console.error("Error en la exportación a CSV:", error);
            registrarLog(`EXPORT-FAIL-${Date.now()}`, 'Exportación de Estatus (CSV)', false, uidCreadorActual, { motivo: error.message });
            mostrarAlerta({ title: 'Error de Exportación', html: `No se pudo generar el archivo: ${error.message}`, icon: 'error' });
        }
    }
}

// =================================================================
// INICIALIZACIÓN Y MANEJO DE SESIÓN
// =================================================================

document.addEventListener('DOMContentLoaded', () => {
    onAuthStateChanged(auth, async (user) => {
        if (user) {
            uidCreadorActual = user.uid;
            const miSesionId = obtenerIdSesion();
            localStorage.setItem('sesionId', miSesionId);

            try {
                // Lógica de sesión (verificar, limpiar, registrar)
                const sesionesRef = ref(database, 'sesiones');
                const sesionesSnapshot = await get(sesionesRef);
                if (sesionesSnapshot.exists()) {
                    const sesionesUsuario = [];
                    sesionesSnapshot.forEach((child) => {
                        if (child.val() === user.uid && child.key !== miSesionId) {
                            sesionesUsuario.push(child.key);
                        }
                    });
                    // Aquí iría la lógica para eliminar sesiones antiguas si es necesario
                }
                // Registrar sesión actual (simplificado)
                // await set(ref(database, `sesiones/${miSesionId}`), user.uid);

                iniciarTemporizador(timerDisplay.id, desloguearUsuario);
                document.addEventListener('mousemove', actualizarActividadUsuario);
                document.addEventListener('keydown', actualizarActividadUsuario);

                // Carga inicial de datos
                await cargarCatalogo(true);

            } catch (error) {
                console.error('Error en inicialización de sesión:', error);
                desloguearUsuario();
            }
        } else {
            uidCreadorActual = null;
            manejarSesionCerrada();
        }
    });

    aplicarPreferencias(obtenerPreferenciasActuales());
    reiniciarPaginacionPorTipo('estatus', 0);

    // Eventos de la interfaz
    btnAgregar.addEventListener('click', () => mostrarFormulario());
    btnCancelarFormulario.addEventListener('click', ocultarFormulario);
    formulario.addEventListener('submit', guardar);
    inputBusqueda.addEventListener('keyup', () => cargarCatalogo(true));
    filtroTipoBusqueda.addEventListener('change', () => cargarCatalogo(true));

    botonPaginaAnterior.addEventListener('click', () => {
        const { items, hayPaginaAnterior, hayPaginaSiguiente, paginaActual, totalPaginas } = retrocederPagina('estatus', _FiltradosActuales);
        renderizarTarjetas(items);
        actualizarBotonesPaginacion(hayPaginaAnterior, hayPaginaSiguiente, paginaActual, totalPaginas);
    });

    botonPaginaSiguiente.addEventListener('click', () => {
        const { items, hayPaginaAnterior, hayPaginaSiguiente, paginaActual, totalPaginas } = avanzarPagina('estatus', _FiltradosActuales);
        renderizarTarjetas(items);
        actualizarBotonesPaginacion(hayPaginaAnterior, hayPaginaSiguiente, paginaActual, totalPaginas);
    });

    btnExportarExcel.addEventListener('click', exportarExcel);
    btnVolver.addEventListener('click', () => { window.history.back(); });
});