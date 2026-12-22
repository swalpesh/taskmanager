import '@testing-library/jest-dom/vitest';
import { afterEach } from 'vitest';
import { cleanup } from '@testing-library/react';

// Vitest does not enable globals, so unmount rendered components after each test by hand.
afterEach(() => {
  cleanup();
});