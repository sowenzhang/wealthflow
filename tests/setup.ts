import 'fake-indexeddb/auto';
import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/react';
import { afterEach } from 'vitest';

const storedValues = new Map<string, string>();
const testLocalStorage: Storage = {
  get length() { return storedValues.size; },
  clear: () => storedValues.clear(),
  getItem: (key) => storedValues.get(String(key)) ?? null,
  key: (index) => [...storedValues.keys()][index] ?? null,
  removeItem: (key) => { storedValues.delete(String(key)); },
  setItem: (key, value) => { storedValues.set(String(key), String(value)); },
};

Object.defineProperty(window, 'localStorage', { configurable: true, value: testLocalStorage });
Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: testLocalStorage });

afterEach(() => {
  cleanup();
  testLocalStorage.clear();
});
Object.defineProperty(window, 'scrollTo', { configurable: true, value: () => {} });
