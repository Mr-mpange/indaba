import fs from 'node:fs';

const openapi = JSON.parse(fs.readFileSync('docs/openapi.json', 'utf8'));
const collection = JSON.parse(fs.readFileSync('docs/postman/mtc-global-backend.postman_collection.json', 'utf8'));

const expected = new Set();
for (const [path, methods] of Object.entries(openapi.paths ?? {})) {
  for (const method of Object.keys(methods)) {
    if (/^(get|post|put|patch|delete|options|head)$/i.test(method)) expected.add(`${method.toUpperCase()} ${path.replace(/^\/api\/v1/, '').replace(/\{([^}]+)\}/g, '{{$1}}')}`);
  }
}
function walk(items, output = []) {
  for (const item of items ?? []) {
    if (item.request?.method && item.name?.startsWith(`${item.request.method} `)) output.push(item.name);
    walk(item.item, output);
  }
  return output;
}
const generated = collection.item?.find(item => item.name === 'Generated OpenAPI route coverage');
const actual = new Set(walk(generated?.item));
const missing = [...expected].filter(route => !actual.has(route)).sort();
if (missing.length) {
  console.error(`Missing ${missing.length} generated Postman routes:`);
  console.error(missing.join('\n'));
  process.exit(1);
}
console.log(`Verified ${expected.size} OpenAPI routes are represented in the generated Postman folder.`);
