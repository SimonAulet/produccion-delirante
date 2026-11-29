import { readFile, writeFile } from 'node:fs/promises';

const sources = new URL('./src/', import.meta.url);
const [template, css, model, app, data, logo] = await Promise.all([
  ...['index.html', 'style.css', 'model.mjs', 'app.mjs', 'seed.json'].map(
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

const seed = JSON.stringify(JSON.parse(data)).replace(/</g, '\\u003c');
const standalone = template
  .replace(logoSource, () => `src="data:image/png;base64,${logo.toString('base64')}"`)
  .replace(stylesheetTag, () => `<style>\n${css.trim()}\n</style>`)
  .replace(scriptTag, () => `<script type="application/json" id="initial-data">${seed}</script>\n<script type="module">\n${script}\n</script>`);

await writeFile(new URL('./index.html', import.meta.url), standalone);
console.log('Generado index.html para abrir con doble clic.');
