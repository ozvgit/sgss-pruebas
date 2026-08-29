//sResidentes.js v1.1 - Email Integrated
// 1. Importaciones de Firebase y configuración
import { initializeApp } from 'https://www.gstatic.com/firebasejs/9.23.0/firebase-app.js';
import { getAuth, onAuthStateChanged } from 'https://www.gstatic.com/firebasejs/9.23.0/firebase-auth.js';
import { getDatabase, ref, onValue, get, child, set, remove, onDisconnect } from 'https://www.gstatic.com/firebasejs/9.23.0/firebase-database.js'; // 🚨 AGREGADO 'remove' y 'onDisconnect'
import { getFunctions, httpsCallable } from 'https://www.gstatic.com/firebasejs/9.23.0/firebase-functions.js';

import { firebaseConfig } from '../../scripts/sConfig.js';
import { sessionManager } from '../../scripts/sesionManager.js';

import {
    reiniciarPaginacionPorTipo,
    obtenerPaginaDeDatos,
    avanzarPagina,
    retrocederPagina,
    renderPagination
} from '../../scripts/Paginacion.js';
import { mostrarAlerta, cerrarAlerta } from '../../scripts/sUtils.js';
import { registrarLog } from '../../scripts/slogManager.js';
import { getStorage, ref as storageRef, uploadBytes, getDownloadURL } from 'https://www.gstatic.com/firebasejs/9.23.0/firebase-storage.js';
// 3. Variables Globales
let uidCreadorActual = null;
let idEditando = null;
let _todosLosOriginales = [];
let _FiltradosActuales = [];
let _zonaAdministrativaId = null;

let _FiltradosParaExportar = [];
const TIPO_PAGINACION = 'residentes';
let _zonasHabitacionalesDisponibles = []; // Almacena las zonas para el selector
let _zonaHabitacionalSeleccionadaId = null; // ID de la zona seleccionada por el admin/mantto
let _zonaHabitacionalSeleccionadaClave = null;
let _zonaHabitacionalSeleccionadaNombre = null;
let _rolUsuarioActual = null; // Almacenará el rol principal del usuario

export let ESTATUS_CATALOGO_MAP_ID_TO_DESC = {};
export let ESTATUS_CATALOGO_MAP_DESC_TO_ID = {};
export let estatusDisponiblesCatalogo = [];
// 🚨 MODIFICADO: Agregado 'email' a la lista de encabezados requeridos
const ENCABEZADOS_REQUERIDOS_ = ['clave', 'nombre', 'residencia', 'email', 'estatus', 'acción'];
let estatusLoadingPromise = null;

// 4. Referencias al DOM
const tituloPrincipalElement = document.getElementById('tituloPrincipal');
const nombreZonaTitulo = document.getElementById('nombreZonaTitulo'); // Elemento para mostrar el nombre de la zona
const timerDisplay = document.getElementById('timer-value');
const seccionCrud = document.getElementById('seccion-crud');
const contenedorFormulario = document.getElementById('contenedorFormulario');
const tituloFormulario = document.getElementById('tituloFormulario');
const formulario = document.getElementById('formulario');
const idInput = document.getElementById('id');
const claveInput = document.getElementById('clave');
const nombreInput = document.getElementById('nombre');
const residenciaInput = document.getElementById('residencia');
const emailInput = document.getElementById('email'); // 🚨 NUEVO: Referencia al input de email
const qrsPermitidosInput = document.getElementById('qrsPermitidos');
const estatuselect = document.getElementById('estatus');
const btnGuardar = document.getElementById('btnGuardar');
const btnCancelarFormulario = document.getElementById('btnCancelarFormulario');
const contenedorResultadosBusqueda = document.querySelector('.contenedor-resultados-busqueda');
const inputBusqueda = document.getElementById('inputBusqueda');
const filtroEstatusBusqueda = document.getElementById('filtroEstatusBusqueda');
const contenedorTarjetas = document.getElementById('contenedorTarjetas');
const mensajeCargando = document.getElementById('mensajeCargando');
const mensajeSin = document.getElementById('mensajeSin');
const botonPaginaAnterior = document.getElementById('prevPageBtn');
const infoPagina = document.getElementById('infoPaginaLogs');
const botonPaginaSiguiente = document.getElementById('nextPageBtn');
let floatingButtonsContainer = document.querySelector('.floating-buttons-container');
let btnVolver = document.getElementById('btnVolver');
const btnVolverTexto = document.getElementById('btnVolverTexto'); // Span para el texto del botón "Volver"
const btnCerrarSesion = document.getElementById('btnCerrarSesion'); // Botón para "Cerrar Sesión"
const btnAgregar = document.getElementById('btnAgregar');
const btnExportarExcel = document.getElementById('btnExportarExcel');
const btnCargaMasiva = document.getElementById('btnCargaMasiva');

// 5. Instancias de Firebase
const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const database = getDatabase(app);
const functions = getFunctions(app);
const storage = getStorage(app);

// 🚨 EXPRESIÓN REGULAR para validar el email
const EMAIL_REGEX = /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/;

// 6. Cloud Functions
const CLOUD_FUNCTION_URL = 'https://us-central1-sgss-corporativo1616.cloudfunctions.net/crudResidentes';
const CLOUD_FUNCTION_CARGA_URL = 'https://us-central1-sgss-corporativo1616.cloudfunctions.net/procesarCargaMasiva';

async function cargarEstatusCatalogo() {
    if (estatusLoadingPromise) {
        return estatusLoadingPromise;
    }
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
                    if (estatus.tipo === 'residentes') {
                        estatusDisponiblesCatalogo.push({ id: estatusId, descripcion: estatus.descripcion });
                        ESTATUS_CATALOGO_MAP_ID_TO_DESC[estatusId] = estatus.descripcion;
                        ESTATUS_CATALOGO_MAP_DESC_TO_ID[estatus.descripcion] = estatusId;
                    }
                });
                estatusDisponiblesCatalogo.sort((a, b) => a.descripcion.localeCompare(b.descripcion));
            }
            resolve();
        } catch (error) {
            console.error("Error al cargar estatus de catálogo:", error);
            Swal.fire('Error', 'No se pudieron cargar los estatus de catálogo.', 'error');
            reject(error);
        } finally {
            estatusLoadingPromise = null;
        }
    });
    return estatusLoadingPromise;
}
function llenarFiltrosEstatus() {
    filtroEstatusBusqueda.innerHTML = '<option value="todos">Todos los Estatus</option>';
    estatusDisponiblesCatalogo.forEach(estatus => {
        const optionFiltro = document.createElement('option');
        optionFiltro.value = estatus.id;
        optionFiltro.textContent = estatus.descripcion;
        filtroEstatusBusqueda.appendChild(optionFiltro);
    });
}
async function cargarCatalogo(reiniciarPaginacionYFiltros = false) {
    mostrarMensajeCarga(true);
    mostrarMensajeSin(false);

    try {
        await cargarEstatusCatalogo();
    } catch (error) {
        mostrarMensajeCarga(false);
        return;
    }

    if (reiniciarPaginacionYFiltros || !_todosLosOriginales || _todosLosOriginales.length === 0) {
        try {
            // =======================================================
            // 🟢 MODIFICACIÓN: Cargar Residentes Filtrados por Zona 
            //    (Se llama a la Cloud Function 'crudResidentes' con la acción 'listar')
            // =======================================================
            console.log("Iniciando carga de residentes filtrada por zona...");
            
            // La función llamarApi agregará el token de Auth y la acción 'listar' al payload.
            const resultCloud = await llamarApi('listar', {}); 

            if (resultCloud.success) {
                // La Cloud Function devuelve el array de residentes filtrado en la propiedad 'data'
                _todosLosOriginales = resultCloud.data || [];
                console.log(`Residentes cargados: ${_todosLosOriginales.length}`);
            } else {
                // Manejo de errores de negocio devueltos por la Cloud Function (p.ej., admin sin zona)
                throw new Error(resultCloud.message || 'Error desconocido al listar residentes.');
            }
            // =======================================================
        } catch (error) {
            console.error("Error al cargar residentes:", error);
            // Mostrar al usuario el mensaje de error que viene de la Cloud Function
            Swal.fire('Error', `No se pudieron cargar los residentes: ${error.message}`, 'error');
            _todosLosOriginales = [];
            mostrarMensajeCarga(false);
            return;
        }
    }
    
    // --- Lógica de Filtrado y Paginación (Sin Cambios) ---
    _todosLosOriginales.sort((a, b) => a.clave.localeCompare(b.clave));
    _FiltradosActuales = aplicarFiltros(_todosLosOriginales);
    _FiltradosParaExportar = [..._FiltradosActuales];
    if (reiniciarPaginacionYFiltros) {
        reiniciarPaginacionPorTipo(TIPO_PAGINACION);
    }
    const { items, hayPaginaAnterior, hayPaginaSiguiente, paginaActual: currentP, totalPaginas: totalP } =
        obtenerPaginaDeDatos(TIPO_PAGINACION, _FiltradosActuales);
        
    // --- Renderizado (Sin Cambios) ---
    if (items.length === 0) {
        renderizarTarjetas(items);
        renderPagination(totalP, currentP, hayPaginaAnterior, hayPaginaSiguiente);
        mostrarMensajeSin(true);
        mostrarMensajeCarga(false);
        return;
    }
    renderizarTarjetas(items);
    renderPagination(totalP, currentP, hayPaginaAnterior, hayPaginaSiguiente);
    mostrarMensajeCarga(false);
}

function aplicarFiltros(residentes) {
    let filtrados = [...residentes];
    const textoBusqueda = inputBusqueda.value.toLowerCase();
    const idFiltroEstatus = filtroEstatusBusqueda.value;

    console.log('Texto de búsqueda:', textoBusqueda);
    console.log('Residente a filtrar:', residentes); 

    if (textoBusqueda) {
        filtrados = filtrados.filter(residente =>
            residente.clave.toLowerCase().includes(textoBusqueda) ||
            residente.nombre.toLowerCase().includes(textoBusqueda) ||
            (residente.email && residente.email.toLowerCase().includes(textoBusqueda)) // 🚨 FILTRO: Búsqueda por email
        );
    }
    if (idFiltroEstatus && idFiltroEstatus !== 'todos') {
        filtrados = filtrados.filter(residente => residente.id_estatus === idFiltroEstatus);
    }
    return filtrados;
}
function renderizarTarjetas(residentes) {
    contenedorTarjetas.innerHTML = '';
    if (residentes.length === 0) {
        return;
    }
    residentes.forEach(residente => {
        const card = document.createElement('div');
        card.classList.add('card');
        card.style.marginBottom = '15px';
        card.style.border = '1px solid #ddd';
        card.style.borderRadius = '8px';
        card.style.padding = '15px';
        card.style.boxShadow = '0 2px 5px rgba(0,0,0,0.1)';
        card.style.minHeight = '120px';
        card.style.display = 'flex';
        card.style.flexDirection = 'column';
        card.style.justifyContent = 'space-between';
        const descripcionEstatus = ESTATUS_CATALOGO_MAP_ID_TO_DESC[residente.id_estatus] || 'Desconocido';
        const claseEstatus = descripcionEstatus.toLowerCase() === 'activo' ? 'estatus-activa' : 'estatus-inactiva';
        card.innerHTML = `
            <div class="card-header" style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 10px;">
                <h3 style="margin: 0;"><span class="card-clave">${residente.clave}</span> ${residente.nombre}</h3>
                <div class="card-actions-start" style="display: flex; gap: 8px;">
                    <button class="btn-editar" data-id="${residente.id}" title="Editar">
                        <i class="fas fa-pencil-alt"></i>
                    </button>
                    <button class="btn-eliminar" data-id="${residente.id}" title="Eliminar">
                        <i class="fas fa-trash-alt"></i>
                    </button>
                </div>
            </div>
            <div class="card-body">
                <p style="margin: 0;"><strong>Residencia:</strong> <span>${residente.residencia}</span></p>
                <p style="margin: 0;"><strong>Email:</strong> <span>${residente.email || 'N/A'}</span></p>
                <p style="margin: 0;"><strong>QRs:</strong> <span>${residente.qrs_permitidos || 5}</span></p>
                <p style="margin: 0;"><strong>Estatus:</strong> <span class="card-estatus ${claseEstatus}">${descripcionEstatus}</span></p>
            </div>
        `;
        contenedorTarjetas.appendChild(card);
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
        const btnEditar = card.querySelector('.btn-editar');
        const btnEliminar = card.querySelector('.btn-eliminar');
        btnEditar.style.cssText = `${commonButtonStyle} background-color: #ff9800;`;
        btnEliminar.style.cssText = `${commonButtonStyle} background-color: #f44336;`;
        btnEditar.addEventListener('mouseover', () => { btnEditar.style.backgroundColor = '#e68900'; btnEditar.style.transform = 'scale(1.05)'; });
        btnEditar.addEventListener('mouseout', () => { btnEditar.style.backgroundColor = '#ff9800'; btnEditar.style.transform = 'scale(1)'; });
        btnEliminar.addEventListener('mouseover', () => { btnEliminar.style.backgroundColor = '#d32f2f'; btnEliminar.style.transform = 'scale(1.05)'; });
        btnEliminar.addEventListener('mouseout', () => { btnEliminar.style.backgroundColor = '#f44336'; btnEliminar.style.transform = 'scale(1)'; });
        card.querySelector('.btn-editar').addEventListener('click', () => editar(residente.id));
        card.querySelector('.btn-eliminar').addEventListener('click', () => eliminar(residente.id));
    });
}
function mostrarMensajeCarga(mostrar) {
    mensajeCargando.style.display = mostrar ? 'block' : 'none';
    if (mostrar) {
        mensajeSin.style.display = 'none';
    }
}
function mostrarMensajeSin(mostrar) {
    mensajeSin.style.display = mostrar ? 'block' : 'none';
}
function mostrarFormulario(residente = null) {
    contenedorFormulario.style.display = 'block';
    seccionCrud.scrollIntoView({ behavior: 'smooth', block: 'start' });
    if (contenedorResultadosBusqueda) {
        contenedorResultadosBusqueda.style.display = 'none';
    }
    contenedorFormulario.style.backgroundColor = 'rgba(0, 0, 0, 0.7)';
    contenedorFormulario.style.color = 'white';
    const formElements = formulario.querySelectorAll('label, input, select');
    formElements.forEach(element => { element.style.marginBottom = '10px'; });
    const formGroups = formulario.querySelectorAll('div');
    formGroups.forEach(group => { group.style.marginBottom = '10px'; });
    formulario.reset();
    idInput.value = '';
    idEditando = null;
    tituloFormulario.textContent = 'Agregar Nuevo Residente';
    claveInput.readOnly = false;
    claveInput.style.backgroundColor = '';
    claveInput.style.color = '';
    claveInput.style.fontWeight = '';
    residenciaInput.readOnly = false;
    residenciaInput.style.backgroundColor = '';
    estatuselect.innerHTML = '';
    estatusDisponiblesCatalogo.forEach(estatus => {
        const option = document.createElement('option');
        option.value = estatus.id;
        option.textContent = estatus.descripcion;
        estatuselect.appendChild(option);
    });
    if (floatingButtonsContainer) {
        floatingButtonsContainer.style.display = 'none';
    }
    if (residente) {
        tituloFormulario.textContent = 'Editar Residente';
        idInput.value = residente.id;
        idEditando = residente.id;
        claveInput.value = residente.clave;
        nombreInput.value = residente.nombre;
        residenciaInput.value = residente.residencia;
        emailInput.value = residente.email || ''; // 🚨 CARGA: Cargar el email
        if (qrsPermitidosInput) qrsPermitidosInput.value = residente.qrs_permitidos || 5;
        estatuselect.value = residente.id_estatus;
        claveInput.readOnly = true;
        claveInput.style.backgroundColor = '#FFFACD';
        claveInput.style.color = 'black';
        claveInput.style.fontWeight = 'bold';
        residenciaInput.readOnly = true;
        residenciaInput.style.backgroundColor = '#FFFACD';
    } else {
        const idActivo = ESTATUS_CATALOGO_MAP_DESC_TO_ID['activo'];
        if (idActivo) {
            estatuselect.value = idActivo;
            if (qrsPermitidosInput) qrsPermitidosInput.value = 5;
        }
    }
}
function ocultarFormulario() {
    contenedorFormulario.style.display = 'none';
    formulario.reset();
    idEditando = null;
    if (floatingButtonsContainer) {
        floatingButtonsContainer.style.display = 'flex';
    }
    if (contenedorResultadosBusqueda) {
        contenedorResultadosBusqueda.style.display = 'block';
    }
    contenedorFormulario.style.backgroundColor = '';
    contenedorFormulario.style.color = '';
    const formElements = formulario.querySelectorAll('label, input, select');
    formElements.forEach(element => { element.style.marginBottom = ''; });
    const formGroups = formulario.querySelectorAll('div');
    formGroups.forEach(group => { group.style.marginBottom = ''; });
}
// 8. Funciones CRUD (INVOCANDO CLOUD FUNCTIONS)
async function llamarApi(action, payload = {}) {
    try {
        const auth = getAuth();
        const user = auth.currentUser;
        
        // 1. Verificación de Usuario Autenticado
        if (!user) {
            throw new Error("No se encontró usuario autenticado. Por favor, inicie sesión nuevamente.");
        }
        const functions = getFunctions();
        const callables = ['getAdminZone']; // Lista de acciones que son https.onCall

        if (callables.includes(action)) {
            console.log(`Llamando a Cloud Function (https.onCall): ${action}`);
            
            // Si es una función https.onCall, usamos el SDK de Firebase
            const callable = httpsCallable(functions, action);
            
            // La Cloud Function maneja el token de autenticación internamente.
            // Simplemente enviamos el payload.
            const response = await callable(payload); 
            
            // El resultado de https.onCall está en response.data
            return response.data;
        }

        // 2. Obtención del Token de Autorización
        const idToken = await user.getIdToken();
        
        // =======================================================
        // 🚨 ADECUACIÓN DE ENRUTAMIENTO Y PAYLOAD PARA CARGA MASIVA
        // =======================================================
        let endpoint = CLOUD_FUNCTION_URL; // Por defecto, usa el router CRUD
        let finalPayload = { ...payload };

        // Si la acción es la que el router NO reconoce, usamos el endpoint directo
        if (action === 'cargaMasiva') {
            endpoint = CLOUD_FUNCTION_CARGA_URL;
            
            // Si usamos un endpoint directo (no router), el payload NO debe tener 'action'
            // El endpoint sabe que es carga masiva por la URL
            // NOTA: El router original (crudResidentes) espera { action: 'cargaMasiva', ... }
            // Este endpoint separado solo espera: { fileName: '...', bucketName: '...' }
            // Por lo tanto, el payload ya tiene la forma correcta.
            
        } else {
            // Para todas las demás acciones (CRUD), enviamos el objeto { action: 'guardar', ...payload }
            finalPayload = { action, ...payload };
        }
        // =======================================================

        // 3. Petición al Cloud Function
        const response = await fetch(endpoint, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${idToken}` 
            },
            // Usamos el payload final ajustado
            body: JSON.stringify(finalPayload) 
        });

        // 4. Manejo de Errores de Respuesta (Estatus HTTP 4xx, 5xx)
        if (!response.ok) {
            let errorMessage = response.statusText;
            
            // Intenta leer el cuerpo como JSON (si el backend lo envía)
            try {
                const errorData = await response.json();
                errorMessage = errorData.message || errorMessage;
            } catch (jsonError) {
                // Intenta leer el cuerpo como texto plano
                try {
                    const textError = await response.text();
                    errorMessage = textError || errorMessage;
                } catch (textReadError) {
                    // Si falla la lectura de texto, se mantiene el statusText original.
                }
            }
            
            // Lanza el error con el mensaje de estado y el contenido del cuerpo
            throw new Error(`Error ${response.status}: ${errorMessage}`);
        }

        // 5. Retorno de Respuesta Exitosa (JSON)
        return response.json();
        
    } catch (error) {
        console.error("Error en la llamada a la API:", error);
        throw error;
    }
}

async function guardar(event) {
    event.preventDefault();
    if (!uidCreadorActual) {
        await mostrarAlerta({ title: 'Error', html: 'No se ha detectado el usuario. Por favor, inicie sesión nuevamente.', icon: 'error' });
        return;
    }
    const clave = claveInput.value.trim();
    const nombre = nombreInput.value.trim();
    const residencia = residenciaInput.value.trim();
    const email = emailInput.value.trim(); // 🚨 NUEVO: Obtener el valor del email
    const id_estatus = estatuselect.value;
    let qrs_permitidos = 5;

    if (qrsPermitidosInput) {
        const val = parseInt(qrsPermitidosInput.value.trim(), 10);
        if (isNaN(val) || val < 1 || val > 20) {
            await mostrarAlerta({ title: 'Error', html: 'La cantidad de QRs permitidos debe ser entre 1 y 20.', icon: 'error' });
            return;
        }
        qrs_permitidos = val;
    }

    // 🚨 VALIDACIÓN: Asegurar que todos los campos obligatorios estén completos
    if (!clave || !nombre || !residencia || !id_estatus || !email) {
        await mostrarAlerta({ title: 'Advertencia', html: 'Por favor, complete todos los campos obligatorios (incluyendo el email).', icon: 'warning' });
        return;
    }

    // 🚨 VALIDACIÓN: Verificar el formato del email
    if (!EMAIL_REGEX.test(email)) {
        await mostrarAlerta({ title: 'Error de Formato', html: 'Por favor, ingrese un formato de correo electrónico válido (ej: usuario@dominio.com).', icon: 'error' });
        return;
    }

    // Si el usuario es admin/mantto, debe haber seleccionado una zona.
    if ((_rolUsuarioActual === 'admin' || _rolUsuarioActual === 'mantto') && !_zonaHabitacionalSeleccionadaId) {
        await mostrarAlerta({ title: 'Zona no seleccionada', html: 'Debe seleccionar una zona habitacional para poder guardar.', icon: 'error' });
        return;
    }

    const datos = {
        clave,
        nombre,
        residencia,
        email, 
        qrs_permitidos,
        id_estatus,
        id: idEditando || null,
        // Añadimos la zona seleccionada si el rol es admin/mantto. La CF lo usará.
        zona_habitacional_id: (_rolUsuarioActual === 'admin' || _rolUsuarioActual === 'mantto') ? _zonaHabitacionalSeleccionadaId : undefined
    };
    try {
        const result = await llamarApi('guardar', { data: datos, id: idEditando || null });
        if (result.success) {
            await mostrarAlerta({ title: '¡Éxito!', html: result.message, icon: 'success' });
        } else {
            await mostrarAlerta({ title: 'Error', html: result.message, icon: 'error' });
        }
        ocultarFormulario();
        await cargarCatalogo(true);
    } catch (error) {
        console.error("Error al guardar residente:", error);
        await mostrarAlerta({ title: 'Error', html: `Hubo un problema al guardar el residente: ${error.message}`, icon: 'error' });
    }
}

async function editar(id) {
    const residente = _todosLosOriginales.find(r => r.id === id);
    if (residente) {
        mostrarFormulario(residente);
    } else {
        await mostrarAlerta({ title: 'Error', html: 'No se encontró el residente para editar.', icon: 'error' });
    }
}

async function eliminar(id) {
    const residente = _todosLosOriginales.find(r => r.id === id);
    if (!residente) {
        await mostrarAlerta({ title: 'Error', html: 'El residente no existe.', icon: 'error' });
        return;
    }
    const result = await Swal.fire({
        title: '¿Está seguro?',
        html: `¿Desea eliminar el residente con clave <strong>${residente.clave}</strong> y nombre <strong>${residente.nombre}</strong>?`,
        icon: 'warning',
        showCancelButton: true,
        confirmButtonColor: '#3085d6',
        cancelButtonColor: '#d33',
        confirmButtonText: 'Sí, eliminar',
        cancelButtonText: 'Cancelar'
    });
    if (result.isConfirmed) {
        try {
            const resultCloud = await llamarApi('eliminar', { id });
            if (resultCloud.success) {
                await mostrarAlerta({ title: '¡Eliminado!', html: resultCloud.message, icon: 'success' });
            } else {
                await mostrarAlerta({ title: 'Error', html: resultCloud.message, icon: 'error' });
            }
            await cargarCatalogo(true);
        } catch (error) {
            console.error("Error al eliminar residente:", error);
            await mostrarAlerta({ title: 'Error', html: `Hubo un problema al eliminar el residente: ${error.message}`, icon: 'error' });
        }
    }
}

/**
 * Gestiona todo el proceso de carga masiva: lectura local, validación,
 * subida a Storage, llamada a Cloud Function y reporte de resultados.
 */
/*
async function procesarCargaMasiva(event) {
    const file = event.target.files[0];
    const fileInput = event.target;
    
    if (!file) {
        console.log("No se seleccionó ningún archivo.");
        return;
    }
    fileInput.value = '';
    try {
        // =========================================================
        // ETAPA 1: LECTURA Y VALIDACIÓN LOCAL DEL ARCHIVO EXCEL
        // =========================================================
        
        Swal.fire({
            title: 'Leyendo archivo...',
            text: 'Validando formato y datos. Por favor, espere.',
            icon: 'info',
            showConfirmButton: false,
            allowOutsideClick: false,
            allowEscapeKey: false,
            didOpen: () => { Swal.showLoading(); }
        });

        // Lectura del archivo como ArrayBuffer para XLSX
        const { jsonData, fileReadError } = await new Promise((resolve) => {
            const reader = new FileReader();
            
            reader.onload = (e) => {
                try {
                    const data = new Uint8Array(e.target.result);
                    // Asume que la librería XLSX está cargada globalmente
                    const workbook = XLSX.read(data, { type: 'array' }); 
                    const sheetName = workbook.SheetNames[0];
                    const worksheet = workbook.Sheets[sheetName];
                    
                    // Convierte a Array de Arrays, donde la Fila 1 es jsonData[0]
                    const jsonData = XLSX.utils.sheet_to_json(worksheet, { header: 1 });
                    resolve({ jsonData, fileReadError: null });
                } catch (error) {
                    resolve({ jsonData: null, fileReadError: error });
                }
            };
            
            reader.onerror = (error) => {
                 resolve({ jsonData: null, fileReadError: new Error(`Error de lectura de archivo: ${error.message}`) });
            };
            
            reader.readAsArrayBuffer(file);
        });
        
        if (fileReadError) throw fileReadError;
        
        // Asumiendo que el primer elemento es el encabezado y el resto son datos
        //const encabezados = jsonData[0] ? jsonData[0].map(h => String(h).toLowerCase().trim()) : [];
        const encabezados = jsonData[0] ? jsonData[0].map(h => String(h)) : [];
        const datosResidentes = jsonData.slice(1);
        
        Swal.close(); 
        
        // --- Validaciones Críticas Locales ---
        const limiteRegistros = 500;
        
        if (datosResidentes.length > limiteRegistros) {
            await mostrarAlerta({
                title: 'Límite Excedido',
                html: `El archivo contiene <b>${datosResidentes.length}</b> registros. El límite es de <b>${limiteRegistros}</b>.`,
                icon: 'error'
            });
            fileInput.value = '';
            return;
        }

        if (datosResidentes.length === 0) {
            await mostrarAlerta({ title: 'Archivo Vacío', html: 'El archivo Excel no contiene datos para procesar.', icon: 'warning' });
            fileInput.value = '';
            return;
        }

        // --- Validación de Encabezados y Datos (asumiendo que existen estas funciones) ---
        const erroresEncabezados = validarEncabezados(encabezados);
        if (erroresEncabezados.length > 0) {
             await mostrarAlerta({
                 title: 'Encabezados Faltantes',
                 html: `Faltan:<br><strong>${erroresEncabezados.join(', ')}</strong>`,
                 icon: 'error'
             });
             fileInput.value = '';
             return;
        }

        const erroresDatos = validarDatosResidentes(datosResidentes, encabezados);
        if (erroresDatos.length > 0) {
             const result = await Swal.fire({ 
                 title: 'Errores en los Datos',
                 html: 'Se encontraron errores de validación en los datos. Corrija el archivo.', 
                 icon: 'error', 
                 showCancelButton: true,
                 confirmButtonText: 'Exportar Errores',
                 cancelButtonText: 'Cerrar'
             });
             if (result.isConfirmed) {
                 // Asume que tienes la función exportarErroresAExcel definida
                 exportarErroresAExcel(erroresDatos); 
             }
             fileInput.value = '';
             return;
        }
        
        // --- Confirmación del Usuario ---
        const confirmacion = await Swal.fire({
            title: '¿Deseas cargar este archivo?',
            text: `Se cargará el archivo ${file.name} con ${datosResidentes.length} registros.`,
            icon: 'question',
            showCancelButton: true,
            confirmButtonText: 'Sí, cargar archivo',
            cancelButtonText: 'Cancelar'
        });

        if (!confirmacion.isConfirmed) {
            fileInput.value = '';
            return;
        }

        // =========================================================
        // ETAPA 2: SUBIDA DEL ARCHIVO A CLOUD STORAGE
        // =========================================================

        Swal.fire({
            title: 'Subiendo archivo...',
            html: `Se subirá <b>${file.name}</b> a Cloud Storage.<br>Por favor, no cierre esta ventana.`,
            icon: 'info',
            showConfirmButton: false,
            allowOutsideClick: false,
            didOpen: () => { Swal.showLoading(); }
        });
        
        const auth = getAuth(); 
        const adminUser = auth.currentUser;
        if (!adminUser) throw new Error("No se encontró usuario administrador autenticado.");

        const nombreDelArchivoSubido = file.name;
        const uploadFileName = `uploads/${nombreDelArchivoSubido}`; 
        
        // Asume que storageRef, storage y uploadBytes están definidas/importadas
        const storageReference = storageRef(storage, uploadFileName);
        const uploadResult = await uploadBytes(storageReference, file);

        const bucketName = uploadResult.ref.bucket;
        const fileNameInStorage = uploadResult.ref.name; 
        
        // =========================================================
        // ETAPA 3: LLAMADA A LA CLOUD FUNCTION DE PROCESAMIENTO
        // =========================================================
        
        Swal.fire({
            title: 'Iniciando carga...',
            html: `Llamando al servidor para iniciar el procesamiento masivo de datos.<br><span id="timer-status"></span>`,
            icon: 'info',
            showConfirmButton: false,
            allowOutsideClick: false,
            didOpen: () => { Swal.showLoading(); }
        });

        // Contador de tiempo
        const startTime = performance.now(); 
        const timerElement = document.getElementById('timer-status');

        const timerInterval = setInterval(() => {
        const currentTime = performance.now();
        const elapsedTime = ((currentTime - startTime) / 1000).toFixed(2);
        // 🚨 Actualizar el texto del span con el tiempo transcurrido
        if (timerElement) {
            timerElement.innerHTML = `${elapsedTime} segundos`; 
        }
        }, 100); // Actualiza cada 100 milisegundos

        //timerElement.innerHTML = 'Calculando latencia...'; 
            
        // Llamada a la Cloud Function
        const resultCloud = await llamarApi('cargaMasiva', { 
            fileName: fileNameInStorage, 
            bucketName: bucketName,
            adminUid: adminUser.uid,
            zonaHabitacionalClave: _zonaHabitacionalSeleccionadaClave
        });
        clearInterval(timerInterval);
        // Registrar tiempo de finalización
        const endTime = performance.now();
        const duration = ((endTime - startTime) / 1000).toFixed(2); // Duración en segundos


        // =========================================================
        // ETAPA 4: REPORTE FINAL DE RESULTADOS
        // =========================================================

        if (resultCloud.success) {
            const finalSummary = resultCloud.summary; 
            
            // Función auxiliar para formatear la lista de errores
            const formatExecutionErrors = (errorsArray) => {
                if (!errorsArray || errorsArray.length === 0) return '';
                
                let listHtml = '<h4 style="color: red; margin-top: 10px;">❌ Errores de Ejecución:</h4>';
                listHtml += '<ul style="text-align: left; max-height: 200px; overflow-y: auto; padding-left: 20px; font-size: 0.9em;">';
                
                errorsArray.forEach(errorMsg => {
                    listHtml += `<li style="margin-bottom: 5px;">${errorMsg}</li>`;
                });
                listHtml += '</ul>';
                return listHtml;
            };
            
            // Formatear los errores de ejecución (si existen)
            const detailedErrorsHtml = formatExecutionErrors(finalSummary.erroresDetalle);


            let htmlMessage = `
                <p style="text-align: left;">Proceso finalizado con ${finalSummary.errores > 0 ? 'Advertencias' : 'Éxito'}.</p>
                <p style="text-align: left; font-weight: bold; color: green;">⏱️ Tiempo de procesamiento: ${duration} segundos</p>
                <ul style="text-align: left; list-style-type: none; padding-left: 0;">
                    <li>✅ **Agregados:** ${finalSummary.agregar || 0}</li>
                    <li>🔄 **Actualizados:** ${finalSummary.actualizar || 0}</li>
                    <li>🗑️ **Eliminados:** ${finalSummary.eliminar || 0}</li>
                    <li style="${finalSummary.errores > 0 ? 'color: red; font-weight: bold;' : 'color: green;'}">
                        ${finalSummary.errores > 0 ? '🚨' : '✅'} **Errores Totales:** ${finalSummary.errores || 0}
                    </li>
                </ul>
                
                ${detailedErrorsHtml} `; // Inyección del detalle de errores
            
            // Determinar el ícono y título final
            const finalIcon = finalSummary.errores > 0 ? 'warning' : 'success';
            const finalTitle = finalSummary.errores > 0 ? 'Carga Finalizada con Advertencias' : '¡Carga Exitosa!';
            
            await mostrarAlerta({ 
                title: finalTitle, 
                html: htmlMessage, 
                icon: finalIcon, 
                showConfirmButton: true, // Forzar la aparición del botón "OK"
                timer: undefined        // Asegurar que no haya un temporizador                
            });
            await cargarCatalogo(true); 
            console.log("Catálogo recargado después de la carga masiva.");

        } // <-- Cierre del IF (resultCloud.success)

    } // <-- Cierre del TRY principal

    catch (error) {
        // =========================================================
        // MANEJO DE ERRORES CRÍTICOS (General Catch)
        // =========================================================
        console.error("Error CRÍTICO en la carga masiva (Frontend):", error);
        
        let errorMessage = error.message || "Ocurrió un error desconocido. Revise los logs del navegador.";
        
        // Si el error viene de la Cloud Function (Error 400/500), se extrae el mensaje y el detalle
        if (error.apiResponse && typeof error.apiResponse === 'object') {
            
            errorMessage = error.apiResponse.message || errorMessage;
            
            if (error.apiResponse.errors && error.apiResponse.errors.length > 0) {
                 // Errores de validación previa (del bloque F en el backend)
                let detailList = error.apiResponse.errors.map(e => `- ${e.message}`).join('<br>');
                errorMessage += `<br><br><b>Detalle de Validación Previa:</b><br><ul style="text-align: left; padding-left: 20px;">${detailList}</ul>`;
            }
        }

        await mostrarAlerta({
            title: 'Error de Procesamiento',
            html: `Ocurrió un error crítico: <br><br><strong>${errorMessage}</strong>`,
            icon: 'error'
        });

        // Limpia el input de archivo para permitir una nueva selección
        if (fileInput) fileInput.value = '';
    }
} */

    // sResidentes.js

    /*
async function procesarCargaMasiva(event) {
    const file = event.target.files[0];
    const fileInput = event.target;
    
    if (!file) {
        console.log("No se seleccionó ningún archivo.");
        return;
    }
    fileInput.value = '';

    // =========================================================
    // 🚨 CAMBIO 1: VALIDACIÓN DE ZONA PARA ROLES SELECCIONABLES (Evita el error "AUSENTE")
    // =========================================================
    // Se asume que _rolUsuarioActual y _zonaHabitacionalSeleccionadaClave son variables globales.
    const rolesQueDebenSeleccionarZona = ['admin', 'mantto']; 
    let zonaClaveAUsar = _zonaHabitacionalSeleccionadaClave;

    // Si la variable global es null/undefined, intentar leer directamente del localStorage
    if (!zonaClaveAUsar) { // <--- Si no se cargó globalmente a tiempo
        zonaClaveAUsar = localStorage.getItem('zonaAdminClave'); // <--- Leer directamente del storage
    }  

    if (_rolUsuarioActual && 
        rolesQueDebenSeleccionarZona.includes(_rolUsuarioActual.toLowerCase()) && 
        !zonaClaveAUsar
    ) {
        // Si no hay clave de zona para un rol seleccionable, forzamos un error local.
        await mostrarAlerta({ 
            title: 'Zona de Trabajo Faltante', 
            html: 'El rol <b>' + _rolUsuarioActual + '</b> debe tener una Zona de Trabajo seleccionada para realizar la carga masiva.', 
            icon: 'warning' 
        });
        fileInput.value = '';
        return;
    }
    // -----------------------------------------------------------------------------
    
    try {
        // =========================================================
        // ETAPA 1: LECTURA Y VALIDACIÓN LOCAL DEL ARCHIVO EXCEL
        // =========================================================
        
        Swal.fire({
            title: 'Leyendo archivo...',
            text: 'Validando formato y datos. Por favor, espere.',
            icon: 'info',
            showConfirmButton: false,
            allowOutsideClick: false,
            allowEscapeKey: false,
            didOpen: () => { Swal.showLoading(); }
        });

        // Lectura del archivo como ArrayBuffer para XLSX
        const { jsonData, fileReadError } = await new Promise((resolve) => {
            const reader = new FileReader();
            
            reader.onload = (e) => {
                try {
                    const data = new Uint8Array(e.target.result);
                    // Asume que la librería XLSX está cargada globalmente
                    const workbook = XLSX.read(data, { type: 'array' }); 
                    const sheetName = workbook.SheetNames[0];
                    const worksheet = workbook.Sheets[sheetName];
                    
                    // Convierte a Array de Arrays, donde la Fila 1 es jsonData[0]
                    const jsonData = XLSX.utils.sheet_to_json(worksheet, { header: 1 });
                    resolve({ jsonData, fileReadError: null });
                } catch (error) {
                    resolve({ jsonData: null, fileReadError: error });
                }
            };
            
            reader.onerror = (error) => {
                resolve({ jsonData: null, fileReadError: new Error(`Error de lectura de archivo: ${error.message}`) });
            };
            
            reader.readAsArrayBuffer(file);
        });
        
        if (fileReadError) throw fileReadError;
        
        // Asumiendo que el primer elemento es el encabezado y el resto son datos
        const encabezados = jsonData[0] ? jsonData[0].map(h => String(h)) : [];
        const datosResidentes = jsonData.slice(1);
        
        Swal.close(); 
        
        // --- Validaciones Críticas Locales ---
        const limiteRegistros = 500;
        
        if (datosResidentes.length > limiteRegistros) {
            await mostrarAlerta({
                title: 'Límite Excedido',
                html: `El archivo contiene <b>${datosResidentes.length}</b> registros. El límite es de <b>${limiteRegistros}</b>.`,
                icon: 'error'
            });
            fileInput.value = '';
            return;
        }

        if (datosResidentes.length === 0) {
            await mostrarAlerta({ title: 'Archivo Vacío', html: 'El archivo Excel no contiene datos para procesar.', icon: 'warning' });
            fileInput.value = '';
            return;
        }

        // --- Validación de Encabezados y Datos (asumiendo que existen estas funciones) ---
        const erroresEncabezados = validarEncabezados(encabezados);
        if (erroresEncabezados.length > 0) {
             await mostrarAlerta({
                 title: 'Encabezados Faltantes',
                 html: `Faltan:<br><strong>${erroresEncabezados.join(', ')}</strong>`,
                 icon: 'error'
             });
             fileInput.value = '';
             return;
        }

        const erroresDatos = validarDatosResidentes(datosResidentes, encabezados);
        if (erroresDatos.length > 0) {
             const result = await Swal.fire({ 
                 title: 'Errores en los Datos',
                 html: 'Se encontraron errores de validación en los datos. Corrija el archivo.', 
                 icon: 'error', 
                 showCancelButton: true,
                 confirmButtonText: 'Exportar Errores',
                 cancelButtonText: 'Cerrar'
             });
             if (result.isConfirmed) {
                 // Asume que tienes la función exportarErroresAExcel definida
                 exportarErroresAExcel(erroresDatos); 
             }
             fileInput.value = '';
             return;
        }
        
        // --- Confirmación del Usuario ---
        const confirmacion = await Swal.fire({
            title: '¿Deseas cargar este archivo?',
            text: `Se cargará el archivo ${file.name} con ${datosResidentes.length} registros.`,
            icon: 'question',
            showCancelButton: true,
            confirmButtonText: 'Sí, cargar archivo',
            cancelButtonText: 'Cancelar'
        });

        if (!confirmacion.isConfirmed) {
            fileInput.value = '';
            return;
        }

        // =========================================================
        // ETAPA 2: SUBIDA DEL ARCHIVO A CLOUD STORAGE
        // =========================================================

        Swal.fire({
            title: 'Subiendo archivo...',
            html: `Se subirá <b>${file.name}</b> a Cloud Storage.<br>Por favor, no cierre esta ventana.`,
            icon: 'info',
            showConfirmButton: false,
            allowOutsideClick: false,
            didOpen: () => { Swal.showLoading(); }
        });
        
        const auth = getAuth(); 
        const adminUser = auth.currentUser;
        if (!adminUser) throw new Error("No se encontró usuario administrador autenticado.");

        const nombreDelArchivoSubido = file.name;
        const uploadFileName = `uploads/${nombreDelArchivoSubido}`; 
        
        // Asume que storageRef, storage y uploadBytes están definidas/importadas
        const storageReference = storageRef(storage, uploadFileName);
        const uploadResult = await uploadBytes(storageReference, file);

        const bucketName = uploadResult.ref.bucket;
        const fileNameInStorage = uploadResult.ref.name; 
        
        // =========================================================
        // ETAPA 3: LLAMADA A LA CLOUD FUNCTION DE PROCESAMIENTO
        // =========================================================
        
        Swal.fire({
            title: 'Iniciando carga...',
            html: `Llamando al servidor para iniciar el procesamiento masivo de datos.<br><span id="timer-status"></span>`,
            icon: 'info',
            showConfirmButton: false,
            allowOutsideClick: false,
            didOpen: () => { Swal.showLoading(); }
        });

        // Contador de tiempo
        const startTime = performance.now(); 
        const timerElement = document.getElementById('timer-status');

        const timerInterval = setInterval(() => {
        const currentTime = performance.now();
        const elapsedTime = ((currentTime - startTime) / 1000).toFixed(2);
        // Actualizar el texto del span con el tiempo transcurrido
        if (timerElement) {
            timerElement.innerHTML = `${elapsedTime} segundos`; 
        }
        }, 100); // Actualiza cada 100 milisegundos

        // Llamada a la Cloud Function
        const resultCloud = await llamarApi('cargaMasiva', { 
            fileName: fileNameInStorage, 
            bucketName: bucketName,
            adminUid: adminUser.uid,
            // 🌟 CAMBIO CRÍTICO: Aseguramos el envío del valor de la clave de zona
            zonaHabitacionalClave: zonaClaveAUsar 
        });
        clearInterval(timerInterval);
        // Registrar tiempo de finalización
        const endTime = performance.now();
        const duration = ((endTime - startTime) / 1000).toFixed(2); // Duración en segundos


        // =========================================================
        // ETAPA 4: REPORTE FINAL DE RESULTADOS
        // =========================================================

        if (resultCloud.success) {
            const finalSummary = resultCloud.summary; 
            
            // Función auxiliar para formatear la lista de errores
            const formatExecutionErrors = (errorsArray) => {
                if (!errorsArray || errorsArray.length === 0) return '';
                
                let listHtml = '<h4 style="color: red; margin-top: 10px;">❌ Errores de Ejecución:</h4>';
                listHtml += '<ul style="text-align: left; max-height: 200px; overflow-y: auto; padding-left: 20px; font-size: 0.9em;">';
                
                errorsArray.forEach(errorMsg => {
                    listHtml += `<li style="margin-bottom: 5px;">${errorMsg}</li>`;
                });
                listHtml += '</ul>';
                return listHtml;
            };
            
            // Formatear los errores de ejecución (si existen)
            const detailedErrorsHtml = formatExecutionErrors(finalSummary.erroresDetalle);


            let htmlMessage = `
                <p style="text-align: left;">Proceso finalizado con ${finalSummary.errores > 0 ? 'Advertencias' : 'Éxito'}.</p>
                <p style="text-align: left; font-weight: bold; color: green;">⏱️ Tiempo de procesamiento: ${duration} segundos</p>
                <ul style="text-align: left; list-style-type: none; padding-left: 0;">
                    <li>✅ **Agregados:** ${finalSummary.agregar || 0}</li>
                    <li>🔄 **Actualizados:** ${finalSummary.actualizar || 0}</li>
                    <li>🗑️ **Eliminados:** ${finalSummary.eliminar || 0}</li>
                    <li style="${finalSummary.errores > 0 ? 'color: red; font-weight: bold;' : 'color: green;'}">
                        ${finalSummary.errores > 0 ? '🚨' : '✅'} **Errores Totales:** ${finalSummary.errores || 0}
                    </li>
                </ul>
                
                ${detailedErrorsHtml} `; // Inyección del detalle de errores
            
            // Determinar el ícono y título final
            const finalIcon = finalSummary.errores > 0 ? 'warning' : 'success';
            const finalTitle = finalSummary.errores > 0 ? 'Carga Finalizada con Advertencias' : '¡Carga Exitosa!';
            
            await mostrarAlerta({ 
                title: finalTitle, 
                html: htmlMessage, 
                icon: finalIcon, 
                showConfirmButton: true, 
                timer: undefined                
            });
            await cargarCatalogo(true); 
            console.log("Catálogo recargado después de la carga masiva.");

        } // <-- Cierre del IF (resultCloud.success)

    } // <-- Cierre del TRY principal

    catch (error) {
        // =========================================================
        // MANEJO DE ERRORES CRÍTICOS (General Catch)
        // =========================================================
        console.error("Error CRÍTICO en la carga masiva (Frontend):", error);
        
        let errorMessage = error.message || "Ocurrió un error desconocido. Revise los logs del navegador.";
        
        // Si el error viene de la Cloud Function (Error 400/500), se extrae el mensaje y el detalle
        if (error.apiResponse && typeof error.apiResponse === 'object') {
            
            errorMessage = error.apiResponse.message || errorMessage;
            
            if (error.apiResponse.errors && error.apiResponse.errors.length > 0) {
                 // Errores de validación previa (del bloque F en el backend)
                 let detailList = error.apiResponse.errors.map(e => `- ${e.message}`).join('<br>');
                 errorMessage += `<br><br><b>Detalle de Validación Previa:</b><br><ul style="text-align: left; padding-left: 20px;">${detailList}</ul>`;
            }
        }

        await mostrarAlerta({
            title: 'Error de Procesamiento',
            html: `Ocurrió un error crítico: <br><br><strong>${errorMessage}</strong>`,
            icon: 'error'
        });

        // Limpia el input de archivo para permitir una nueva selección
        if (fileInput) fileInput.value = '';
    }
}
*/
    /*
async function procesarCargaMasiva(event) {
    const file = event.target.files[0];
    const fileInput = event.target;
    
    if (!file) {
        console.log("No se seleccionó ningún archivo.");
        return;
    }

    // =========================================================
    // 🚨 VALIDACIÓN DE ZONA PARA ROLES SELECCIONABLES
    // =========================================================
    const rolesQueDebenSeleccionarZona = ['admin', 'mantto']; 
    let zonaClaveAUsar = _zonaHabitacionalSeleccionadaClave;

    if (!zonaClaveAUsar) {
        zonaClaveAUsar = localStorage.getItem('zonaAdminClave');
    }  

    if (_rolUsuarioActual && 
        rolesQueDebenSeleccionarZona.includes(_rolUsuarioActual.toLowerCase()) && 
        !zonaClaveAUsar
    ) {
        await mostrarAlerta({ 
            title: 'Zona de Trabajo Faltante', 
            html: 'El rol <b>' + _rolUsuarioActual + '</b> debe tener una Zona de Trabajo seleccionada.', 
            icon: 'warning' 
        });
        fileInput.value = '';
        return;
    }
    
    try {
        // =========================================================
        // ETAPA 1: LECTURA Y VALIDACIÓN LOCAL
        // =========================================================
        Swal.fire({
            title: 'Leyendo archivo...',
            text: 'Validando formato y datos. Por favor, espere.',
            icon: 'info',
            showConfirmButton: false,
            allowOutsideClick: false,
            didOpen: () => { Swal.showLoading(); }
        });

        const { jsonData, fileReadError } = await new Promise((resolve) => {
            const reader = new FileReader();
            reader.onload = (e) => {
                try {
                    const data = new Uint8Array(e.target.result);
                    const workbook = XLSX.read(data, { type: 'array' }); 
                    const sheetName = workbook.SheetNames[0];
                    const worksheet = workbook.Sheets[sheetName];
                    const jsonData = XLSX.utils.sheet_to_json(worksheet, { header: 1 });
                    resolve({ jsonData, fileReadError: null });
                } catch (error) {
                    resolve({ jsonData: null, fileReadError: error });
                }
            };
            reader.onerror = (error) => resolve({ jsonData: null, fileReadError: error });
            reader.readAsArrayBuffer(file);
        });
        
        if (fileReadError) throw fileReadError;
        
        const encabezados = jsonData[0] ? jsonData[0].map(h => String(h)) : [];
        const datosResidentes = jsonData.slice(1);
        
        // Validaciones Locales
        const limiteRegistros = 500;
        if (datosResidentes.length > limiteRegistros || datosResidentes.length === 0) {
            const msg = datosResidentes.length === 0 ? 'El archivo está vacío.' : `Máximo ${limiteRegistros} registros.`;
            await mostrarAlerta({ title: 'Error de archivo', html: msg, icon: 'error' });
            fileInput.value = '';
            return;
        }

        const erroresEncabezados = validarEncabezados(encabezados);
        if (erroresEncabezados.length > 0) {
             await mostrarAlerta({ title: 'Encabezados Faltantes', html: `Faltan: ${erroresEncabezados.join(', ')}`, icon: 'error' });
             fileInput.value = '';
             return;
        }

        const erroresDatos = validarDatosResidentes(datosResidentes, encabezados);
        if (erroresDatos.length > 0) {
             const result = await Swal.fire({ 
                 title: 'Errores en los Datos',
                 html: 'Se encontraron errores de validación. Corrija el archivo.', 
                 icon: 'error', 
                 showCancelButton: true,
                 confirmButtonText: 'Exportar Errores',
                 cancelButtonText: 'Cerrar'
             });
             if (result.isConfirmed) exportarErroresAExcel(erroresDatos); 
             fileInput.value = '';
             return;
        }
        
        const confirmacion = await Swal.fire({
            title: '¿Deseas cargar este archivo?',
            text: `${file.name} con ${datosResidentes.length} registros.`,
            icon: 'question',
            showCancelButton: true,
            confirmButtonText: 'Sí, cargar',
            cancelButtonText: 'Cancelar'
        });

        if (!confirmacion.isConfirmed) {
            fileInput.value = '';
            return;
        }

        // =========================================================
        // ETAPA 2: SUBIDA A STORAGE
        // =========================================================
        Swal.fire({
            title: 'Subiendo archivo...',
            html: `Subiendo <b>${file.name}</b>...`,
            icon: 'info',
            showConfirmButton: false,
            allowOutsideClick: false,
            didOpen: () => { Swal.showLoading(); }
        });
        
        const auth = getAuth(); 
        const adminUser = auth.currentUser;
        if (!adminUser) throw new Error("No autenticado.");

        const uploadFileName = `uploads/${Date.now()}_${file.name}`; 
        const storageReference = storageRef(storage, uploadFileName);
        const uploadResult = await uploadBytes(storageReference, file);

        // =========================================================
        // ETAPA 3: PROCESAMIENTO (CLOUD FUNCTION)
        // =========================================================
        Swal.fire({
            title: 'Procesando...',
            html: `Iniciando carga masiva. Por favor espere...<br><br><b id="timer-status">0.00 segundos</b>`,
            icon: 'info',
            showConfirmButton: false,
            allowOutsideClick: false,
            didOpen: () => { Swal.showLoading(); }
        });

        const startTime = performance.now(); 
        const timerInterval = setInterval(() => {
            const elapsed = ((performance.now() - startTime) / 1000).toFixed(2);
            const el = document.getElementById('timer-status');
            if (el) el.innerText = `${elapsed} segundos`;
        }, 100);

        const resultCloud = await llamarApi('cargaMasiva', { 
            fileName: uploadResult.ref.name, 
            bucketName: uploadResult.ref.bucket,
            adminUid: adminUser.uid,
            zonaHabitacionalClave: zonaClaveAUsar 
        });

        clearInterval(timerInterval);
        const duration = ((performance.now() - startTime) / 1000).toFixed(2);

        // =========================================================
        // ETAPA 4: REPORTE FINAL CON LIGA DE EXCEL
        // =========================================================
        if (resultCloud.success) {
            const finalSummary = resultCloud.summary; 
            const urlReporte = resultCloud.urlReporte; // Obtenemos la URL del backend

            // Construcción del HTML de resultados
            let htmlMessage = `
                <div style="text-align: left; font-size: 0.95em;">
                    <p style="color: green;"><b>⏱️ Tiempo:</b> ${duration} segundos</p>
                    <hr>
                    <ul style="list-style: none; padding: 0;">
                        <li>✅ <b>Agregados:</b> ${finalSummary.agregar || 0}</li>
                        <li>🔄 <b>Actualizados:</b> ${finalSummary.actualizar || 0}</li>
                        <li>🗑️ <b>Eliminados:</b> ${finalSummary.eliminar || 0}</li>
                        <li style="margin-top: 10px; color: ${finalSummary.errores > 0 ? 'red' : 'inherit'};">
                            ${finalSummary.errores > 0 ? '🚨' : '✅'} <b>Errores Totales:</b> ${finalSummary.errores || 0}
                        </li>
                    </ul>
                </div>`;

            // SI HAY LIGA DE EXCEL, AGREGAMOS EL BOTÓN
            if (urlReporte) {
                htmlMessage += `
                    <div style="margin-top: 20px;">
                        <a href="${urlReporte}" target="_blank" 
                           style="display: inline-block; padding: 12px 20px; background-color: #28a745; color: white; text-decoration: none; border-radius: 5px; font-weight: bold; box-shadow: 0 2px 4px rgba(0,0,0,0.2);">
                           📥 DESCARGAR REPORTE DE ERRORES (CSV)
                        </a>
                    </div>`;
            }

            // Inyectar detalles de error adicionales si existen en texto
            if (finalSummary.erroresDetalle && finalSummary.erroresDetalle.length > 0) {
                htmlMessage += `
                    <div style="margin-top: 15px; max-height: 150px; overflow-y: auto; background: #fff5f5; padding: 10px; border: 1px solid #ffcccc; font-size: 0.85em; text-align: left;">
                        ${finalSummary.erroresDetalle.map(e => `• ${e}`).join('<br>')}
                    </div>`;
            }

            await Swal.fire({ 
                title: finalSummary.errores > 0 ? 'Finalizado con Advertencias' : '¡Carga Exitosa!', 
                html: htmlMessage, 
                icon: finalSummary.errores > 0 ? 'warning' : 'success', 
                confirmButtonText: 'Entendido',
                width: '500px'
            });

            fileInput.value = '';
            await cargarCatalogo(true); 
        }

    } catch (error) {
        console.error("Error CRÍTICO:", error);
        await mostrarAlerta({
            title: 'Error de Procesamiento',
            html: `No se pudo completar la carga: <br><strong>${error.message}</strong>`,
            icon: 'error'
        });
        fileInput.value = '';
    }
}


async function procesarCargaMasiva(event) {
    const file = event.target.files[0];
    const fileInput = event.target;
    
    if (!file) return;

    // 1. Validación de Zona
    const rolesQueDebenSeleccionarZona = ['admin', 'mantto']; 
    let zonaClaveAUsar = _zonaHabitacionalSeleccionadaClave || localStorage.getItem('zonaAdminClave');

    if (_rolUsuarioActual && rolesQueDebenSeleccionarZona.includes(_rolUsuarioActual.toLowerCase()) && !zonaClaveAUsar) {
        await mostrarAlerta({ 
            title: 'Zona de Trabajo Faltante', 
            html: 'Debe seleccionar una Zona de Trabajo.', 
            icon: 'warning' 
        });
        fileInput.value = '';
        return;
    }
    
    try {
        // 2. Lectura y preparación
        const dataArrayBuffer = await file.arrayBuffer();
        const workbook = XLSX.read(dataArrayBuffer, { type: 'array' });
        const jsonData = XLSX.utils.sheet_to_json(workbook.Sheets[workbook.SheetNames[0]]);
        const totalRegistros = jsonData.length;

        if (totalRegistros === 0) throw new Error("El archivo está vacío.");

        // 3. Subida a Storage
        Swal.fire({
            title: 'Subiendo archivo...',
            text: 'Preparando datos...',
            icon: 'info',
            showConfirmButton: false,
            allowOutsideClick: false,
            didOpen: () => { Swal.showLoading(); }
        });
        
        const auth = getAuth(); 
        const uploadFileName = `uploads/${Date.now()}_${file.name}`; 
        const storageReference = storageRef(storage, uploadFileName);
        const uploadResult = await uploadBytes(storageReference, file);

        // 4. Procesamiento y Barra de Progreso
        Swal.fire({
            title: 'Procesando Residentes',
            html: `
                <div style="margin-bottom: 10px;">Procesando <b>${totalRegistros}</b> registros...</div>
                <div style="width: 100%; background: #eee; border-radius: 10px; height: 20px; overflow: hidden; margin-bottom: 10px;">
                    <div id="barra-progreso" style="width: 0%; height: 100%; background: #3085d6; transition: width 0.3s ease;"></div>
                </div>
                <div style="display: flex; justify-content: space-between; font-size: 0.8em;">
                    <b id="status-registros">0 de ${totalRegistros}</b>
                    <b id="timer-status">0.00 segundos</b>
                </div>`,
            icon: 'info',
            showConfirmButton: false,
            allowOutsideClick: false,
            didOpen: () => { Swal.showLoading(); }
        });

        const startTime = performance.now();
        let progresoSimulado = 0;

        const timerInterval = setInterval(() => {
            const elapsedMs = performance.now() - startTime;
            const elapsedSec = Math.floor(elapsedMs / 1000);
            const min = Math.floor(elapsedSec / 60);
            const seg = elapsedSec % 60;
            
            const textoTime = min > 0 ? `${min} min ${seg} seg` : `${(elapsedMs / 1000).toFixed(2)} seg`;
            const elTime = document.getElementById('timer-status');
            if (elTime) elTime.innerText = textoTime;

            if (progresoSimulado < 95) {
                progresoSimulado += 0.3;
                const elBarra = document.getElementById('barra-progreso');
                const elStatus = document.getElementById('status-registros');
                if (elBarra) elBarra.style.width = `${progresoSimulado}%`;
                if (elStatus) elStatus.innerText = `${Math.floor((progresoSimulado / 100) * totalRegistros)} de ${totalRegistros}`;
            }
        }, 150);

        // Llamada a la API (Sin cambios en tu lógica original)
        const resultCloud = await llamarApi('cargaMasiva', { 
            fileName: uploadResult.ref.name, 
            bucketName: uploadResult.ref.bucket,
            adminUid: auth.currentUser.uid,
            zonaHabitacionalClave: zonaClaveAUsar 
        });

        clearInterval(timerInterval);
        
        const totalMs = performance.now() - startTime;
        const fMin = Math.floor((totalMs / 1000) / 60);
        const fSeg = Math.floor((totalMs / 1000) % 60);
        const durationText = fMin > 0 ? `${fMin} min ${fSeg} seg` : `${(totalMs / 1000).toFixed(2)} segundos`;

        // 5. Reporte Final
        if (resultCloud.success) {
            const finalSummary = resultCloud.summary || resultCloud; 
            let htmlMessage = `
                <div style="text-align: left; font-size: 0.95em;">
                    <p style="color: #2e7d32;"><b>⏱️ Tiempo total:</b> ${durationText}</p>
                    <p><b>📊 Registros:</b> ${totalRegistros}</p>
                    <hr style="border: 0; border-top: 1px solid #eee;">
                    <ul style="list-style: none; padding: 0;">
                        <li>✅ Agregados: ${finalSummary.agregar || 0}</li>
                        <li>🔄 Actualizados: ${finalSummary.actualizar || 0}</li>
                        <li>🗑️ Eliminados: ${finalSummary.eliminar || 0}</li>
                        <li style="margin-top: 10px; color: ${finalSummary.errores > 0 ? '#d32f2f' : '#2e7d32'}; font-weight: bold;">
                            ${finalSummary.errores > 0 ? '🚨' : '✅'} Errores: ${finalSummary.errores || 0}
                        </li>
                    </ul>
                </div>`;

            if (finalSummary.erroresDetalle && finalSummary.erroresDetalle.length > 0) {
                htmlMessage += `
                    <div style="margin-top: 15px; text-align: left;">
                        <label style="font-size: 0.8em; font-weight: bold; color: #d32f2f;">OBSERVACIONES:</label>
                        <div style="max-height: 160px; overflow-y: auto; background: #fff5f5; border: 1px solid #ffcccc; padding: 10px; font-family: monospace; font-size: 0.85em; margin-top: 5px; border-radius: 4px;">
                            ${finalSummary.erroresDetalle.map(e => `• ${e}`).join('<br>')}
                        </div>
                    </div>`;
            }

            await Swal.fire({ 
                title: finalSummary.errores > 0 ? 'Carga con Observaciones' : '¡Carga Exitosa!', 
                html: htmlMessage, 
                icon: finalSummary.errores > 0 ? 'warning' : 'success', 
                confirmButtonText: 'Entendido',
                width: '500px'
            });

            fileInput.value = '';
            await cargarCatalogo(true); 
        }

    } catch (error) {
        console.error("Error:", error);
        await mostrarAlerta({
            title: 'Error',
            html: `No se completó la carga: ${error.message}`,
            icon: 'error'
        });
        fileInput.value = '';
    }
}
*/
async function procesarCargaMasiva(event) {
    const file = event.target.files[0];
    const fileInput = event.target;
    if (!file) return;

    // --- Lógica de validación de zona (Sin cambios) ---
    const rolesQueDebenSeleccionarZona = ['admin', 'mantto']; 
    let zonaClaveAUsar = _zonaHabitacionalSeleccionadaClave || localStorage.getItem('zonaAdminClave');

    if (_rolUsuarioActual && rolesQueDebenSeleccionarZona.includes(_rolUsuarioActual.toLowerCase()) && !zonaClaveAUsar) {
        await mostrarAlerta({ title: 'Zona de Trabajo Faltante', html: 'Debe seleccionar una Zona de Trabajo.', icon: 'warning' });
        fileInput.value = '';
        return;
    }
    
    try {
        const dataArrayBuffer = await file.arrayBuffer();
        const workbook = XLSX.read(dataArrayBuffer, { type: 'array' });
        const jsonData = XLSX.utils.sheet_to_json(workbook.Sheets[workbook.SheetNames[0]]);
        const totalRegistros = jsonData.length;
        if (totalRegistros === 0) throw new Error("El archivo está vacío.");

        // Subida a Storage
        Swal.fire({ title: 'Subiendo archivo...', text: 'Preparando datos...', icon: 'info', showConfirmButton: false, allowOutsideClick: false, didOpen: () => { Swal.showLoading(); } });
        const auth = getAuth(); 
        const storageReference = storageRef(storage, `uploads/${Date.now()}_${file.name}`);
        const uploadResult = await uploadBytes(storageReference, file);

        // --- PROCESAMIENTO CON BARRA ANIMADA ---
        Swal.fire({
            title: 'Procesando Residentes',
            html: `
                <div id="texto-estado" style="margin-bottom: 10px;">Procesando <b>${totalRegistros}</b> registros...</div>
                <div style="width: 100%; background: #eee; border-radius: 10px; height: 20px; overflow: hidden; margin-bottom: 10px; position: relative;">
                    <div id="barra-progreso" style="width: 0%; height: 100%; background: #3085d6; transition: width 0.4s ease;"></div>
                    <div id="brillo-barra" style="display:none; position: absolute; top: 0; left: -100%; width: 100%; height: 100%; background: linear-gradient(90deg, transparent, rgba(255,255,255,0.4), transparent); animation: deslizar 1.5s infinite;"></div>
                </div>
                <div style="display: flex; justify-content: space-between; font-size: 0.8em;">
                    <b id="status-registros">0 de ${totalRegistros}</b>
                    <b id="timer-status">0.00 segundos</b>
                </div>
                <style>
                    @keyframes deslizar {
                        0% { left: -100%; }
                        100% { left: 100%; }
                    }
                </style>`,
            icon: 'info',
            showConfirmButton: false,
            allowOutsideClick: false,
            didOpen: () => { Swal.showLoading(); }
        });

        const startTime = performance.now();
        let progresoSimulado = 0;

        const timerInterval = setInterval(() => {
            const elapsedMs = performance.now() - startTime;
            const textoTime = (elapsedMs / 1000 > 60) 
                ? `${Math.floor(elapsedMs / 60000)} min ${Math.floor((elapsedMs % 60000) / 1000)} seg` 
                : `${(elapsedMs / 1000).toFixed(2)} seg`;
            
            const elTime = document.getElementById('timer-status');
            if (elTime) elTime.innerText = textoTime;

            const elBarra = document.getElementById('barra-progreso');
            const elStatus = document.getElementById('status-registros');
            const elTexto = document.getElementById('texto-estado');
            const elBrillo = document.getElementById('brillo-barra');

            if (progresoSimulado < 95) {
                progresoSimulado += 0.4;
                if (elBarra) elBarra.style.width = `${progresoSimulado}%`;
                if (elStatus) elStatus.innerText = `${Math.floor((progresoSimulado / 100) * totalRegistros)} de ${totalRegistros}`;
            } else {
                // CUANDO LLEGA AL 95% - CAMBIAMOS EL LOOK
                if (elTexto) elTexto.innerHTML = `<span style="color: #3085d6;">✨ Finalizando carga y validando en base de datos...</span>`;
                if (elBrillo) elBrillo.style.display = 'block'; // Activamos el brillo que se mueve
                if (elBarra) elBarra.style.backgroundColor = '#28a745'; // Opcional: Cambiar a verde suave para dar sensación de casi listo
            }
        }, 150);

        const resultCloud = await llamarApi('cargaMasiva', { 
            fileName: uploadResult.ref.name, 
            bucketName: uploadResult.ref.bucket,
            adminUid: auth.currentUser.uid,
            zonaHabitacionalClave: zonaClaveAUsar 
        });

        clearInterval(timerInterval);
        
        // Reporte Final (Mismo código de tu reporte con scroll)
        if (resultCloud.success) {
            const finalSummary = resultCloud.summary || resultCloud;
            const totalMs = performance.now() - startTime;
            const durationText = (totalMs / 1000 > 60) 
                ? `${Math.floor(totalMs / 60000)} min ${Math.floor((totalMs % 60000) / 1000)} seg` 
                : `${(totalMs / 1000).toFixed(2)} seg`;

            let htmlMessage = `
                <div style="text-align: left; font-size: 0.95em;">
                    <p style="color: #2e7d32;"><b>⏱️ Tiempo total:</b> ${durationText}</p>
                    <p><b>📊 Registros procesados:</b> ${totalRegistros}</p>
                    <hr style="border: 0; border-top: 1px solid #eee;">
                    <ul style="list-style: none; padding: 0;">
                        <li>✅ Agregados: ${finalSummary.agregar || 0}</li>
                        <li>🔄 Actualizados: ${finalSummary.actualizar || 0}</li>
                        <li>🗑️ Eliminados: ${finalSummary.eliminar || 0}</li>
                        <li style="margin-top: 10px; color: ${finalSummary.errores > 0 ? '#d32f2f' : '#2e7d32'}; font-weight: bold;">
                            ${finalSummary.errores > 0 ? '🚨' : '✅'} Errores detectados: ${finalSummary.errores || 0}
                        </li>
                    </ul>
                </div>`;

            if (finalSummary.erroresDetalle && finalSummary.erroresDetalle.length > 0) {
                htmlMessage += `
                    <div style="margin-top: 15px; text-align: left;">
                        <label style="font-size: 0.8em; font-weight: bold; color: #d32f2f;">OBSERVACIONES:</label>
                        <div style="max-height: 160px; overflow-y: auto; background: #fff5f5; border: 1px solid #ffcccc; padding: 10px; font-family: monospace; font-size: 0.85em; margin-top: 5px; border-radius: 4px;">
                            ${finalSummary.erroresDetalle.map(e => `• ${e}`).join('<br>')}
                        </div>
                    </div>`;
            }

            await Swal.fire({ title: finalSummary.errores > 0 ? 'Carga Finalizada con Observaciones' : '¡Carga Exitosa!', html: htmlMessage, icon: finalSummary.errores > 0 ? 'warning' : 'success', confirmButtonText: 'Entendido', width: '550px' });
            fileInput.value = '';
            await cargarCatalogo(true); 
        }
    } catch (error) {
        console.error("Error:", error);
        await mostrarAlerta({ title: 'Error', html: `Error: ${error.message}`, icon: 'error' });
        fileInput.value = '';
    }
}

function validarEncabezados(encabezados) {
    const errores = [];
    ENCABEZADOS_REQUERIDOS_.forEach(encabezadoRequerido => {
        if (!encabezados.includes(encabezadoRequerido)) {
            errores.push(encabezadoRequerido);
        }
    });
    return errores;
}
function validarDatosResidentes(datos, encabezados) {
    const errores = [];
    const indexMap = {};

    // 1. Mapear índices de encabezados
    ENCABEZADOS_REQUERIDOS_.forEach(encabezado => {
        indexMap[encabezado] = encabezados.indexOf(encabezado);
    });
    const qrsIndex = encabezados.indexOf('qrs_permitidos');

    datos.forEach((fila, indice) => {
        const numeroLinea = indice + 2; // +1 por el índice base 0, +1 por la fila de encabezados
        let errorEnFila = false;

        // 2. Validar campos obligatorios
        ENCABEZADOS_REQUERIDOS_.forEach(campo => {
            const index = indexMap[campo];
            // Si el índice es -1 (no se encontró) ya fue capturado por validarEncabezados, pero se revisa por precaución.
            if (index !== -1) {
                const valor = fila[index] !== undefined && fila[index] !== null ? String(fila[index]).trim() : '';
                if (!valor) {
                    errores.push({
                        tipo: 'Campo Vacío',
                        linea: numeroLinea,
                        descripcion: `El campo obligatorio '${campo.toUpperCase()}' está vacío.`
                    });
                    errorEnFila = true;
                }
            }
        });

        // Si ya hay errores de campo vacío, no se procede a validaciones de formato en esta fila para evitar redundancia
        if (errorEnFila) return; 

        // 3. Validar Estatus
        const estatusIndex = indexMap['estatus'];
        if (estatusIndex !== -1) {
            const estatusDesc = String(fila[estatusIndex] || '').toLowerCase().trim();
            if (!ESTATUS_CATALOGO_MAP_DESC_TO_ID[estatusDesc]) {
                errores.push({
                    tipo: 'Estatus Inválido',
                    linea: numeroLinea,
                    descripcion: `El estatus '${fila[estatusIndex]}' no es un estatus válido o reconocido.`
                });
            }
        }
        
        // 4. Validar Formato del Correo (email)
        const emailIndex = indexMap['email'];
        if (emailIndex !== -1) {
            const emailValor = String(fila[emailIndex] || '').trim();
            if (emailValor && !EMAIL_REGEX.test(emailValor)) {
                errores.push({
                    tipo: 'Formato Inválido',
                    linea: numeroLinea,
                    descripcion: `El valor '${emailValor}' en el campo 'EMAIL' no es un formato de correo válido.`
                });
            }
        }
        
        // 5. Validar QRs Permitidos (si la columna existe)
        if (qrsIndex !== -1) {
            const qrsVal = parseInt(fila[qrsIndex], 10);
            if (isNaN(qrsVal) || qrsVal < 1 || qrsVal > 20) {
                errores.push({
                    tipo: 'Valor Inválido',
                    linea: numeroLinea,
                    descripcion: `El valor '${fila[qrsIndex]}' en 'qrs_permitidos' debe ser un número entre 1 y 20.`
                });
            }
        }
    });

    return errores;
}
function exportarErroresAExcel(errores) {
    // Definir los encabezados del archivo de errores
    const encabezados = ["Tipo de Error", "Línea", "Descripción"];
    // Mapear el array de objetos a un array de arrays para el formato de Excel
    const datosParaExportar = errores.map(error => [error.tipo, error.linea, error.descripcion]);
    
    // Crear una nueva hoja de trabajo y añadir los datos
    const ws = XLSX.utils.aoa_to_sheet([encabezados, ...datosParaExportar]);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Errores");

    // Descargar el archivo
    XLSX.writeFile(wb, "errores_carga_masiva.xlsx");
}
function exportarAExcel() {
    // 🚨 MODIFICADO: Agregado 'Email' a la exportación
    const datosParaExportar = _FiltradosParaExportar.map(item => ({
        Clave: item.clave,
        Nombre: item.nombre,
        Residencia: item.residencia,
        Email: item.email || 'N/A', 
        Estatus: ESTATUS_CATALOGO_MAP_ID_TO_DESC[item.id_estatus] || 'Desconocido'
    }));
    const worksheet = XLSX.utils.json_to_sheet(datosParaExportar);
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, "Residentes");
    XLSX.writeFile(workbook, "catalogo_residentes.xlsx");
}
// 9. Eventos

let eventosConfigurados = false; 

function inicializarApp() {
    // ⭐ 1. APLICAR TRUCO DE URL LIMPIO INMEDIATAMENTE ⭐
    limpiarUrlInicial(); 
    
    // 2. INICIAR LISTENER DE AUTENTICACIÓN
    onAuthStateChanged(auth, async (user) => {
        if (user) {
            // Usuario autenticado
            uidCreadorActual = user.uid;
            
            // 1. Carga de datos básicos y definiciones de roles
            _rolUsuarioActual = localStorage.getItem('usuarioRol');
            let zonaIdPersistida = localStorage.getItem('zonaAdminId');
            let zonaClavePersistida = localStorage.getItem('zonaAdminClave');
            let zonaNombrePersistida = localStorage.getItem('zonaAdminNombre'); // 🚨 NUEVO: Cargar el nombre persistido
            
            const rolesConZonaFija = ['administracion']; // Roles cuya zona se lee de la DB (Vía Cloud Function)
            const rolesQueDebenSeleccionarZona = ['admin', 'mantto']; // Roles que seleccionan su zona

            // 🛑 LÓGICA CLAVE DE LA ZONA (Diferenciando roles) 🛑
            
            // --- Caso 1: Cargar Zona Fija (ej: rol 'administracion') si no está en localStorage ---
            // Solo se ejecuta si falta el ID de zona Y el rol es de zona fija.
            if (!zonaIdPersistida && _rolUsuarioActual && rolesConZonaFija.includes(_rolUsuarioActual.toLowerCase())) {
                
                // 🟢 Implementación segura con Cloud Function
                try {
                    console.log("Llamando a la Cloud Function 'getAdminZone' para cargar zona fija...");
                    const result = await llamarApi('getAdminZone'); // Asumo que llamarApi ya usa firebase.functions().httpsCallable
                    
                    if (result && result.success && result.zona_habitacional_id) {
                        
                        // 1. Asignar y persistir el ID
                        zonaIdPersistida = result.zona_habitacional_id;
                        localStorage.setItem('zonaAdminId', zonaIdPersistida); 

                        // 2. Asignar y persistir la CLAVE
                        if (result.zona_habitacional_clave) {
                            zonaClavePersistida = result.zona_habitacional_clave;
                            localStorage.setItem('zonaAdminClave', zonaClavePersistida);
                        } 
                        
                        // 3. 🚨 ¡ADECUACIÓN CLAVE! Asignar y persistir el NOMBRE
                        if (result.zona_habitacional_nombre) {
                            zonaNombrePersistida = result.zona_habitacional_nombre;
                            localStorage.setItem('zonaAdminNombre', zonaNombrePersistida);
                        }

                        console.log(`Zona fija para rol ${_rolUsuarioActual} cargada de Cloud Function: ID=${zonaIdPersistida}, CLAVE=${zonaClavePersistida || 'N/A'}, NOMBRE=${zonaNombrePersistida || 'N/A'}`);
                        
                        if (!result.zona_habitacional_clave || !result.zona_habitacional_nombre) {
                             console.warn("CF 'getAdminZone' devolvió ID pero faltan CLAVE o NOMBRE de zona.");
                        }

                    } else {
                        console.log("Cloud Function no devolvió ID de zona fija o hubo un error en la CF.");
                    }
                } catch (apiError) {
                    console.error("❌ Error al invocar getAdminZone (CF):", apiError);
                    // Si falla la CF, las zonas persisten como null.
                }
            }
            // 🛑 FIN DE LÓGICA DE CARGA SEGURA 🛑

            // --- Asignación final de las variables globales ---
            if (zonaIdPersistida) {
                // 🟢 La variable global CRÍTICA _zonaHabitacionalSeleccionadaId se establece aquí
                _zonaHabitacionalSeleccionadaId = zonaIdPersistida; 
                console.log("Zona de trabajo configurada:", _zonaHabitacionalSeleccionadaId);
            } else {
                _zonaHabitacionalSeleccionadaId = null;
            }
            
            // 🟢 La variable global CRÍTICA _zonaHabitacionalSeleccionadaClave se establece aquí
            _zonaHabitacionalSeleccionadaClave = zonaClavePersistida || null;

            // 🟢 🚨 NUEVO: La variable global para el nombre
            _zonaHabitacionalSeleccionadaNombre = zonaNombrePersistida || null;
            
            // 💡 Puedes añadir aquí la lógica para actualizar un elemento de la interfaz (ej: un saludo o encabezado) 
            // usando _zonaHabitacionalSeleccionadaNombre.
            actualizarEncabezadoZona(_zonaHabitacionalSeleccionadaNombre, _zonaHabitacionalSeleccionadaClave);


            // =========================================================================
            // === LÓGICA DE SESIÓN Y SEGURIDAD (Sin cambios aquí) ===
            // =========================================================================
            // La obtención del ID de sesión ahora es manejada internamente por sessionManager
            
            // ✅ CORRECCIÓN: Se llama a registrarSesionActiva para iniciar el monitoreo.
            sessionManager.registrarSesionActiva(user.uid);
            
            try {
                // ✅ CORRECCIÓN: Se elimina toda la lógica duplicada de manejo de sesión.
                // sessionManager.registrarSesionActiva ahora se encarga de:
                // 1. Registrar la sesión con el objeto { sessionId, browserId }.
                // 2. Configurar onDisconnect.
                // 3. Iniciar el monitoreo con onValue.
                // 4. Configurar el listener beforeunload para una navegación limpia.
                // Por lo tanto, no se necesita más código de sesión aquí.
                console.log("Invocando a sessionManager para registrar y monitorear la sesión.");

                // Iniciar o reiniciar el temporizador de inactividad
                sessionManager.iniciarTemporizador(timerDisplay.id, () => sessionManager.desloguearUsuario('cierre_por_inactividad'));
                
                // Agrega los listeners de actividad (esto es correcto, ya que es específico de la UI de esta página)
                document.addEventListener('mousemove', () => sessionManager.actualizarActividadUsuario(timerDisplay.id, () => sessionManager.desloguearUsuario('cierre_por_inactividad')));
                document.addEventListener('keydown', () => sessionManager.actualizarActividadUsuario(timerDisplay.id, () => sessionManager.desloguearUsuario('cierre_por_inactividad')));
                
                // Carga de catálogos fijos (Estatus)
                await cargarEstatusCatalogo();
                llenarFiltrosEstatus();
                
                // ⭐ 3. CONFIGURAR EVENTOS UNA SOLA VEZ ⭐
                if (!eventosConfigurados) {
                    configurarEventos(); 
                    eventosConfigurados = true; 
                }

                // Lógica de visibilidad del botón de "Cambiar Zona" para roles seleccionables
                const btnCambiarZona = document.getElementById('btnCambiarZona');
                if (btnCambiarZona) {
                    if (_rolUsuarioActual && rolesQueDebenSeleccionarZona.includes(_rolUsuarioActual.toLowerCase())) {
                        btnCambiarZona.style.display = 'flex';
                        btnCambiarZona.addEventListener('click', manejarCambioDeZona);
                        console.log(`Botón 'Cambiar Zona' habilitado para el rol: ${_rolUsuarioActual}`);
                    } else {
                        btnCambiarZona.style.display = 'none';
                        console.log(`Botón 'Cambiar Zona' oculto para el rol: ${_rolUsuarioActual}`);
                    }
                }                

            // ⭐️ LÓGICA DE BOTONES "VOLVER" Y "CERRAR SESIÓN" ⭐️
            if (btnVolver && btnCerrarSesion && btnVolverTexto) {
                const rolesConDosBotones = ['admin', 'mantto'];

                if (rolesConDosBotones.includes(_rolUsuarioActual.toLowerCase())) {
                    // Roles admin/mantto: Muestran "Volver" (al menú) y "Cerrar Sesión"
                    btnVolverTexto.textContent = 'Volver';
                    btnVolver.title = 'Volver al Menú';
                    btnVolver.style.display = 'flex';
                    btnCerrarSesion.style.display = 'flex';

                    btnVolver.removeEventListener('click', manejarCierreDeSesion); // Asegurar que no tenga el listener de cierre
                    btnVolver.addEventListener('click', manejarVolverAMenu);
                    btnCerrarSesion.addEventListener('click', manejarCierreDeSesion);
                } else {
                    // Otros roles (administracion, residente, etc.): Muestran solo "Cerrar Sesión"
                    btnVolverTexto.textContent = 'Cerrar Sesión';
                    btnVolver.title = 'Cerrar Sesión';
                    btnVolver.addEventListener('click', manejarCierreDeSesion);
                    btnCerrarSesion.style.display = 'none';
                }
            }
                
                // =========================================================================
                // 🛑 LÓGICA DE CARGA DE CATÁLOGO Y SELECCIÓN CONDICIONAL FINAL 🛑
                // =========================================================================
                
                // Condición: Si el rol es seleccionable ('admin'/'mantto') Y la zona NO se pudo cargar
                if (_rolUsuarioActual && 
                    rolesQueDebenSeleccionarZona.includes(_rolUsuarioActual.toLowerCase()) && 
                    !_zonaHabitacionalSeleccionadaId 
                ) {
                    console.log(`Usuario ${_rolUsuarioActual} detectado. La zona no está definida. Forzando selección...`);
                    // Esto forzará el SweetAlert y, una vez completado, llamará a cargarCatalogo().
                    await cargarYSeleccionarZonaParaAdmin();
                    
                } else {
                    // Se ejecuta para: 1) rol 'administracion' (zona ya cargada), 
                    // 2) rol 'admin/mantto' (zona ya cargada de localStorage), 
                    // 3) otros roles.
                    const zonaInfo = _zonaHabitacionalSeleccionadaId ? `con zona ${_zonaHabitacionalSeleccionadaId}` : 'sin zona (ej: residente)';
                    console.log(`Usuario ${_rolUsuarioActual} detectado. Cargando catálogo directamente ${zonaInfo}.`);
                    await cargarCatalogo(true);
                }

            } catch (error) {
                console.error('Error durante la inicialización o la carga de datos:', error);
                await sessionManager.desloguearUsuario(); // Desloguear si hay un problema crítico
                return;
            }
        } else {
            // Usuario no autenticado: redirigir
            sessionManager.manejarSesionCerrada();
        }
    });
}

/**
 * Actualiza el título de la página para mostrar la zona de trabajo actual.
 * @param {string | null} nombreZona - El nombre de la zona a mostrar.
 * @param {string | null} claveZona - La clave de la zona.
 */
function actualizarEncabezadoZona(nombreZona, claveZona) {
    if (nombreZonaTitulo) {
        if (nombreZona) {
            nombreZonaTitulo.textContent = `(${nombreZona})`;
            nombreZonaTitulo.style.display = 'inline'; // O 'block' según tu layout
        } else {
            // Si no hay zona, se oculta el span
            nombreZonaTitulo.textContent = '';
            nombreZonaTitulo.style.display = 'none';
        }
    }
}

async function cargarYSeleccionarZonaParaAdmin() {
    console.log("➡️ Iniciando flujo de selección de zona para Admin.");
    
    // Deshabilitar botones mientras se espera la selección.
    btnAgregar.disabled = true;
    btnCargaMasiva.disabled = true;

    try {
        // 1. Cargar las zonas disponibles usando la API
        console.log("   - 1. Llamando a cargarZonasHabitacionales...");
        _zonasHabitacionalesDisponibles = await cargarZonasHabitacionales(); 
        console.log(`   - 1. OK. Zonas cargadas: ${_zonasHabitacionalesDisponibles.length}`);
        
        // 2. Verificar si hay zonas para seleccionar
        if (!Array.isArray(_zonasHabitacionalesDisponibles) || _zonasHabitacionalesDisponibles.length === 0) {
            console.warn("   - 2. No se encontraron zonas habitacionales disponibles.");
            await mostrarAlerta({ 
                title: 'Sin Zonas', 
                html: 'No hay zonas habitacionales configuradas o no se pudieron cargar.', 
                icon: 'error' 
            });
            return;
        }

        // 3. Formatear las zonas para el selector de SweetAlert2
        const inputOptions = new Map(_zonasHabitacionalesDisponibles.map(zona => [zona.id, zona.nombre]));

        // 4. Mostrar el selector al administrador
        const { value: zonaIdSeleccionada } = await Swal.fire({
            // ... (SweetAlert2 code) ...
            title: 'Selecciona tu Zona de Trabajo',
            text: 'Como administrador, debes seleccionar la zona que gestionarás en esta sesión. Esta zona será guardada en tu perfil.',
            icon: 'question',
            input: 'select',
            inputOptions: inputOptions,
            inputPlaceholder: 'Selecciona una zona',
            showCancelButton: false,
            allowOutsideClick: false,
            allowEscapeKey: false,
            confirmButtonText: 'Confirmar Zona'
        });

        // 5. Procesar la selección
        if (zonaIdSeleccionada) {
            console.log(`   - 5. Zona seleccionada: ${zonaIdSeleccionada}. Procediendo a guardar en BD.`);
            
            // 🛑 LÓGICA CRÍTICA DE BÚSQUEDA DE CLAVE Y NOMBRE 🛑
            const zonaSeleccionada = _zonasHabitacionalesDisponibles.find(z => z.id === zonaIdSeleccionada);
            
            if (!zonaSeleccionada || !zonaSeleccionada.clave) {
                // Esto es un error de datos: La zona seleccionada no tiene clave o no se encontró.
                throw new Error("No se pudo encontrar la clave de la zona seleccionada en el catálogo.");
            }

            const zonaClaveSeleccionada = zonaSeleccionada.clave;
            const zonaNombreSeleccionado = zonaSeleccionada.nombre;
            // ----------------------------------------------------------------------
            
            // 5.1. Asignar variables globales (ID, CLAVE y NOMBRE)
            _zonaHabitacionalSeleccionadaId = zonaIdSeleccionada;
            _zonaHabitacionalSeleccionadaClave = zonaClaveSeleccionada; // 🚨 CAMBIO AÑADIDO
            _zonaHabitacionalSeleccionadaNombre = zonaNombreSeleccionado; // 🚨 CAMBIO AÑADIDO

            // 5.2. Persistir en localStorage
            localStorage.setItem('zonaAdminId', zonaIdSeleccionada);
            localStorage.setItem('zonaAdminClave', zonaClaveSeleccionada); // 🚨 CAMBIO AÑADIDO
            localStorage.setItem('zonaAdminNombre', zonaNombreSeleccionado); // 🚨 CAMBIO AÑADIDO
            
            // 5.3. Llamar a la API para GUARDAR la zona en el perfil del Admin (BD)
            // Ya tienes la clave, puedes enviarla también al backend para que la guarde junto al ID si lo deseas, 
            // aunque el backend puede inferirla desde el ID.
            await llamarApi('asignarZonaAdmin', { 
                zona_habitacional_id: zonaIdSeleccionada,
                zona_habitacional_clave: zonaClaveSeleccionada // Opcional, pero recomendado
            });
            
            console.log(`   - 5. OK. Zona ${zonaNombreSeleccionado} (${zonaClaveSeleccionada}) guardada en BD. Iniciando carga de catálogo.`);

            // 5.4. Actualizar el encabezado (si existe la función)
            actualizarEncabezadoZona(_zonaHabitacionalSeleccionadaNombre, _zonaHabitacionalSeleccionadaClave); // 🚨 CAMBIO AÑADIDO

            // 5.5. Si el guardado en BD es exitoso, procedemos a cargar los residentes.
            await cargarCatalogo(true); 
            
            // Habilitar los botones después de la selección exitosa
            btnAgregar.disabled = false;
            btnCargaMasiva.disabled = false;

        } else {
            console.log("   - 5. Selección cancelada o vacía.");
            await mostrarAlerta({ title: 'Atención', text: 'Debes seleccionar una zona para continuar.', icon: 'info' });
        }
        
        console.log("✅ Flujo de selección finalizado con éxito.");

    } catch (error) {
        // ... (Manejo de errores) ...
        console.error("❌ Error al seleccionar zona:", error);
        await mostrarAlerta({ 
            title: 'Error de Inicialización', 
            html: `No se pudieron cargar o asignar las zonas habitacionales.<br>Detalle: <b>${error.message}</b>`, 
            icon: 'error' 
        });
        // Aseguramos que los botones sigan deshabilitados
        btnAgregar.disabled = true;
        btnCargaMasiva.disabled = true;
    }
}

async function cargarZonasHabitacionales() {
    try {
        // 🛑 llama a llamarApi, que devuelve el objeto completo { success: true, data: [...] }
        const result = await llamarApi('zonas'); 
        
        // 🛑 CLAVE: Extraer el array del campo 'data' 🛑
        // Si result.data existe y es un array, lo devolvemos. Si es null o undefined, devolvemos [].
        // Usamos Array.isArray para asegurar que es el formato correcto, aunque no es estrictamente necesario 
        // si el backend siempre devuelve un array o null/undefined en 'data'.
        
        if (result && Array.isArray(result.data)) {
            return result.data;
        } else if (result && result.success === false) {
            // Si la llamada HTTP fue 200, pero la lógica del backend puso success: false
            throw new Error(result.message || 'La operación de obtener zonas falló en el servidor.');
        } else {
            // Caso donde 'data' no está en el formato esperado (no es array)
            console.error("Respuesta de API de zonas con formato inesperado:", result);
            return []; // Devolver un array vacío para evitar el error .map()
        }

    } catch (error) {
        console.error("Fallo durante la carga de zonas desde la API:", error);
        // Propagamos el error para que sea capturado por el catch de cargarYSeleccionarZonaParaAdmin
        throw error; 
    }
}

async function manejarCambioDeZona() {
    // 1. Mostrar confirmación
    const result = await Swal.fire({
        title: "¿Estás seguro?",
        text: "Esto cambiará tu zona de trabajo actual en el sistema (se guardará en tu perfil).",
        icon: "warning",
        showCancelButton: true,
        confirmButtonText: "Sí, cambiar zona",
        cancelButtonText: "Cancelar"
    });

    if (result.isConfirmed) {
        try {
            // 2. Llama al flujo existente:
            // Esto forzará la selección, guardará en BD y recargará el catálogo.
            await cargarYSeleccionarZonaParaAdmin();
            
            // 3. Notificación de éxito
            await mostrarAlerta({
                title: 'Zona Actualizada',
                text: `Tu nueva zona de trabajo ha sido guardada y la lista de residentes se ha actualizado.`,
                icon: 'success'
            });

        } catch (error) {
            console.error("Fallo al ejecutar el cambio de zona:", error);
            // El manejo de errores de la API ya está dentro de cargarYSeleccionarZonaParaAdmin
        }
    }
}

document.addEventListener('DOMContentLoaded', inicializarApp);

// 9. Funciones de Navegación
function limpiarUrlInicial() {
    // URL limpia que quieres mostrar en el navegador
    const rutaLimpia = '/gestion-residentes'; 
    
    // Solo reemplazamos si el URL actual no es ya el limpio para evitar duplicados en el historial
    if (!window.location.pathname.endsWith(rutaLimpia) && window.location.pathname.includes('cResidentes.html')) {
        console.log(`URL actual: ${window.location.pathname}. Reemplazando con navegación suave: ${rutaLimpia}`);
        
        // history.replaceState(): Reemplaza la entrada actual, borrando el 'cResidentes.html' del historial
        // para que la tecla "Atrás" vaya directamente al login.
        window.history.replaceState(null, '', rutaLimpia);
        
        console.log(`URL en la barra de direcciones cambiado a: ${rutaLimpia}`);
    }
}

/**
 * Navega de vuelta a la página del menú principal sin cerrar sesión.
 * Aplica solo para roles como 'admin' o 'mantto'.
 */
function manejarVolverAMenu() {
    // 🚨 SOLUCIÓN: Usar history.back() para replicar el comportamiento del botón "Atrás" del navegador.
    // Esto evita la condición de carrera que causaba el cierre de sesión al navegar al menú.
    console.log("Navegando hacia atrás en el historial (al menú).");
    window.history.back();
}

async function manejarCierreDeSesion() {
    const result = await Swal.fire({
        title: '¿Cerrar Sesión?',
        text: "Serás redirigido a la página de acceso.",
        icon: 'warning',
        showCancelButton: true,
        confirmButtonColor: '#3085d6',
        cancelButtonColor: '#d33',
        confirmButtonText: 'Sí, cerrar sesión',
        cancelButtonText: 'Cancelar'
    });

    if (result.isConfirmed) {
        // Llama a la función importada de sesionManager.js que maneja el deslogueo.
        if (sessionManager && typeof sessionManager.desloguearUsuario === 'function') {
            await sessionManager.desloguearUsuario();
        } else {
            console.error("Función desloguearUsuario no definida. Redirigiendo a mano.");
            window.location.href = '../index.html'; // Redirección de emergencia
        }
    }
}

function configurarEventos() {
    // Escuchador de Volver/Cerrar Sesión
    // 🚨 La lógica de los botones 'Volver' y 'Cerrar Sesión' se asigna dinámicamente en inicializarApp()
    
    // Escuchadores de eventos CRUD
    if (btnAgregar) btnAgregar.addEventListener('click', () => mostrarFormulario(null));
    if (btnCancelarFormulario) btnCancelarFormulario.addEventListener('click', ocultarFormulario);
    if (formulario) formulario.addEventListener('submit', guardar);
    
    // Escuchadores de Busqueda y Filtro
    // Nota: Llama a cargarCatalogo(true) para reiniciar la paginación después del filtro.
    if (inputBusqueda) inputBusqueda.addEventListener('input', () => cargarCatalogo(true));
    if (filtroEstatusBusqueda) filtroEstatusBusqueda.addEventListener('change', () => cargarCatalogo(true));
    
    // Listeners de Paginación
    if (botonPaginaAnterior) {
        botonPaginaAnterior.addEventListener('click', () => {
            const { items, hayPaginaAnterior, hayPaginaSiguiente, paginaActual, totalPaginas } = retrocederPagina(TIPO_PAGINACION, _FiltradosActuales);
            renderizarTarjetas(items);
            renderPagination(totalPaginas, paginaActual, hayPaginaAnterior, hayPaginaSiguiente);
        });
    }
    if (botonPaginaSiguiente) {
        botonPaginaSiguiente.addEventListener('click', () => {
            const { items, hayPaginaAnterior, hayPaginaSiguiente, paginaActual, totalPaginas } = avanzarPagina(TIPO_PAGINACION, _FiltradosActuales);
            renderizarTarjetas(items);
            renderPagination(totalPaginas, paginaActual, hayPaginaAnterior, hayPaginaSiguiente);
        });
    }

    // Listeners de Carga Masiva y Exportación
    const archivoCargaMasiva = document.getElementById('archivoCargaMasiva');
    if (btnCargaMasiva) btnCargaMasiva.addEventListener('click', () => {
        if (archivoCargaMasiva) archivoCargaMasiva.click();
    });
    if (archivoCargaMasiva) archivoCargaMasiva.addEventListener('change', procesarCargaMasiva);
    
    if (btnExportarExcel) btnExportarExcel.addEventListener('click', () => {
        // Asegúrate de que 'exportarAExcel' esté definido o se importe.
        if (typeof exportarAExcel !== 'undefined') {
            exportarAExcel(_FiltradosParaExportar, 'Residentes');
        } else {
            console.error("La función exportarAExcel no está definida.");
        }
    });
    
    // Marcar que los eventos ya fueron configurados para evitar duplicados
    console.log("Todos los Eventos de la Interfaz Configurados.");
}
