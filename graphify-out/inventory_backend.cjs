// Static inventory only: no imports of application modules, .env, or database clients.
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const root = path.resolve(__dirname, '..');
const ts = require(require.resolve('typescript', { paths: [path.join(root, 'apps/api')] }));
const files = [];
function walk(dir) { for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
  if (entry.isDirectory() && !['generated','node_modules','dist'].includes(entry.name)) walk(path.join(dir, entry.name));
  else if (entry.isFile() && entry.name.endsWith('.ts') && !/\.(spec|test|d)\.ts$/.test(entry.name)) files.push(path.join(dir, entry.name));
} }
walk(path.join(root, 'apps/api/src'));
const relative = file => path.relative(root, file).replaceAll('\\', '/');
const classes = new Map(), controllers = [], moduleDefinitions = [], workers = [];
const decorators = node => ts.canHaveDecorators(node) ? ts.getDecorators(node) ?? [] : [];
const call = decorator => decorator && ts.isCallExpression(decorator.expression) ? decorator.expression : undefined;
const name = decorator => call(decorator)?.expression.getText() ?? decorator.expression.getText();
const source = (sf, node) => ({ source_file: relative(sf.fileName), source_location: `L${sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1}` });
function literals(node) {
  if (!node) return [];
  if (ts.isStringLiteralLike(node)) return [node.text];
  if (ts.isArrayLiteralExpression(node)) return node.elements.flatMap(literals);
  return [node.getText()];
}
function identifiers(node) {
  const result = [];
  function visit(item) { if (ts.isIdentifier(item)) result.push(item.text); ts.forEachChild(item, visit); }
  if (node) visit(node); return [...new Set(result)];
}
for (const file of files) {
  const sf = ts.createSourceFile(file, fs.readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true);
  for (const cls of sf.statements.filter(ts.isClassDeclaration)) {
    if (!cls.name) continue;
    const symbol = cls.name.text, decs = decorators(cls);
    classes.set(symbol, { symbol, ...source(sf, cls) });
    const module = decs.find(d => name(d) === 'Module');
    if (module) {
      const arg = call(module)?.arguments[0], metadata = {};
      if (arg && ts.isObjectLiteralExpression(arg)) for (const prop of arg.properties) if (ts.isPropertyAssignment(prop)) metadata[prop.name.getText()] = identifiers(prop.initializer);
      moduleDefinitions.push({ name: symbol, imports: metadata.imports ?? [], controllers: metadata.controllers ?? [], providers: metadata.providers ?? [], ...source(sf, cls) });
    }
    const ctrl = decs.find(d => name(d) === 'Controller');
    const constructor = cls.members.find(ts.isConstructorDeclaration), dependencies = {};
    if (constructor) for (const param of constructor.parameters) if (param.type) dependencies[param.name.getText()] = param.type.getText();
    if (ctrl) {
      const bases = call(ctrl)?.arguments.length ? literals(call(ctrl).arguments[0]) : [''];
      const classRoles = call(decs.find(d => name(d) === 'Roles'))?.arguments.flatMap(literals) ?? [];
      const endpoints = [];
      for (const member of cls.members.filter(ts.isMethodDeclaration)) {
        const methodDecorators = decorators(member);
        const verb = methodDecorators.find(d => ['Get','Post','Put','Patch','Delete','Head','Options','All'].includes(name(d)));
        if (!verb) continue;
        const parts = call(verb)?.arguments.length ? literals(call(verb).arguments[0]) : [''];
        const roleDecorator = methodDecorators.find(d => name(d) === 'Roles');
        const roles = roleDecorator ? call(roleDecorator).arguments.flatMap(literals) : classRoles;
        const calls = [];
        function visit(node) {
          if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)) {
            const receiver = node.expression.expression;
            if (ts.isPropertyAccessExpression(receiver) && receiver.expression.kind === ts.SyntaxKind.ThisKeyword) {
              const field = receiver.name.text;
              calls.push({ service: dependencies[field] ?? field, method: node.expression.name.text, ...source(sf, node) });
            }
          }
          ts.forEachChild(node, visit);
        }
        if (member.body) visit(member.body);
        const dto = member.parameters.map(p => ({ name: p.name.getText(), type: p.type?.getText() ?? 'unknown', bindings: decorators(p).map(name) })).filter(p => p.bindings.length);
        for (const base of bases) for (const part of parts) endpoints.push({ method: name(verb).toUpperCase(),
          path: '/api/' + [base, part].filter(Boolean).join('/').replace(/\/{2,}/g, '/'), handler: member.name.getText(),
          controller: symbol, roles, is_public: [...decs, ...methodDecorators].some(d => name(d) === 'Public'),
          decorators: methodDecorators.map(name), service_calls: calls, parameters: dto, ...source(sf, member) });
      }
      controllers.push({ name: symbol, dependencies, endpoints, ...source(sf, cls) });
    }
    for (const member of cls.members.filter(ts.isMethodDeclaration)) if (['onModuleInit','startWorker'].includes(member.name.getText())) {
      workers.push({ class: symbol, method: member.name.getText(), ...source(sf, member) });
    }
  }
}
const modules = new Map(moduleDefinitions.map(m => [m.name, m])), reachable = new Set();
function visitModule(symbol) { if (reachable.has(symbol) || !modules.has(symbol)) return; reachable.add(symbol); for (const dep of modules.get(symbol).imports) visitModule(dep); }
visitModule('AppModule');
const registeredControllers = new Set([...reachable].flatMap(symbol => modules.get(symbol).controllers));
for (const controller of controllers) controller.registered = registeredControllers.has(controller.name);
const schemaFile = path.join(root, 'apps/api/prisma/schema.prisma'), schema = fs.readFileSync(schemaFile, 'utf8');
const models = [...schema.matchAll(/^model\s+(\w+)\s*\{([\s\S]*?)^\}/gm)].map(match => {
  const body = match[2], startLine = schema.slice(0, match.index).split('\n').length;
  return { model: match[1], table: body.match(/@@map\("([^"]+)"\)/)?.[1] ?? match[1], schema: body.match(/@@schema\("([^"]+)"\)/)?.[1] ?? 'public',
    source_file: relative(schemaFile), source_location: `L${startLine}`, body, startLine };
});
const knownModels = new Set(models.map(m => m.model)), relations = [];
for (const model of models) model.body.split('\n').forEach((line, i) => {
  const match = line.match(/^\s*(\w+)\s+(\w+)(?:\[\]|\?)?\s+.*@relation\([^\n]*fields:\s*\[([^\]]+)\][^\n]*references:\s*\[([^\]]+)\]/);
  if (match && knownModels.has(match[2])) relations.push({ from: model.model, to: match[2], relation_field: match[1], fields: match[3].split(',').map(s => s.trim()),
    references: match[4].split(',').map(s => s.trim()), confidence: 'EXTRACTED', source_file: model.source_file, source_location: `L${model.startLine + i}` });
});
const sqlDefinitions = [];
for (const filename of fs.readdirSync(path.join(root, 'supabase/migrations')).filter(f => f.endsWith('.sql')).sort()) {
  const file = path.join(root, 'supabase/migrations', filename), sql = fs.readFileSync(file, 'utf8');
  const pattern = /\bCREATE\s+(?:OR\s+REPLACE\s+)?(?:FUNCTION|PROCEDURE)\s+([\w".]+)\s*\(/gi;
  for (const match of sql.matchAll(pattern)) sqlDefinitions.push({ symbol: match[1], migration: filename, source_file: relative(file),
    source_location: `L${sql.slice(0, match.index).split('\n').length}`, confidence: 'EXTRACTED', lifecycle: 'declaration in migration history; not proof of live catalog' });
}
const result = { scope: 'Backend + Database static source', head: execFileSync('git', ['rev-parse','HEAD'], { cwd: root, encoding: 'utf8' }).trim(),
  files_parsed: files.map(relative), reachable_modules: [...reachable].map(n => modules.get(n)), unregistered_modules: moduleDefinitions.filter(m => !reachable.has(m.name)),
  controllers, endpoints: controllers.filter(c => c.registered).flatMap(c => c.endpoints), workers,
  models: models.map(({ body, startLine, ...m }) => m), relations, sql_definitions: sqlDefinitions };
fs.writeFileSync(path.join(__dirname, 'backend-inventory.json'), JSON.stringify(result, null, 2));
console.log(JSON.stringify({ files: files.length, reachableModules: reachable.size, registeredControllers: controllers.filter(c => c.registered).length,
  endpoints: result.endpoints.length, unregisteredControllers: controllers.filter(c => !c.registered).map(c => c.name), prismaModels: models.length, prismaRelations: relations.length, sqlDeclarations: sqlDefinitions.length }));
