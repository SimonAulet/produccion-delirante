import { mkdir, readFile, writeFile } from 'node:fs/promises';

const sources = new URL('./src/', import.meta.url);
const [template, css, model, app, logo] = await Promise.all([
  ...['index.html', 'style.css', 'model.mjs', 'app.mjs'].map(
    file => readFile(new URL(file, sources), 'utf8'),
  ),
  readFile(new URL('./logo.png', import.meta.url)),
]);

const stylesheetTag = '<link rel="stylesheet" href="style.css">';
const scriptTag = '<script type="module" src="app.mjs"></script>';
const modelImport = /^import \{[^\n]+\} from '\.\/model\.mjs';/;
const logoSource = 'src="../logo.png"';

if (!template.includes(stylesheetTag) || !template.includes(scriptTag) || !template.includes(logoSource) || !modelImport.test(app)) {
  throw new Error('Cambió la estructura de src. Actualizá build-local.mjs antes de regenerar.');
}

const script = [model.replace(/^export (?=function )/gm, '').trim(), app.replace(modelImport, '').trim()].join('\n\n');
if (/<\/script/i.test(script) || /<\/style/i.test(css)) {
  throw new Error('El código contiene un cierre HTML que impide incrustarlo directamente.');
}

const page = template
  .replace(logoSource, () => `src="data:image/png;base64,${logo.toString('base64')}"`)
  .replace(stylesheetTag, () => `<style>\n${css.trim()}\n</style>`)
  .replace(scriptTag, () => `<script type="module">\n${script}\n</script>`);

const output = new URL('./dist/client/', import.meta.url);
await mkdir(output, {recursive: true});
await writeFile(new URL('index.html', output), page);
console.log('Generado dist/client/index.html para el servidor local.');
