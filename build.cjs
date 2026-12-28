// This app is plain HTML, CSS and JavaScript; building copies the editable source.
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const source = path.join(root, 'src');
const output = path.join(root, 'dist');
for (const name of ['index.html', 'app.js', 'analytics.js', 'styles.css', 'vendor/sql-wasm.wasm', 'vendor/sql-wasm.js', 'vendor/exceljs.min.js']) {
  if (!fs.statSync(path.join(source, name)).isFile()) throw new Error('Missing source: ' + name);
}
fs.rmSync(output, { recursive: true, force: true });
fs.cpSync(source, output, { recursive: true });
console.log('F-Flow is ready in dist/.');
