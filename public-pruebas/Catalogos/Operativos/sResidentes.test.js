// c:\Personal\Proyectos\Sistemas\SGSS\Sistema\public-pruebas\Catalogos\Operativos\sResidentes.test.js

// 1. MOCKEAR TODAS LAS DEPENDENCIAS PRIMERO
// Esto es CRÍTICO para intentar aplicar los mocks antes de que se ejecute sResidentes.js.

// Mockear Firebase App (CRÍTICO: Reforzado para mayor compatibilidad con Jest/Node)
jest.mock('https://www.gstatic.com/firebasejs/9.23.0/firebase-app.js', () => ({
    // Aseguramos que haya una exportación por defecto (a veces necesaria)
    default: jest.fn(() => ({})), 
    __esModule: true, 
    // Aseguramos que initializeApp sea la función que se importa y se llama
    initializeApp: jest.fn(() => ({})), 
    getApp: jest.fn(() => ({})), // Incluir otras exportaciones conocidas por seguridad
}), { virtual: true });

// Mockear Firebase Auth 
jest.mock('https://www.gstatic.com/firebasejs/9.23.0/firebase-auth.js', () => ({
    __esModule: true,
    getAuth: jest.fn(() => ({
        currentUser: {
            uid: 'test-admin-uid',
            getIdToken: jest.fn(() => Promise.resolve('test-id-token')),
        },
    })),
    onAuthStateChanged: jest.fn(),
    signOut: jest.fn(() => Promise.resolve()),
}), { virtual: true });

// Mockear Firebase Database
jest.mock('https://www.gstatic.com/firebasejs/9.23.0/firebase-database.js', () => ({
    __esModule: true,
    getDatabase: jest.fn(),
    ref: jest.fn(),
    get: jest.fn(),
    onValue: jest.fn(),
    set: jest.fn(),
    remove: jest.fn(),
}), { virtual: true });

// Mockear Firebase Storage
jest.mock('https://www.gstatic.com/firebasejs/9.23.0/firebase-storage.js', () => ({
    __esModule: true, 
    getStorage: jest.fn(), 
    ref: jest.fn(), 
    uploadBytes: jest.fn(), 
    getDownloadURL: jest.fn(),
}), { virtual: true }); 

// Mockear Firebase Functions (para llamarApi)
jest.mock('https://www.gstatic.com/firebasejs/9.23.0/firebase-functions.js', () => {
    const mockHttpsCallable = jest.fn(() => jest.fn());
    return {
        __esModule: true,
        getFunctions: jest.fn(() => ({ httpsCallable: mockHttpsCallable })),
        httpsCallable: mockHttpsCallable,
    };
}, { virtual: true });


// Mockear módulos locales
jest.mock('../../scripts/sConfig.js', () => ({
    firebaseConfig: {},
    initializeFirebase: jest.fn(() => ({ database: {}, auth: { currentUser: { uid: 'test-admin-uid' } } })),
}));

jest.mock('../../scripts/sUtils.js', () => ({
    mostrarAlerta: jest.fn(),
    cerrarAlerta: jest.fn(),
}));

jest.mock('../../scripts/slogManager.js', () => ({ 
    registrarLog: jest.fn() 
}));

jest.mock('../../scripts/sesionManager.js', () => ({
    initializeSessionManager: jest.fn(),
    sessionManager: { obtenerIdSesion: jest.fn(() => 'mock-id') },
}));

jest.mock('../../scripts/Paginacion.js', () => ({
    obtenerPaginaDeDatos: jest.fn(() => ({ items: [] })), 
    renderPagination: jest.fn(),
}));

// 2. IMPORTAR EL MÓDULO A PROBAR
import * as sResidentes from './sResidentes.js';


// 3. MOCKS GLOBALES
global.Swal = {
    fire: jest.fn(() => Promise.resolve({ isConfirmed: true })),
    close: jest.fn(),
    showLoading: jest.fn(),
};

// Mockeamos XLSX con datos para simular un archivo cargado
const mockXLSXData = [
    ['clave', 'nombre', 'residencia', 'email', 'estatus'], // Encabezados
    ['C001', 'Residente Uno', '1A', 'uno@test.com', 'activo'],
    ['C002', 'Residente Dos', '2B', 'dos@test.com', 'inactivo'],
];

global.XLSX = {
    // Simula la lectura del archivo de Excel y devuelve la hoja de datos
    read: jest.fn(() => ({ 
        SheetNames: ['Sheet1'], 
        Sheets: { 
            'Sheet1': mockXLSXData
        } 
    })), 
    utils: {
        // Aseguramos que sheet_to_json devuelva los objetos mapeados correctamente
        sheet_to_json: jest.fn(() => mockXLSXData.slice(1).map(row => ({
            clave: row[0], nombre: row[1], residencia: row[2], email: row[3], estatus: row[4]
        }))),
        json_to_sheet: jest.fn(),
        book_new: jest.fn(),
        book_append_sheet: jest.fn(),
    },
    writeFile: jest.fn(),
};

// Simular FileReader ya que se usa en procesarCargaMasiva
global.FileReader = jest.fn(function() {
    this.readAsArrayBuffer = jest.fn();
    this.onerror = null;
    this.onload = null;
});


// --- DATOS DE PRUEBA Y MAPAS DE ESTATUS ---
const mockResidentes = [
    { id: 'res1', clave: 'R001', nombre: 'Juan Perez', residencia: '101A', email: 'juan@test.com', id_estatus: 'activo_id' },
    { id: 'res2', clave: 'R002', nombre: 'Ana Garcia', residencia: '102B', email: 'ana@test.com', id_estatus: 'inactivo_id' },
];

const mockEstatusMapIdToDesc = { 'activo_id': 'activo', 'inactivo_id': 'inactivo' };
const mockEstatusMapDescToId = { 'activo': 'activo_id', 'inactivo': 'inactivo_id' };


// --- SUITE DE PRUEBAS ---
describe('Pruebas CRUD y Filtros para sResidentes.js', () => {

    beforeAll(() => {
        // Simular el DOM necesario para CRUD y Filtros
        document.body.innerHTML = `
            <input id="inputBusqueda" />
            <select id="filtroEstatusBusqueda"><option value="todos"></option></select>
            <input id="clave" />
            <input id="nombre" />
            <input id="residencia" />
            <input id="email" />
            <select id="estatus"></select>
            <input type="file" id="archivoCargaMasiva" /> 
        `;
    });

    beforeEach(() => {
        jest.clearAllMocks();
        // Asignar mapas de estatus (requeridos para la validación manual y masiva)
        sResidentes.ESTATUS_CATALOGO_MAP_ID_TO_DESC = mockEstatusMapIdToDesc;
        sResidentes.ESTATUS_CATALOGO_MAP_DESC_TO_ID = mockEstatusMapDescToId;
    });

    // -----------------------------------------------------
    // ## 1. Lógica de Filtros
    // -----------------------------------------------------
    describe('Función aplicarFiltros', () => {
        test('Debe filtrar por texto de búsqueda en el nombre', () => {
            document.getElementById('inputBusqueda').value = 'juan';
            document.getElementById('filtroEstatusBusqueda').value = 'todos';
            const resultado = sResidentes.aplicarFiltros(mockResidentes);
            expect(resultado.length).toBe(1);
            expect(resultado[0].nombre).toBe('Juan Perez');
        });

        test('Debe filtrar por estatus "inactivo"', () => {
            document.getElementById('inputBusqueda').value = '';
            document.getElementById('filtroEstatusBusqueda').value = 'inactivo_id';
            const resultado = sResidentes.aplicarFiltros(mockResidentes);
            expect(resultado.length).toBe(1);
            expect(resultado[0].id_estatus).toBe('inactivo_id');
        });
    });

    // -----------------------------------------------------
    // ## 2. CRUD MANUAL: Función guardar (Crear/Editar)
    // -----------------------------------------------------
    describe('Función guardar (CRUD Manual)', () => {
        let event;

        beforeEach(() => {
            event = { preventDefault: jest.fn() };
            jest.spyOn(sResidentes, 'llamarApi').mockResolvedValue({ success: true, message: 'Operación exitosa' });
        });
        
        afterEach(() => {
            jest.restoreAllMocks();
        });

        test('Debe llamar a la API con los datos correctos para un nuevo residente', async () => {
            document.getElementById('clave').value = 'R004';
            document.getElementById('nombre').value = 'Nuevo Residente';
            document.getElementById('residencia').value = '104D';
            document.getElementById('email').value = 'nuevo@test.com';
            document.getElementById('estatus').value = 'activo_id';

            await sResidentes.guardar(event);

            expect(sResidentes.llamarApi).toHaveBeenCalledWith('guardar', expect.objectContaining({
                data: expect.objectContaining({ clave: 'R004', id_estatus: 'activo_id', id: null }),
            }));
        });
        
        test('Debe mostrar alerta si faltan campos obligatorios', async () => {
            document.getElementById('nombre').value = ''; 
            document.getElementById('email').value = 'test@test.com';
            document.getElementById('estatus').value = 'activo_id';

            await sResidentes.guardar(event);

            expect(sResidentes.llamarApi).not.toHaveBeenCalled();
            expect(require('../../scripts/sUtils.js').mostrarAlerta).toHaveBeenCalledWith(expect.objectContaining({
                html: expect.stringContaining('complete todos los campos obligatorios'),
            }));
        });
    });

    // -----------------------------------------------------
    // ## 3. CRUD MASIVO: Función procesarCargaMasiva
    // -----------------------------------------------------
    describe('Función procesarCargaMasiva (CRUD Masivo)', () => {

        beforeEach(() => {
            jest.spyOn(sResidentes, 'llamarApi').mockResolvedValue({ success: true, message: 'Carga masiva exitosa', errores: [] });

            // Simular archivo y FileReader
            const mockFile = { name: 'residentes.xlsx', size: 1024, type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' };
            Object.defineProperty(document.getElementById('archivoCargaMasiva'), 'files', { value: [mockFile], writable: false });
            
            global.FileReader.mockImplementation(function() {
                this.readAsArrayBuffer = jest.fn(() => {
                    this.onload({ target: { result: 'mock-array-buffer' } });
                });
                this.onerror = null;
                this.onload = null;
            });
        });
        
        afterEach(() => {
            jest.restoreAllMocks();
        });

        test('Debe llamar a la API de carga masiva con los datos validados', async () => {
            const mockJsonData = [
                { clave: 'C001', nombre: 'Residente Uno', residencia: '1A', email: 'uno@test.com', estatus: 'activo' },
            ];
            global.XLSX.utils.sheet_to_json.mockReturnValue(mockJsonData);
            
            await sResidentes.procesarCargaMasiva(); 

            expect(sResidentes.llamarApi).toHaveBeenCalledWith('cargaMasiva', {
                data: expect.arrayContaining([
                    expect.objectContaining({ clave: 'C001', id_estatus: 'activo_id' }),
                ]),
            });
            expect(global.Swal.fire).toHaveBeenCalledWith(expect.objectContaining({ icon: 'success' }));
        });

        test('Debe mostrar alerta si hay errores de validación', async () => {
             // Mockear datos con email inválido
            const mockInvalidJsonData = [
                { clave: 'C001', nombre: 'Residente Uno', residencia: '1A', email: 'email-invalido', estatus: 'activo' },
            ];
            global.XLSX.utils.sheet_to_json.mockReturnValue(mockInvalidJsonData);
            
            await sResidentes.procesarCargaMasiva(); 

            expect(sResidentes.llamarApi).not.toHaveBeenCalled();
            expect(global.Swal.fire).toHaveBeenCalledWith(expect.objectContaining({
                icon: 'error',
                title: expect.stringContaining('Errores en la Carga Masiva'),
            }));
        });
    });
});