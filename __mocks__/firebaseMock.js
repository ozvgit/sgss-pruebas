// __mocks__/firebaseMock.js

// Simulamos y exportamos todas las funciones de Firebase que tu app utiliza.
// Jest usará este archivo cada vez que vea un import desde una URL de Firebase.

export const signOut = jest.fn();
export const getAuth = jest.fn();

export const getDatabase = jest.fn();
export const ref = jest.fn();
export const remove = jest.fn();
export const onValue = jest.fn();
export const set = jest.fn();
export const onDisconnect = jest.fn(() => ({
  remove: jest.fn(),
  cancel: jest.fn(),
}));

export const getFunctions = jest.fn(() => ({}));
export const httpsCallable = jest.fn();
