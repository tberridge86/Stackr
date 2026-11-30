import { createHash } from 'node:crypto';
import { Buffer } from 'node:buffer';
import { existsSync } from 'node:fs';
import { readFile, writeFile } from 'node:fs/promises';
import { dirname, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build, version } from 'esbuild';

const project = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const parentRepository = resolve(project, '..');
// A standalone Site export carries only these reviewed native inputs under
// upstream/lib. Keep logical paths identical so the bundle/receipt stay exact.
const repository = existsSync(resolve(parentRepository, 'lib/collectorOcrSearch.ts'))
  ? parentRepository : resolve(project, 'upstream');
const entry = resolve(repository, 'lib/collectorOcrSearch.ts');
const output = resolve(project, 'src/recognition-core.js');
const receiptPath = resolve(project, 'src/recognition-source.json');
const sha256 = (value) => createHash('sha256').update(value).digest('hex');
const result = await build({
  absWorkingDir: repository,
  entryPoints: [entry],
  bundle: true,
  write: false,
  metafile: true,
  format: 'esm',
  platform: 'browser',
  target: 'es2022',
  charset: 'utf8',
  treeShaking: true,
  banner: { js: '/* eslint-disable no-var, no-unused-vars */\n// Generated from unchanged StackR recognition rules. Run scripts/build-recognition.mjs; do not edit.' },
  plugins: [{
    name: 'browser-catalogue-transport-only',
    setup(builder) {
      builder.onResolve({ filter: /^\.\/cardSearch$/ }, (args) => {
        if (resolve(args.importer) !== entry) throw new Error('Unexpected native transport import.');
        return { path: './catalogue-search.js', external: true };
      });
    },
  }],
});
const code = result.outputFiles[0].text;
const dependencies = Object.values(result.metafile.outputs).flatMap((item) => item.imports);
if (dependencies.some((item) => !item.external || item.path !== './catalogue-search.js')) {
  throw new Error('Recognition bundle gained an unreviewed runtime dependency.');
}
const sources = [];
for (const name of Object.keys(result.metafile.inputs).sort()) {
  const path = resolve(repository, name);
  if (!path.startsWith(resolve(repository, 'lib') + '/')) throw new Error('Unexpected recognition source.');
  const bytes = await readFile(path);
  sources.push({ path: relative(repository, path).replaceAll('\\', '/'), sha256: sha256(bytes), bytes: bytes.length });
}
const receipt = JSON.stringify({
  schemaVersion: 1,
  purpose: 'Reuse the ordinary StackR text-to-canonical-candidate rules without its native transport.',
  generator: 'collector-web/scripts/build-recognition.mjs',
  esbuildVersion: version,
  entry: 'lib/collectorOcrSearch.ts',
  transportAlias: { from: './cardSearch', to: './catalogue-search.js' },
  sources,
  output: { path: 'collector-web/src/recognition-core.js', sha256: sha256(code), bytes: Buffer.byteLength(code) },
  evidenceLimit: 'Shared matching rules do not establish native/browser OCR parity or recognition accuracy.',
}, null, 2) + '\n';
if (process.argv.includes('--check')) {
  const [savedCode, savedReceipt] = await Promise.all([readFile(output, 'utf8'), readFile(receiptPath, 'utf8')]);
  if (savedCode !== code || savedReceipt !== receipt) throw new Error('Recognition source hashes or generated bundle changed. Rebuild and review.');
  console.log(`Recognition bundle verified against ${sources.length} native source hashes.`);
} else {
  await writeFile(output, code);
  await writeFile(receiptPath, receipt);
  console.log(`Built recognition bundle from ${sources.length} native source files (${Buffer.byteLength(code)} bytes).`);
}
