// jest.config.js
export default {
  // Indica a Jest que transforme los archivos usando Babel
  transform: {
    '^.+\\.js$': 'babel-jest',
  },
  // Resuelve el problema de las importaciones de URL
  moduleNameMapper: {
    // Mapea cualquier importación que sea una URL a un mock genérico
    '^https://.*\\.js$': '<rootDir>/__mocks__/firebaseMock.js',
  },
  // Entorno de navegador simulado (DOM)
  testEnvironment: 'jest-environment-jsdom',
};