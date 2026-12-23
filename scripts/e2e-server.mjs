import { rmSync } from 'node:fs';
import path from 'node:path';

// Cada corrida E2E arranca con una base limpia para que los specs sean
// repetibles (el primer spec valida el estado vacío del tracker).
rmSync(path.resolve('.e2e-data'), { recursive: true, force: true });
await import('../bin/cv-tool.js');
