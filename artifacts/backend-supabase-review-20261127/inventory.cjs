const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const ts = require('../../apps/api/node_modules/typescript');

const root = path.resolve(__dirname, '../..');
const tracked = (...scopes) => execFileSync('git', ['--no-pager', 'ls-files', '-z', '--', ...scopes], { cwd: root })
  .toString('utf8').split('\0').filter(Boolean);
const read = name => fs.readFileSync(path.join(root, name), 'utf8');
const sourceFiles = tracked('apps/api/src').filter(name => name.endsWith('.ts') && !/\.(spec|test)\.ts$/.test(name));
const modules = new Map();
const controllers = [];
const sqlCalls = [];

function decorators(node) {
  return (ts.getDecorators(node) ?? []).map(item => item.expression).map(expression => {
    const call = ts.isCallExpression(expression);
    return { name: (call ? expression.expression : expression).getText(), args: call ? [...expression.arguments] : [] };
  });
}

function literalPaths(expression) {
  if (!expression) return [''];
  if (ts.isStringLiteralLike(expression)) return [expression.text];
  if (ts.isArrayLiteralExpression(expression)) return expression.elements.flatMap(literalPaths);
  throw new Error(`Unresolved route path: ${expression.getText()}`);
}

const methods = new Set(['Get', 'Post', 'Put', 'Delete', 'Patch', 'Head', 'Options', 'All']);
for (const file of sourceFiles) {
  const source = ts.createSourceFile(file, read(file), ts.ScriptTarget.Latest, true);
  function collectSqlCalls(node) {
    if (ts.isTaggedTemplateExpression(node) && /\.\$(query|execute)Raw$/.test(node.tag.getText())) {
      const sql = node.template.getText();
      for (const match of sql.matchAll(/\b(public|tnm_private)\.([a-z_][a-z0-9_]*)\s*\(/gi)) {
        if (/\binto\s*$/i.test(sql.slice(Math.max(0, match.index - 20), match.index))) continue;
        sqlCalls.push({ name: `${match[1]}.${match[2]}`.toLowerCase(), file,
          line: source.getLineAndCharacterOfPosition(node.template.getStart() + match.index).line + 1 });
      }
    }
    ts.forEachChild(node, collectSqlCalls);
  }
  collectSqlCalls(source);
  for (const node of source.statements) {
    if (!ts.isClassDeclaration(node) || !node.name) continue;
    const name = node.name.text;
    const entries = decorators(node);
    const moduleConfig = entries.find(entry => entry.name === 'Module')?.args[0];
    if (moduleConfig && ts.isObjectLiteralExpression(moduleConfig)) {
      const list = key => moduleConfig.properties.find(prop => prop.name?.getText() === key)?.initializer?.elements ?? [];
      modules.set(name, { imports: list('imports').filter(ts.isIdentifier).map(item => item.text),
        controllers: list('controllers').map(item => item.getText()) });
    }
    const controller = entries.find(entry => entry.name === 'Controller');
    if (!controller) continue;
    const routes = [];
    for (const member of node.members.filter(ts.isMethodDeclaration)) {
      const memberDecorators = decorators(member);
      for (const method of memberDecorators.filter(entry => methods.has(entry.name))) {
        for (const prefix of literalPaths(controller.args[0])) {
          for (const suffix of literalPaths(method.args[0])) {
            const route = '/'+['api', prefix, suffix].map(part => part.replace(/^\/+|\/+$/g, '')).filter(Boolean).join('/');
            routes.push({ method: method.name.toUpperCase(), path: route, handler: member.name.getText(),
              decorators: [...entries.filter(entry => entry.name !== 'Controller'), ...memberDecorators.filter(entry => entry !== method)]
                .map(entry => `${entry.name}(${entry.args.map(arg => arg.getText()).join(', ')})`).join(' '),
              file, line: source.getLineAndCharacterOfPosition(member.getStart()).line + 1 });
          }
        }
      }
    }
    controllers.push({ name, file, routes });
  }
}

const reachable = new Set();
function visit(name) {
  if (reachable.has(name) || !modules.has(name)) return;
  reachable.add(name);
  modules.get(name).imports.forEach(visit);
}
visit('AppModule');
const rows = controllers.flatMap(controller => {
  const owners = [...reachable].filter(name => modules.get(name).controllers.includes(controller.name));
  return controller.routes.map(route => ({ ...route, controller: controller.name, module: owners.join(', '), registered: owners.length > 0 }));
}).sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line);

const staging = JSON.parse(fs.readFileSync(path.join(__dirname, 'staging-catalog.json'), 'utf8'));
const local = tracked('supabase/migrations').map(file => path.basename(file).match(/^(\d+)_.*\.sql$/)?.[1]).filter(Boolean);
const remote = staging.migrationsAndStorage.versions;
const comparison = { local: local.length, staging: remote.length,
  onlyLocal: local.filter(id => !remote.includes(id)), onlyStaging: remote.filter(id => !local.includes(id)) };
const columns = ['registered', 'module', 'method', 'path', 'controller', 'handler', 'file', 'line', 'decorators'];
const tsv = [columns.join('\t'), ...rows.map(route => columns.map(key => String(route[key]).replace(/\s+/g, ' ')).join('\t'))];
fs.writeFileSync(path.join(__dirname, 'api-routes.tsv'), `${tsv.join('\n')}\n`);
const functions = JSON.parse(fs.readFileSync(path.join(__dirname, 'staging-functions.json'), 'utf8'));
const sqlRows = sqlCalls.map(call => [call.name, ...(functions[call.name] ?? [0, 0]), call.file, call.line].join('\t'));
fs.writeFileSync(path.join(__dirname, 'api-sql-functions.tsv'), ['name\tstaging_overloads\tbackend_exec_overloads\tfile\tline', ...sqlRows, ''].join('\n'));
const names = [...new Set(sqlCalls.map(call => call.name))];
const summary = { registeredRoutes: rows.filter(route => route.registered).length,
  unregisteredRoutes: rows.filter(route => !route.registered).length,
  modules: [...reachable], migrationVersions: comparison,
  namedSqlFunctions: { names: names.length, callSites: sqlCalls.length,
    missingFromStaging: names.filter(name => !functions[name]),
    withoutExecutableOverload: names.filter(name => functions[name] && functions[name][1] === 0) } };
fs.writeFileSync(path.join(__dirname, 'inventory-summary.json'), JSON.stringify(summary, null, 2) + '\n');
console.log(JSON.stringify(summary, null, 2));
