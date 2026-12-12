import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openApiSpec } from '../src/config/openapi.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const outputPath = resolve(__dirname, '../docs/openapi.json');

async function main(): Promise<void> {
  await mkdir(dirname(outputPath), { recursive: true });
  await writeFile(outputPath, `${JSON.stringify(openApiSpec, null, 2)}\n`, 'utf8');
  console.log(`Spécification OpenAPI exportée vers ${outputPath}`);
}

main().catch((error: unknown) => {
  console.error('Échec de l’export OpenAPI :', error);
  process.exit(1);
});
