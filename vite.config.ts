import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import app from './package.json' with { type: 'json' };

// The app release is independent of the ruleset and save format versions.
const appVersion = 'v' + app.version.replace(/^(\d+\.\d+)\.0$/, '$1');
const revision = process.env.GITHUB_SHA?.match(/^[0-9a-f]{40}$/i)?.[0].slice(0, 8) ?? '';

export default defineConfig(({ command }) => ({
  base: command === 'build' ? '/military-chess-online/' : '/',
  define: {
    'import.meta.env.APP_VERSION': JSON.stringify(appVersion),
    'import.meta.env.APP_REVISION': JSON.stringify(revision),
  },
  plugins: [react()],
  test: { include: ['src/**/*.test.{ts,tsx}'], environment: 'node' },
}));
