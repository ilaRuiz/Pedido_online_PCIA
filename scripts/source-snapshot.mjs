// Read-only audit of the source folders. Never writes inside either source.
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const manifestPath = path.join(root, '.source-snapshot.json');
const excluded = new Set(['.git', '.agents', '.codex', 'node_modules', '.output', '.sync-staging', '.wrangler', '.tanstack', '.nitro', '.vinxi', 'dist', 'dist-ssr']);
const origins = [
  { source: 'C:\\Users\\Willian Ruiz\\Documents\\API_Vendas', destination: 'apps/api' },
  { source: 'C:\\Users\\Willian Ruiz\\Documents\\Delta Sales Hub', destination: 'apps/web' },
];

function scan(directory, relative = '') {
  return readdirSync(path.join(directory, relative), { withFileTypes: true })
    .sort((a, b) => a.name.localeCompare(b.name)).flatMap(entry => {
      if (excluded.has(entry.name) || entry.name.endsWith('.log')) return [];
      const name = path.join(relative, entry.name);
      if (entry.isSymbolicLink()) throw new Error(`Link inesperado na origem: ${name}`);
      if (entry.isDirectory()) return scan(directory, name);
      return [{ path: name.replaceAll('\\', '/'), sha256: createHash('sha256').update(readFileSync(path.join(directory, name))).digest('hex') }];
    });
}

if (process.argv[2] === 'copy') {
  if (existsSync(manifestPath)) throw new Error('Snapshot ja existe; a copia nao sera sobrescrita.');
  const projects = origins.map(origin => ({ ...origin, files: scan(origin.source) }));
  for (const project of projects) {
    for (const file of project.files) {
      const target = path.join(root, project.destination, file.path);
      if (existsSync(target)) throw new Error(`Destino ja existe: ${target}`);
      mkdirSync(path.dirname(target), { recursive: true });
      copyFileSync(path.join(project.source, file.path), target);
    }
  }
  writeFileSync(manifestPath, JSON.stringify({ createdAt: new Date().toISOString(), projects }, null, 2) + '\n');
  console.log(`Copiados ${projects.reduce((count, project) => count + project.files.length, 0)} arquivos, sem links para as origens.`);
} else if (process.argv[2] === 'verify') {
  const { projects } = JSON.parse(readFileSync(manifestPath, 'utf8'));
  let changed = false;
  for (const project of projects) {
    const current = scan(project.source);
    const matches = JSON.stringify(current) === JSON.stringify(project.files);
    changed ||= !matches;
    console.log(`${matches ? 'OK' : 'ALTERADO'}: ${project.source} (${current.length} arquivos)`);
  }
  process.exitCode = changed ? 1 : 0;
} else {
  throw new Error('Use copy ou verify. Logs, dependencias, caches e metadados de ferramentas nao fazem parte do snapshot.');
}
