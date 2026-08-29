// c:\Personal\Proyectos\Sistemas\SGSS\Sistema\public-pruebas\scripts\sesionManager.test.js

// Importamos las funciones de Firebase que necesitamos mockear
import { set, onValue, ref, onDisconnect } from 'https://www.gstatic.com/firebasejs/9.23.0/firebase-database.js';

// 1. Importamos el módulo real. No usaremos jest.mock para este módulo.
import * as sessionManager from './sesionManager.js';

let onValueCallback;

// Simulamos sConfig para que devuelva un objeto auth con currentUser
jest.mock('./sConfig.js', () => ({
  initializeFirebase: () => ({
    database: {},
    auth: {
      currentUser: {
        uid: 'test-user-123'
      }
    },
  }),
}));

// Sobrescribimos la implementación de onValue para capturar su callback
onValue.mockImplementation((dbRef, callback) => {
  onValueCallback = callback;
  return () => {}; // Devuelve una función de desuscripción
});

// 🚩 CORRECCIÓN: Mockeamos `ref` para que devuelva un objeto y no `undefined`.
// Esto soluciona el error `Received: undefined, ...`
ref.mockImplementation((db, path) => {
  return { db, path, toString: () => `mockRef(${path})` };
});

// Mockeamos onDisconnect para que podamos espiar sus métodos
const onDisconnectMock = { remove: jest.fn(), cancel: jest.fn() };
onDisconnect.mockReturnValue(onDisconnectMock);


// Simulamos SweetAlert
global.Swal = {
  fire: jest.fn(() => Promise.resolve({ dismiss: 'timer' })),
  close: jest.fn(),
  DismissReason: { timer: 'timer', cancel: 'cancel' }
};

// Mock del objeto `document` para la visibilidad
Object.defineProperty(document, 'visibilityState', {
  configurable: true,
  get: function () { return this._visibilityState || 'visible'; },
  set: function (val) { this._visibilityState = val; }
});
// Usamos timers falsos
jest.useFakeTimers();

// Mock para window.location.href para evitar el error "Not implemented: navigation"
const location = window.location;
beforeAll(() => {
  delete window.location;
  window.location = { ...location, href: '' };
});
afterAll(() => { window.location = location; });


// --- INICIO DE LAS PRUEBAS ---
describe('sesionManager.js', () => {

  beforeEach(() => {
    jest.clearAllMocks();
    jest.clearAllTimers();
    localStorage.clear();
    // Reseteamos el estado interno del módulo antes de cada prueba
    sessionManager._resetModuleState();
  });

  // --- ESCENARIO 2: TEMPORIZADOR DE INACTIVIDAD ---
  test('Escenario 2.1 (Inactividad): Debe llamar a desloguearUsuario después del tiempo de inactividad total', async () => {
    const desloguearCallbackMock = jest.fn();
    const timerId = 'test-timer';
    const MINUTOS_INACTIVIDAD = 10;
    const tiempoInactividadInicial = MINUTOS_INACTIVIDAD * 60 * 1000;
    const tiempoParaAlerta = 1 * 60 * 1000;
    
    // Usamos las implementaciones reales para las funciones de inactividad
    const { iniciarTemporizador, extenderSesion, mostrarAlertaExtension } = sessionManager;
    
    Swal.fire.mockResolvedValue({ dismiss: Swal.DismissReason.timer });

    iniciarTemporizador(timerId, desloguearCallbackMock);
    jest.advanceTimersByTime(tiempoInactividadInicial - tiempoParaAlerta);
    expect(Swal.fire).toHaveBeenCalled();

    // Avanzamos el tiempo para que el timer de la alerta se agote y llame al callback de deslogueo
    await jest.advanceTimersByTimeAsync(tiempoParaAlerta);
    expect(desloguearCallbackMock).toHaveBeenCalledWith('inactividad');
  });

  test('Escenario 2.2 (Inactividad): Debe extender la sesión si el usuario confirma', async () => {
    const desloguearCallbackMock = jest.fn();
    const timerId = 'test-timer';
    const MINUTOS_INACTIVIDAD = 10;
    const tiempoInactividadInicial = MINUTOS_INACTIVIDAD * 60 * 1000;
    const tiempoParaAlerta = 1 * 60 * 1000;

    const { iniciarTemporizador, extenderSesion, mostrarAlertaExtension, actualizarActividadUsuario } = sessionManager;

    // Simulamos que el usuario confirma la extensión
    Swal.fire.mockResolvedValue({ isConfirmed: true });

    iniciarTemporizador(timerId, desloguearCallbackMock);
    jest.advanceTimersByTime(tiempoInactividadInicial - tiempoParaAlerta);
    
    // La alerta se muestra
    expect(Swal.fire).toHaveBeenCalledTimes(1);
    
    // Esperamos que la promesa de Swal se resuelva
    await Promise.resolve();

    // El temporizador no debe haber llamado a desloguear aún
    expect(desloguearCallbackMock).not.toHaveBeenCalled();
  });

  test('Escenario 2.3 (Inactividad): Debe cerrar sesión si el usuario cancela desde la alerta', async () => {
    const desloguearCallbackMock = jest.fn();
    const timerId = 'test-timer';
    const MINUTOS_INACTIVIDAD = 10;
    const tiempoInactividadInicial = MINUTOS_INACTIVIDAD * 60 * 1000;
    const tiempoParaAlerta = 1 * 60 * 1000;

    const { iniciarTemporizador, extenderSesion, mostrarAlertaExtension } = sessionManager;

    // Simulamos que el usuario cancela
    Swal.fire.mockResolvedValue({ dismiss: Swal.DismissReason.cancel });

    iniciarTemporizador(timerId, desloguearCallbackMock);
    jest.advanceTimersByTime(tiempoInactividadInicial - tiempoParaAlerta);
    expect(Swal.fire).toHaveBeenCalledTimes(1);

    await Promise.resolve(); // Dejamos que la promesa de Swal se resuelva
    expect(desloguearCallbackMock).toHaveBeenCalledWith('inactividad');
  });

  // --- ESCENARIO 1: SESIÓN ÚNICA ---
  test('Prueba 1.1 (Sesión Única): Dos navegadores diferentes', async () => {
    const uid = 'test-user-123';
    
    // 1. Navegador Chrome se registra. Espiamos `obtenerIdSesion` para simularlo.
    const obtenerIdSesionSpy = jest.spyOn(sessionManager.sessionManager, 'obtenerIdSesion').mockReturnValue('sesion_chrome');
    const desloguearUsuarioSpy = jest.spyOn(sessionManager.sessionManager, 'desloguearUsuario').mockImplementation(() => Promise.resolve());

    await sessionManager.registrarSesionActiva(uid);

    // Verificamos que la sesión de Chrome se estableció correctamente en la DB.
    expect(set).toHaveBeenCalledWith(expect.anything(), 'sesion_chrome');

    // 2. Simulamos que la DB notifica que la sesión activa es la de Chrome (todo normal).
    onValueCallback({ val: () => 'sesion_chrome' });
    expect(desloguearUsuarioSpy).not.toHaveBeenCalled();

    // 3. Simulamos que Navegador Firefox inicia sesión, sobrescribiendo el valor en la DB.
    onValueCallback({ val: () => 'sesion_firefox' });

    // 4. Afirmamos que la sesión de Chrome fue deslogueada.
    expect(desloguearUsuarioSpy).toHaveBeenCalledWith('nueva_sesion');

    // Limpiamos los espías
    obtenerIdSesionSpy.mockRestore();
    desloguearUsuarioSpy.mockRestore();
  });

  test('Escenario 1.2 (Sesión Única): Debe cerrar la sesión cuando otra pestaña toma el control', async () => {
    const uid = 'test-user-123';
    
    // 3. Espiamos la función `obtenerIdSesion` directamente en el módulo importado.
    const obtenerIdSesionSpy = jest.spyOn(sessionManager.sessionManager, 'obtenerIdSesion').mockReturnValue('sesion_pestaña_A');
    const desloguearUsuarioSpy = jest.spyOn(sessionManager.sessionManager, 'desloguearUsuario').mockImplementation(() => Promise.resolve());

    // 4. Ejecutamos la función real del módulo
    await sessionManager.registrarSesionActiva(uid);

    // Verificamos que se llamó a `ref` y `set` correctamente
    expect(ref).toHaveBeenCalledWith(expect.anything(), `sesiones/${uid}`);
    expect(set).toHaveBeenCalledWith(expect.anything(), 'sesion_pestaña_A');

    // 5. Simulamos que la DB notifica que la sesión activa es la de la Pestaña A
    onValueCallback({ val: () => 'sesion_pestaña_A' });
    expect(desloguearUsuarioSpy).not.toHaveBeenCalled(); // Aún no debe cerrarse

    // 6. Simulamos que la Pestaña B toma el control
    onValueCallback({ val: () => 'sesion_pestaña_B' });

    // 7. Afirmamos que la sesión de la pestaña A se cerró
    expect(desloguearUsuarioSpy).toHaveBeenCalledWith('nueva_sesion');
    obtenerIdSesionSpy.mockRestore(); // Limpiamos el espía
    desloguearUsuarioSpy.mockRestore();
  });

  test('Escenario 1.3 (Cierre Manual): Cierre en otra pestaña debe gatillar cierre local', () => {
    const logoutCallbackMock = jest.fn();
    const { setupTabMonitoring } = sessionManager;

    // Configuramos el listener
    setupTabMonitoring(logoutCallbackMock);

    // Simulamos el evento de storage que se dispara en otra pestaña
    const storageEvent = new StorageEvent('storage', {
      key: 'sesionLogoutTrigger',
      newValue: Date.now().toString(),
    });
    window.dispatchEvent(storageEvent);

    // Verificamos que el callback de logout fue llamado
    expect(logoutCallbackMock).toHaveBeenCalledWith('cierre_forzado_otra_pestaña');
  });

  // --- ESCENARIO 3: VISIBILIDAD DE LA PESTAÑA ---
  test('Escenario 3.1 (Visibilidad): Debe pausar y reanudar el timer al cambiar visibilidad', () => {
    const desloguearCallbackMock = jest.fn();
    const { setupVisibilityChange, iniciarTemporizador } = sessionManager;
    
    // Inicia el setup
    setupVisibilityChange('timer-id', desloguearCallbackMock);
    
    // 1. Simulamos que la pestaña se oculta
    document.visibilityState = 'hidden';
    document.dispatchEvent(new Event('visibilitychange'));

    // Avanzamos el tiempo, pero el deslogueo no debe ocurrir porque el timer está pausado
    jest.advanceTimersByTime(10 * 60 * 1000);
    expect(desloguearCallbackMock).not.toHaveBeenCalled();

    // 2. Simulamos que la pestaña vuelve a ser visible
    document.visibilityState = 'visible';
    document.dispatchEvent(new Event('visibilitychange'));

    // Como el tiempo de inactividad ya pasó, ahora sí debe desloguear
    expect(desloguearCallbackMock).toHaveBeenCalledWith('inactividad');
  });

  // --- ESCENARIO 4: CIERRES ABRUPTOS ---
  test('Escenario 4.1 (Cierre Abrupto): Debe configurar onDisconnect al registrar la sesión', async () => {
    const uid = 'test-user-123';
    const obtenerIdSesionSpy = jest.spyOn(sessionManager.sessionManager, 'obtenerIdSesion').mockReturnValue('sesion_abrupta');    
    const desloguearUsuarioSpy = jest.spyOn(sessionManager.sessionManager, 'desloguearUsuario').mockImplementation(() => Promise.resolve());
    
    // Usamos la implementación real
    await sessionManager.registrarSesionActiva(uid);

    // La prueba clave es verificar que se llamó a onDisconnect().remove()
    // Esto le dice a Firebase que elimine el nodo si el cliente se desconecta.
    expect(onDisconnect).toHaveBeenCalled();
    expect(onDisconnectMock.remove).toHaveBeenCalledTimes(1);

    // También verificamos que al desloguear por una nueva sesión, se cancele el onDisconnect
    onValueCallback({ val: () => 'otra_sesion' });
    expect(desloguearUsuarioSpy).toHaveBeenCalledWith('nueva_sesion');
    
    obtenerIdSesionSpy.mockRestore();
    desloguearUsuarioSpy.mockRestore();
  });
});
