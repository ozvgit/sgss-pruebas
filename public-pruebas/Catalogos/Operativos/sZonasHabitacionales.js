// 1. Importaciones de Firebase y configuración
import { initializeApp } from 'https://www.gstatic.com/firebasejs/9.23.0/firebase-app.js';
import { getAuth, onAuthStateChanged } from 'https://www.gstatic.com/firebasejs/9.23.0/firebase-auth.js';
import { getDatabase, ref, push, set, onValue, update, remove, query, orderByChild, equalTo, get, child } from 'https://www.gstatic.com/firebasejs/9.23.0/firebase-database.js';
import { firebaseConfig } from '../../scripts/sConfig.js'; // Importa la configuración de Firebase
const app = initializeApp(firebaseConfig); // Inicializa la app de Firebase
const auth = getAuth(app); // Obtiene la instancia de autenticación
const database = getDatabase(app); // Obtiene la instancia de Realtime Database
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
} from '../../scripts/Paginacion.js'; // Asegúrate de que la ruta sea correcta si es '../Ventas/Paginacion.js'
import { mostrarAlerta, cerrarAlerta } from '../../scripts/sUtils.js';
import { registrarLog } from '../../scripts/slogManager.js';
import { interfaceImages } from '../../scripts/mainUI.js'; 

// 2. Referencias al DOM
//Titulo
const tituloPrincipalElement = document.getElementById('tituloPrincipal'); 
const timerDisplay = document.getElementById('timer-value'); // Para el display del temporizador
//Formulario
const seccionCrud = document.getElementById('seccion-crud');
const contenedorFormulario = document.getElementById('contenedorFormulario');
const tituloFormulario = document.getElementById('tituloFormulario'); 
const formulario = document.getElementById('formulario');
const idInput = document.getElementById('id');
const claveInput = document.getElementById('clave');
const nombreInput = document.getElementById('nombre');
const estatuselect = document.getElementById('estatus');
const btnGuardar = document.getElementById('btnGuardar');
const btnCancelarFormulario = document.getElementById('btnCancelarFormulario');
//Busqueda
const contenedorResultadosBusqueda = document.querySelector('.contenedor-resultados-busqueda');
const inputBusqueda = document.getElementById('inputBusqueda');
const filtroEstatusBusqueda = document.getElementById('filtroEstatusBusqueda');
//Tarjetas
const contenedorTarjetas = document.getElementById('contenedorTarjetas');
const mensajeCargando = document.getElementById('mensajeCargando');
const mensajeSin = document.getElementById('mensajeSin');
//Paginación
const botonPaginaAnterior = document.getElementById('botonPaginaAnterior');
const infoPagina = document.getElementById('infoPagina');
const botonPaginaSiguiente = document.getElementById('botonPaginaSiguiente');
//Botones Flotantes
let floatingButtonsContainer = document.querySelector('.floating-buttons-container'); // Contenedor de los botones flotantes
let btnVolver = document.getElementById('btnVolver');
const btnAgregar = document.getElementById('btnAgregar');
const btnExportarExcel = document.getElementById('btnExportarExcel');

// 3. Variables Globales 
let uidCreadorActual = null;
let idEditando = null; // Renombrado de EditandoId a idEditando

let _todosLosOriginales = []; // Cache de todos los  sin filtrar
let _FiltradosActuales = []; //  después de aplicar filtros
let _FiltradosParaExportar = []; //  para exportar (igual que _FiltradosActuales después del filtro)

// Mapeo de estatus y lista de estatus disponibles
export let ESTATUS_CATALOGO_MAP_ID_TO_DESC = {};
export let ESTATUS_CATALOGO_MAP_DESC_TO_ID = {};
export let estatusDisponiblesCatalogo = []; // Array de { id, descripcion }
const ENCABEZADOS_REQUERIDOS_ = ['clave', 'nombre', 'estatus'];
// Promesa para asegurar que los estatus se carguen una sola vez
let estatusLoadingPromise = null;
const defaultBackgroundUrl = interfaceImages[0].url;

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
    console.log('Preferencias de interfaz aplicadas desde s.js:', preferencias);
}

async function cargarEstatusCatalogo() {
    if (estatusLoadingPromise) {
        return estatusLoadingPromise; // Devuelve la promesa existente si ya está en curso
    }

    estatusLoadingPromise = new Promise(async (resolve, reject) => {
        try {
            const estatusRef = ref(database, 'sgss/catalogos/estatus');
            const snapshot = await get(estatusRef); // Usamos get() para una sola lectura

            ESTATUS_CATALOGO_MAP_ID_TO_DESC = {};
            ESTATUS_CATALOGO_MAP_DESC_TO_ID = {};
            estatusDisponiblesCatalogo = [];

            if (snapshot.exists()) {
                snapshot.forEach(childSnapshot => {
                    const estatus = childSnapshot.val();
                    const estatusId = childSnapshot.key;
                    if (estatus.tipo === 'catalogo') { // Filtrar por tipo 'catalogo'
                        estatusDisponiblesCatalogo.push({ id: estatusId, descripcion: estatus.descripcion });
                        ESTATUS_CATALOGO_MAP_ID_TO_DESC[estatusId] = estatus.descripcion;
                        ESTATUS_CATALOGO_MAP_DESC_TO_ID[estatus.descripcion] = estatusId;
                    }
                });
                // Ordenar estatus por descripción alfabéticamente
                estatusDisponiblesCatalogo.sort((a, b) => a.descripcion.localeCompare(b.descripcion));
                console.log("Estatus de catálogo cargados:", estatusDisponiblesCatalogo);
            } else {
                console.log("No hay estatus disponibles en el catálogo.");
            }
            resolve();
        } catch (error) {
            console.error("Error al cargar estatus de catálogo:", error);
            Swal.fire('Error', 'No se pudieron cargar los estatus de catálogo.', 'error');
            reject(error);
        } finally {
            estatusLoadingPromise = null; // Reinicia la promesa para futuras cargas si es necesario
        }
    });
    return estatusLoadingPromise;
}

function llenarFiltrosEstatus() {
    filtroEstatusBusqueda.innerHTML = '<option value="todos">Todos los Estatus</option>';
    // El select de formulario (estatuselect) se llena en mostrarFormulario

    estatusDisponiblesCatalogo.forEach(estatus => {
        const optionFiltro = document.createElement('option');
        optionFiltro.value = estatus.id;
        optionFiltro.textContent = estatus.descripcion;
        filtroEstatusBusqueda.appendChild(optionFiltro);
    });
}

async function cargarCatalogo(reiniciarPaginacionYFiltros = false) {
    // 1. Mostrar mensaje de carga y ocultar mensaje de "sin datos"
    mostrarMensajeCarga(true);
    mostrarMensajeSin(false);

    // 2. Asegurarse de que los estatus estén cargados antes de proceder
    try {
        await cargarEstatusCatalogo();
        console.log("DEPURACIÓN: Los estatus están listos antes de cargar .");
    } catch (error) {
        console.error("ERROR: No se pudieron cargar los estatus necesarios para cargar :", error);
        Swal.fire('Error', 'No se pudieron cargar los catálogos de estatus necesarios para mostrar los .', 'error');
        mostrarMensajeCarga(false); // Ocultar mensaje de carga en caso de error
        return; // Detener la ejecución si los estatus no se cargaron
    }

    // 3. Cargar los  originales solo si es necesario (reiniciar o si no están cargados)
    if (reiniciarPaginacionYFiltros || !_todosLosOriginales || _todosLosOriginales.length === 0) {
        try {
            const Ref = ref(database, 'sgss/catalogos/zonas_habitacionales');
            const snapshot = await get(Ref); // Lee los datos una sola vez

            _todosLosOriginales = [];
            if (snapshot.exists()) {
                snapshot.forEach(childSnapshot => {
                    _todosLosOriginales.push({
                        id: childSnapshot.key,
                        ...childSnapshot.val()
                    });
                });
            } else {
                _todosLosOriginales = []; // Asegurarse de que esté vacío si no hay datos
                console.log("DEPURACIÓN: No se encontraron  en la DB.");
            }
            console.log("DEPURACIÓN:  originales cargados desde DB:", _todosLosOriginales.length);
        } catch (error) {
            console.error("Error al cargar  originales desde Firebase:", error);
            // Usar Swal.fire directamente como ya lo haces en s.js
            Swal.fire('Error', 'No se pudieron cargar los  originales.', 'error');
            _todosLosOriginales = []; // Asegurarse de que esté vacío en caso de error
        }
    }

    // 4. Ordenar, filtrar y copiar para exportación
    _todosLosOriginales.sort((a, b) => a.clave.localeCompare(b.clave));
    _FiltradosActuales = aplicarFiltros(_todosLosOriginales);
    _FiltradosParaExportar = [..._FiltradosActuales]; // Copia para la exportación

    // 5. Reiniciar paginación si se solicita
    if (reiniciarPaginacionYFiltros) {
        reiniciarPaginacionPorTipo('zonas_habitacionales', _FiltradosActuales.length);
    }

    // 6. Obtener y renderizar la página actual de  filtrados
    const { items, hayPaginaAnterior, hayPaginaSiguiente, paginaActual: currentP, totalPaginas: totalP } =
        obtenerPaginaDeDatos('zonas_habitacionales', _FiltradosActuales);

    // 7. Manejar caso sin  filtrados (después de la paginación)
    if (items.length === 0) {
        renderizarTarjetas(items); // Renderiza un contenedor vacío
        // Se pasan los parámetros de paginación directamente
        actualizarBotonesPaginacion(hayPaginaAnterior, hayPaginaSiguiente, currentP, totalP);
        mostrarMensajeSin(true); // Mostrar el mensaje de "sin "
        mostrarMensajeCarga(false); // Ocultar el mensaje de carga
        return; // Salir de la función
    }

    // 8. Renderizar los ítems de la página actual y actualizar botones de paginación
    renderizarTarjetas(items);
    // Se pasan los parámetros de paginación directamente
    actualizarBotonesPaginacion(hayPaginaAnterior, hayPaginaSiguiente, currentP, totalP);
    mostrarMensajeCarga(false); // Ocultar el mensaje de carga
}

function aplicarFiltros(zonas_habitacionales) {
    let Filtrados = [...zonas_habitacionales];
    const textoBusqueda = inputBusqueda.value.toLowerCase();
    const idFiltroEstatus = filtroEstatusBusqueda.value;

    if (textoBusqueda) {
        Filtrados = Filtrados.filter(zona_habitacional =>
            zona_habitacional.clave.toLowerCase().includes(textoBusqueda) ||
            zona_habitacional.nombre.toLowerCase().includes(textoBusqueda)
        );
    }

    if (idFiltroEstatus && idFiltroEstatus !== 'todos') {
        Filtrados = Filtrados.filter( zona_habitacional => zona_habitacional.id_estatus === idFiltroEstatus);
    }
    return Filtrados;
}

//Funciones Tarjetas
function renderizarTarjetas(zonas_habitacionales) {
    contenedorTarjetas.innerHTML = '';
    if (zonas_habitacionales.length === 0) {
        return;
    }

    zonas_habitacionales.forEach( zona_habitacional => {
        const card = document.createElement('div');
        card.classList.add('card'); // Asume que tienes estilos para .card-
        // Estilos para apilar verticalmente y con bordes
        card.style.marginBottom = '15px'; // Espacio entre tarjetas
        card.style.border = '1px solid #ddd'; // Borde suave
        card.style.borderRadius = '8px'; // Bordes redondeados
        card.style.padding = '15px'; // Relleno interno
        card.style.boxShadow = '0 2px 5px rgba(0,0,0,0.1)'; // Sombra suave
        card.style.minHeight = '120px'; // Altura mínima para uniformidad
        card.style.display = 'flex';
        card.style.flexDirection = 'column';
        card.style.justifyContent = 'space-between'; // Distribuye el espacio verticalmente

        const descripcionEstatus = ESTATUS_CATALOGO_MAP_ID_TO_DESC[zona_habitacional.id_estatus] || 'Desconocido';
        const claseEstatus = descripcionEstatus.toLowerCase() === 'activo' ? 'estatus-activa' : 'estatus-inactiva';

        card.innerHTML = `
            <div class="card-header" style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 10px;">
                <h3 style="margin: 0;"><span class="card-clave">${zona_habitacional.clave}</span> ${zona_habitacional.nombre}</h3>
                <div class="card-actions-start" style="display: flex; gap: 8px;">
                    <button class="btn-editar" data-id="${zona_habitacional.id}" title="Editar">
                        <i class="fas fa-pencil-alt"></i>
                    </button>
                    <button class="btn-eliminar" data-id="${zona_habitacional.id}" title="Eliminar">
                        <i class="fas fa-trash-alt"></i>
                    </button>
                </div>
            </div>
            <div class="card-body">
                <p style="margin: 0;"><strong>Estatus:</strong> <span class="card-estatus ${claseEstatus}">${descripcionEstatus}</span></p>
            </div>
        `;

        contenedorTarjetas.appendChild(card);

        // Aplicar estilos a los botones de editar y eliminar para que se parezcan a los de productos
        const btnEditar = card.querySelector('.btn-editar');
        const btnEliminar = card.querySelector('.btn-eliminar');

        // Estilos comunes para ambos botones: circular, pequeño, con sombra
        const commonButtonStyle = `
            width: 36px; /* Tamaño del botón */
            height: 36px; /* Tamaño del botón */
            border-radius: 50%; /* Hacerlo circular */
            display: flex;
            align-items: center;
            justify-content: center;
            border: none;
            cursor: pointer;
            box-shadow: 0 2px 5px rgba(0,0,0,0.2); /* Sombra sutil */
            transition: background-color 0.3s ease, transform 0.2s ease;
            font-size: 16px; /* Tamaño del icono */
            color: white; /* Color del icono */
        `;

        btnEditar.style.cssText = `
            ${commonButtonStyle}
            background-color: #ff9800; /* Naranja/Amarillo para editar */
        `;
        btnEliminar.style.cssText = `
            ${commonButtonStyle}
            background-color: #f44336; /* Rojo para eliminar */
        `;

        // Hover effects
        btnEditar.addEventListener('mouseover', () => {
            btnEditar.style.backgroundColor = '#e68900'; // Naranja más oscuro al pasar el ratón
            btnEditar.style.transform = 'scale(1.05)';
        });
        btnEditar.addEventListener('mouseout', () => {
            btnEditar.style.backgroundColor = '#ff9800';
            btnEditar.style.transform = 'scale(1)';
        });

        btnEliminar.addEventListener('mouseover', () => {
            btnEliminar.style.backgroundColor = '#d32f2f'; // Rojo más oscuro al pasar el ratón
            btnEliminar.style.transform = 'scale(1.05)';
        });
        btnEliminar.addEventListener('mouseout', () => {
            btnEliminar.style.backgroundColor = '#f44336';
            btnEliminar.style.transform = 'scale(1)';
        });


        card.querySelector('.btn-editar').addEventListener('click', () => editar(zona_habitacional.id));
        card.querySelector('.btn-eliminar').addEventListener('click', () => eliminar(zona_habitacional.id));
    });
}

function mostrarMensajeCarga(mostrar) {
    mensajeCargando.style.display = mostrar ? 'block' : 'none';
    if (mostrar) {
        mensajeSin.style.display = 'none'; // Ocultar "sin datos" mientras carga
    }
}

function mostrarMensajeSin(mostrar) {
    mensajeSin.style.display = mostrar ? 'block' : 'none';
}

//Funciones Paginación
function actualizarBotonesPaginacion(hayPaginaAnterior, hayPaginaSiguiente, paginaActual, totalPaginas) {
    botonPaginaAnterior.disabled = !hayPaginaAnterior;
    botonPaginaSiguiente.disabled = !hayPaginaSiguiente;
    infoPagina.textContent = `Página ${paginaActual} de ${totalPaginas}`;
}

//Funciones Formulario
function mostrarFormulario( zona_habitacional = null) {
    contenedorFormulario.style.display = 'block';
    seccionCrud.scrollIntoView({ behavior: 'smooth', block: 'start' }); // Desplazar a la vista del formulario

    // Ocultar el contenedor de resultados de búsqueda
    if (contenedorResultadosBusqueda) {
        contenedorResultadosBusqueda.style.display = 'none';
    }

    // Aplicar fondo negro semi-transparente y color de texto blanco al formulario
    contenedorFormulario.style.backgroundColor = 'rgba(0, 0, 0, 0.7)';
    contenedorFormulario.style.color = 'white'; // Para que las etiquetas sean visibles

    // Estilos para el botón Guardar
    btnGuardar.style.backgroundColor = '#4CAF50'; // Verde
    btnGuardar.style.color = 'white';
    btnGuardar.style.padding = '10px 20px';
    btnGuardar.style.border = 'none';
    btnGuardar.style.borderRadius = '5px';
    btnGuardar.style.cursor = 'pointer';
    btnGuardar.style.marginRight = '10px';
    btnGuardar.style.fontSize = '16px';
    btnGuardar.style.fontWeight = 'bold';
    btnGuardar.style.boxShadow = '0 2px 4px rgba(0,0,0,0.2)';
    btnGuardar.style.transition = 'background-color 0.3s ease';

    // Estilos para el botón Cancelar
    btnCancelarFormulario.style.backgroundColor = '#f44336'; // Rojo
    btnCancelarFormulario.style.color = 'white';
    btnCancelarFormulario.style.padding = '10px 20px';
    btnCancelarFormulario.style.border = 'none';
    btnCancelarFormulario.style.borderRadius = '5px';
    btnCancelarFormulario.style.cursor = 'pointer';
    btnCancelarFormulario.style.fontSize = '16px';
    btnCancelarFormulario.style.fontWeight = 'bold';
    btnCancelarFormulario.style.boxShadow = '0 2px 4px rgba(0,0,0,0.2)';
    btnCancelarFormulario.style.transition = 'background-color 0.3s ease';

    // Aplicar margen inferior a los elementos del formulario para separación
    const formElements = formulario.querySelectorAll('label, input, select');
    formElements.forEach(element => {
        element.style.marginBottom = '10px'; // Añade un margen inferior a cada elemento
    });
    // Asegurarse de que los contenedores de los campos también tengan espacio si es necesario
    const formGroups = formulario.querySelectorAll('div'); // Asumiendo que los campos están en divs
    formGroups.forEach(group => {
        group.style.marginBottom = '10px';
    });

    // Limpiar formulario
    formulario.reset();
    idInput.value = '';
    idEditando = null;
    tituloFormulario.textContent = 'Agregar Nuevo ';

    // Restablecer el campo de clave a su estado predeterminado
    claveInput.readOnly = false;
    claveInput.style.backgroundColor = ''; // Restablece el color de fondo
    claveInput.style.color = ''; // Restablece el color del texto
    claveInput.style.fontWeight = ''; // Restablece el peso de la fuente

    // Llenar el select de estatus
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

    if (zona_habitacional) {
        tituloFormulario.textContent = 'Editar ';
        idInput.value = zona_habitacional.id;
        idEditando = zona_habitacional.id;
        claveInput.value = zona_habitacional.clave;
        nombreInput.value = zona_habitacional.nombre;
        estatuselect.value = zona_habitacional.id_estatus;

        // --- INICIO: Nuevos estilos para el campo de clave en modo edición ---
        claveInput.readOnly = true; // Hace el campo no editable
        claveInput.style.backgroundColor = '#FFFACD'; // Amarillo canario (lemon chiffon)
        claveInput.style.color = 'black'; // Texto negro
        claveInput.style.fontWeight = 'bold'; // Texto en negrita
        // --- FIN: Nuevos estilos ---

    } else {
        // Establecer un estatus por defecto si se está agregando uno nuevo
        const idActivo = ESTATUS_CATALOGO_MAP_DESC_TO_ID['activo'];
        if (idActivo) {
            estatuselect.value = idActivo;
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
    // Mostrar el contenedor de resultados de búsqueda al ocultar el formulario
    if (contenedorResultadosBusqueda) {
        contenedorResultadosBusqueda.style.display = 'block';
    }
    // Restablecer estilos de fondo y color de texto del formulario
    contenedorFormulario.style.backgroundColor = '';
    contenedorFormulario.style.color = '';

    // Restablecer estilos de los botones
    btnGuardar.style.backgroundColor = '';
    btnGuardar.style.color = '';
    btnGuardar.style.padding = '';
    btnGuardar.style.border = '';
    btnGuardar.style.borderRadius = '';
    btnGuardar.style.cursor = '';
    btnGuardar.style.marginRight = '';
    btnGuardar.style.fontSize = '';
    btnGuardar.style.fontWeight = '';
    btnGuardar.style.boxShadow = '';
    btnGuardar.style.transition = '';

    btnCancelarFormulario.style.backgroundColor = '';
    btnCancelarFormulario.style.color = '';
    btnCancelarFormulario.style.padding = '';
    btnCancelarFormulario.style.border = '';
    btnCancelarFormulario.style.borderRadius = '';
    btnCancelarFormulario.style.cursor = '';
    btnCancelarFormulario.style.fontSize = '';
    btnCancelarFormulario.style.fontWeight = '';
    btnCancelarFormulario.style.boxShadow = '';
    btnCancelarFormulario.style.transition = '';

    // Restablecer margen inferior de los elementos del formulario
    const formElements = formulario.querySelectorAll('label, input, select');
    formElements.forEach(element => {
        element.style.marginBottom = '';
    });
    const formGroups = formulario.querySelectorAll('div');
    formGroups.forEach(group => {
        group.style.marginBottom = '';
    });
}

// Remember to import registrarLog at the top of your file
// import { registrarLog } from './logManager.js';

async function guardar(event) {
    event.preventDefault();

    if (!uidCreadorActual) {
        await mostrarAlerta({
            title: 'Error',
            html: 'No se ha detectado el usuario. Por favor, inicie sesión nuevamente.',
            icon: 'error'
        });
        return;
    }

    const clave = claveInput.value.trim().toUpperCase();
    const nombre = nombreInput.value.trim();
    const id_estatus = estatuselect.value;
    const estatusSeleccionado = estatusDisponiblesCatalogo.find(estatus => estatus.id === id_estatus);
    const estatusActivo = estatusSeleccionado && estatusSeleccionado.descripcion === 'activo';

    // Validaciones básicas del formulario
    if (!clave || !nombre || !id_estatus) {
        await mostrarAlerta({
            title: 'Advertencia',
            html: 'Por favor, complete todos los campos obligatorios.',
            icon: 'warning'
        });
        return;
    }
    if (id_estatus === '') {
        await mostrarAlerta({
            title: 'Advertencia',
            html: 'Por favor, seleccione un estatus.',
            icon: 'warning'
        });
        return;
    }

    // Validación de clave única (solo para nuevos o si la clave ha cambiado en edición)
    const claveExiste = _todosLosOriginales.some(b =>
        b.clave.toUpperCase() === clave && b.id !== idEditando
    );

    if (claveExiste) {
        await mostrarAlerta({
            title: 'Advertencia',
            html: 'La clave ya existe. Por favor, use una diferente.',
            icon: 'warning'
        });
        return;
    }

    const datos = {
        clave,
        nombre,
        id_estatus,
        fechaActualizacion: Date.now(),
        actualizadoPor: uidCreadorActual
    };
    
    // Declare 'nuevoRef' here to make it accessible to the entire function.
    let nuevoRef = null; 

    try {
        if (idEditando) {
            // Actualizar 
            await update(ref(database, `sgss/catalogos/zonas_habitacionales/${idEditando}`), datos);
            registrarLog(
                `UPDATE-${idEditando}`,
                'Actualización de Zona Habitacional',
                true,
                uidCreadorActual,
                { clave: clave, nombre: nombre }
            );
            await mostrarAlerta({
                title: '¡Éxito!',
                html: ' actualizado correctamente.',
                icon: 'success'
            });
        } else {
            // Agregar nuevo 
            datos.fechaCreacion = Date.now();
            datos.creadoPor = uidCreadorActual;
            // The push function returns a reference, which is assigned to nuevoRef.
            nuevoRef = await push(ref(database, 'sgss/catalogos/zonas_habitacionales/'), datos);
            
            // Log with the correct key from the new reference
            registrarLog(
                `CREATE-${nuevoRef.key}`,
                'Creación de Zona Habitacional',
                true,
                uidCreadorActual,
                { clave: clave, nombre: nombre }
            );
            await mostrarAlerta({
                title: '¡Éxito!',
                html: ' agregado correctamente.',
                icon: 'success'
            });
        }
        ocultarFormulario();
        cargarCatalogo(true);
    } catch (error) {
        console.error("Error al guardar :", error);
        
        // This is the key change to handle the 'undefined' error.
        // It checks if 'nuevoRef' exists before trying to get its key.
        const idOperacion = idEditando 
            ? `UPDATE-FALLIDO-${idEditando}` 
            : `CREATE-FALLIDO-${nuevoRef ? nuevoRef.key : 'temp-id'}`;

        registrarLog(
            idOperacion,
            idEditando ? 'Actualización de Zona Habitacional' : 'Creación de Zona Habitacional',
            false,
            uidCreadorActual,
            { clave: clave, nombre: nombre, motivo: error.message }
        );
        await mostrarAlerta({
            title: 'Error',
            html: `Hubo un problema al guardar el : ${error.message}`,
            icon: 'error'
        });
    }
}

//Funciones x elemento
async function editar(id) {
    const zona_habitacional = _todosLosOriginales.find(b => b.id === id);
    if (zona_habitacional) {
        mostrarFormulario(zona_habitacional);
    } else {
        // Swal.fire('Error', ' no encontrado para edición.', 'error');
        await mostrarAlerta({ // Usamos await porque mostrarAlerta devuelve una Promesa
            title: 'Error',
            html: ' dato no encontrado para edición.',
            icon: 'error'
        });
    }
    // Reiniciar temporizador al iniciar la edición
    //reiniciarTemporizadorDeslogueo(timerDisplay, iniciarTemporizador, auth);
}

async function eliminar(id) {
    // Primera alerta: ¿Estás seguro?

    const zona_habitacional = _todosLosOriginales.find(b => b.id === id);

    if (!zona_habitacional) {
        // Handle case where item isn't found
        await mostrarAlerta({
            title: 'Error',
            html: 'El dato a eliminar no se encontró.',
            icon: 'error'
        });
        return;
    }

    const result = await mostrarAlerta({
        title: '¿Estás seguro?',
        html: "¡No podrás revertir esto!",
        icon: 'warning',
        showCancelButton: true,
        confirmButtonColor: '#3085d6',
        cancelButtonColor: '#d33',
        confirmButtonText: 'Sí, eliminarlo!',
        cancelButtonText: 'Cancelar'
    });

    if (result.isConfirmed) {
        try {
                await remove(ref(database, `sgss/catalogos/zonas_habitacionales/${id}`));
                registrarLog(
                        `DELETE-${id}`,
                        'Eliminación de Zona Habitacional',
                        true,
                        uidCreadorActual,
                        { clave: zona_habitacional.clave, nombre: zona_habitacional.nombre }
                );
                // Segunda alerta: ¡Eliminado!
                await mostrarAlerta({
                    title: '¡Eliminado!',
                    html: 'El dato ha sido eliminado.',
                    icon: 'success'
                });

                cargarCatalogo(true);
        } catch (error) {
            console.error("Error al eliminar :", error);
            registrarLog(
                `DELETE-FAIL-${id}`,
                'Eliminación de Zona Habitacional',
                false,
                uidCreadorActual,
                { clave: zona_habitacional.clave, nombre: zona_habitacional.nombre, motivo: error.message }
            );
            await mostrarAlerta({
                title: 'Error',
                html: `Hubo un problema al eliminar  : ${error.message}`,
                icon: 'error'
            });
        }
    }
}

async function exportarExcel() {
    let dataToExport = []; // Inicializamos un array vacío para los datos a exportar
    let exportType = ''; // Para almacenar si se exportan "filtrados" o "todos"

    // Siempre pregunta al usuario qué desea exportar
    const confirmChoice = await mostrarAlerta({
        title: 'Opciones de Exportación 🤔',
        html: `Se encontraron **${_FiltradosParaExportar.length} ** con los filtros actuales.<br>¿Qué deseas exportar?`,
        icon: 'question',
        showCancelButton: true,
        confirmButtonText: 'Exportar Filtrados', // Opción para los resultados actuales
        cancelButtonText: 'Exportar Todos',    // Opción para todos los registros
        showDenyButton: true, // Añadimos un tercer botón para "Cancelar" completamente la operación
        denyButtonText: 'Cancelar'
    });

    if (confirmChoice.isConfirmed) {
        // El usuario eligió "Exportar Filtrados"
        if (_FiltradosParaExportar.length === 0) {
            await mostrarAlerta({
                title: 'Advertencia',
                html: 'No hay  para exportar con los filtros actuales.',
                icon: 'warning'
            });
            return; // Sale de la función si no hay filtrados
        }
        dataToExport = _FiltradosParaExportar;
        exportType = 'Filtrados';
    } else if (confirmChoice.isDenied) {
        // El usuario eligió "Cancelar" (denyButton)
        await mostrarAlerta({
            title: 'Exportación Cancelada',
            html: 'La exportación ha sido cancelada por el usuario.',
            icon: 'info'
        });
        return; // Sale de la función
    } else if (confirmChoice.isDismissed) {
        // El usuario eligió "Exportar Todos" (cancelButton)
        // Asegúrate de que _todosLosOriginales esté disponible y contenga todos los 
        if (_todosLosOriginales.length === 0) {
            await mostrarAlerta({
                title: 'Advertencia',
                html: 'No hay registros de  disponibles para exportar.',
                icon: 'warning'
            });
            return; // Sale de la función si no hay todos los registros
        }
        dataToExport = _todosLosOriginales;
        exportType = 'Todos';
    } else {
        // Esto podría ocurrir si se cierra la alerta de otra manera (e.g., clic fuera sin allowOutsideClick)
        // Aunque ya lo controlamos con denyButton, es buena práctica tener un fallback.
        await mostrarAlerta({
            title: 'Exportación Detenida',
            html: 'La operación de exportación no fue completada.',
            icon: 'info'
        });
        return;
    }

    // Si llegamos aquí, dataToExport ya tiene los datos correctos y exportType está definido
    if (dataToExport.length === 0) {
        // Esto es un doble chequeo, aunque las condiciones anteriores ya deberían manejarlo
        await mostrarAlerta({
            title: 'Advertencia',
            html: 'No hay datos disponibles para exportar según su selección.',
            icon: 'warning'
        });
        return;
    }

    // Mapea los datos al formato de Excel, excluyendo los campos de creación/actualización
    const dataParaExcel = dataToExport.map( zona_habitacional=> ({
        Clave: zona_habitacional.clave,
        Nombre: zona_habitacional.nombre,
        Estatus: ESTATUS_CATALOGO_MAP_ID_TO_DESC[zona_habitacional.id_estatus] || 'Desconocido'
    }));

    // Genera y descarga el archivo Excel
    const worksheet = XLSX.utils.json_to_sheet(dataParaExcel);
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, '');

    const nombreArchivo = `zonas_habitacionales_${exportType}_${new Date().toLocaleDateString('es-MX').replace(/\//g, '-')}.xlsx`;
    XLSX.writeFile(workbook, nombreArchivo);

    await mostrarAlerta({
        title: '¡Éxito!',
        html: `Se han exportado ${dataToExport.length}  (${exportType}) a Excel correctamente.`,
        icon: 'success'
    });
}

document.addEventListener('DOMContentLoaded', () => {
 
    onAuthStateChanged(auth, async (user) => {
        if (user) {

            // =========================================================================
            // === LÓGICA DE SESIÓN Y SEGURIDAD ===
            // =========================================================================
            const miSesionId = obtenerIdSesion();
            localStorage.setItem('sesionId', miSesionId);

            try {
                // Obtener todas las sesiones existentes para este usuario
                const sesionesRef = ref(database, 'sesiones');
                const sesionesSnapshot = await get(sesionesRef);
                let sesionesUsuario = [];

                if (sesionesSnapshot.exists()) {
                    sesionesSnapshot.forEach((childSnapshot) => {
                        if (childSnapshot.val() === user.uid) {
                            sesionesUsuario.push(childSnapshot.key);
                        }
                    });
                }

                // Eliminar sesiones anteriores y registrar la nueva
                await Promise.all(sesionesUsuario.map(async (sesionId) => {
                    if (sesionId !== miSesionId) {
                        const sesionRef = ref(database, `sesiones/${sesionId}`);
                        await remove(sesionRef);
                    }
                }));

                // Registra la sesión actual en la base de datos
                await set(ref(database, `sesiones/${miSesionId}`), user.uid);
                console.log("Sesión registrada en la base de datos con ID:", miSesionId);

                // Listener para el cierre de sesión
                onValue(ref(database, `sesiones/${miSesionId}`), (snapshot) => {
                    if (!snapshot.exists()) {
                        console.log("Sesión eliminada. Cerrando sesión...");
                        manejarSesionCerrada();
                    }
                });

                // Iniciar o reiniciar el temporizador de inactividad
                iniciarTemporizador(timerDisplay.id, () => desloguearUsuario());
                // Agrega los listeners de actividad
                document.addEventListener('mousemove', actualizarActividadUsuario);
                document.addEventListener('keydown', actualizarActividadUsuario);


            } catch (error) {
                console.error('Error durante la inicialización de la sesión o la llamada a Cloud Function:', error);
                await desloguearUsuario(); // Desloguear si hay un problema crítico
                return;
            }

            uidCreadorActual = user.uid;
            console.log('UID del usuario actual ():', uidCreadorActual);

            cargarEstatusCatalogo().then(() => {
                llenarFiltrosEstatus(); // Llenar los selects de estatus una vez cargados
                cargarCatalogo(true); // Carga los  una vez que los estatus estén listos
            });

        } else {
            uidCreadorActual = null;
            console.log('Usuario no autenticado ().');
         }
    });

    // Aplicar preferencias de interfaz al cargar el DOM
    aplicarPreferencias(obtenerPreferenciasActuales());
    reiniciarPaginacionPorTipo('zonas_habitacionales', 0); // Inicializa con 0 elementos, se actualizará al cargar

    // Eventos del formulario y botones de acción
    btnAgregar.addEventListener('click', () => { mostrarFormulario(); });
    btnCancelarFormulario.addEventListener('click', ocultarFormulario);
    formulario.addEventListener('submit', guardar);

    // Eventos de búsqueda y filtro
    inputBusqueda.addEventListener('keyup', () => { cargarCatalogo(true); });
    filtroEstatusBusqueda.addEventListener('change', () => { cargarCatalogo(true); });

    // Eventos de paginación
    botonPaginaAnterior.addEventListener('click', () => {
        retrocederPagina('zonas_habitacionales', _FiltradosActuales); // Pasar datosFiltrados
        const { items, hayPaginaAnterior, hayPaginaSiguiente, paginaActual, totalPaginas } = obtenerPaginaDeDatos('zonas_habitacionales', _FiltradosActuales);
        renderizarTarjetas(items);
        actualizarBotonesPaginacion(hayPaginaAnterior, hayPaginaSiguiente, paginaActual, totalPaginas);
     });

    botonPaginaSiguiente.addEventListener('click', () => {
        avanzarPagina('zonas_habitacionales', _FiltradosActuales); // Pasar datosFiltrados
        const { items, hayPaginaAnterior, hayPaginaSiguiente, paginaActual, totalPaginas } = obtenerPaginaDeDatos('zonas_habitacionales', _FiltradosActuales);
        renderizarTarjetas(items);
        actualizarBotonesPaginacion(hayPaginaAnterior, hayPaginaSiguiente, paginaActual, totalPaginas);
    });

    // Eventos botones flotantes
    btnExportarExcel.addEventListener('click', exportarExcel);
 
    btnVolver.addEventListener('click', () => {
        window.history.back(); // Regresa a la página anterior

    });
});


