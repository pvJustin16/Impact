// Runs demo/demo.js outside a browser. Reads steps from stdin, prints one answer per step.
import { readFileSync } from 'node:fs';
import { runInThisContext } from 'node:vm';

globalThis.window = globalThis;
globalThis.addEventListener = () => {};
runInThisContext(readFileSync(new URL('../demo/demo.js', import.meta.url), 'utf8'));
await window.impactFill(JSON.parse(readFileSync(new URL('../sample_data.json', import.meta.url), 'utf8')));

const answers = [];
for (const [method, path, data] of JSON.parse(readFileSync(0, 'utf8'))) {
  try { answers.push(await window.impactServer(method, path, data)); } catch (error) { answers.push({ error: error.message }); }
}
console.log(JSON.stringify(answers));
