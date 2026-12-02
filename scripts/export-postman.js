const fs = require('node:fs');

const openapi = JSON.parse(fs.readFileSync('docs/openapi.json', 'utf8'));
const curatedPath = 'docs/postman/mtc-global-backend.postman_collection.json';
const curated = JSON.parse(fs.readFileSync(curatedPath, 'utf8'));
const methods = new Set(['get', 'post', 'put', 'patch', 'delete']);
const curatedItems = curated.item?.length === 2 && curated.item[0]?.name === 'Curated business workflows' ? curated.item[0].item : (curated.item ?? []);

function resolveSchema(schema = {}) { return schema.$ref ? openapi.components?.schemas?.[schema.$ref.split('/').pop()] ?? {} : schema; }
function exampleForSchema(input = {}) {
  const schema = resolveSchema(input);
  if (schema.example !== undefined) return schema.example;
  if (schema.type === 'array') return [];
  if (schema.type === 'integer' || schema.type === 'number') return 0;
  if (schema.type === 'boolean') return false;
  if (schema.type === 'object' || schema.properties) {
    return Object.fromEntries(Object.entries(schema.properties ?? {}).map(([key, value]) => [key, exampleForSchema(value)]));
  }
  return '';
}

function requestFor(path, method, operation) {
  const parameters = operation.parameters ?? [];
  const query = parameters.filter(item => item.in === 'query').map(item => `${item.name}={{${item.name}}}`);
  const normalizedPath = path.replace(/^\/api\/v1/, '').replace(/\{([^}]+)\}/g, '{{$1}}');
  const url = `{{baseUrl}}${normalizedPath}${query.length ? `?${query.join('&')}` : ''}`;
  const headers = [];
  if (!/\/auth\/(register|login|refresh)$/.test(path) && !path.includes('/health')) headers.push({ key: 'Authorization', value: 'Bearer {{accessToken}}' });
  let body;
  const content = operation.requestBody?.content?.['application/json'];
  if (content) {
    headers.push({ key: 'Content-Type', value: 'application/json' });
    body = { mode: 'raw', raw: JSON.stringify(exampleForSchema(content.schema), null, 2), options: { raw: { language: 'json' } } };
  }
  return { name: `${method.toUpperCase()} ${normalizedPath}`, request: { method: method.toUpperCase(), header: headers, ...(body ? { body } : {}), url } };
}

const generated = [];
for (const [path, pathItem] of Object.entries(openapi.paths)) {
  for (const [method, operation] of Object.entries(pathItem)) {
    if (methods.has(method)) generated.push(requestFor(path, method, operation));
  }
}

const output = {
  ...curated,
  info: { ...curated.info, name: 'MTC Global Backend Acceptance (complete route coverage)' },
  item: [
    { name: 'Curated business workflows', item: curatedItems },
    { name: 'Generated OpenAPI route coverage', description: 'Generated from docs/openapi.json. Replace placeholder variables and request bodies with scenario data before execution.', item: generated },
  ],
};
fs.writeFileSync(curatedPath, `${JSON.stringify(output, null, 2)}\n`);
console.log(`Generated ${generated.length} OpenAPI route requests in ${curatedPath}`);
