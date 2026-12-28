'use strict';
/*
  Builds the Vercel Build Output for the PharmaCare demo.

  Vercel's zero-config builder treats this project as a single Node server and picks a
  handler of its own (it picked app.js, which is not a handler). So the output is written
  here explicitly: one Node function that runs the unchanged app, with public/ next to it,
  and every request routed to that function — the same shape the app has on a normal host.
*/
const fs = require('node:fs');
const path = require('node:path');

const root = __dirname;
const out = path.join(root, '.vercel', 'output');
const fn = path.join(out, 'functions', 'index.func');

fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(fn, { recursive: true });
fs.mkdirSync(path.join(out, 'static'), { recursive: true }); // nothing static: the app serves its own files

for (const file of ['app.js', 'db.js', 'seed.js']) {
  fs.copyFileSync(path.join(root, file), path.join(fn, file));
}
fs.mkdirSync(path.join(fn, 'api'), { recursive: true });
fs.copyFileSync(path.join(root, 'api', 'index.js'), path.join(fn, 'api', 'index.js'));
fs.cpSync(path.join(root, 'public'), path.join(fn, 'public'), { recursive: true });
fs.writeFileSync(
  path.join(fn, 'package.json'),
  JSON.stringify({ name: 'pharmacare-demo', private: true, type: 'commonjs' }, null, 2) + '\n',
);

fs.writeFileSync(
  path.join(fn, '.vc-config.json'),
  JSON.stringify(
    {
      runtime: 'nodejs22.x',
      handler: 'api/index.js',
      launcherType: 'Nodejs',
      shouldAddHelpers: true,
      maxDuration: 30,
    },
    null,
    2,
  ) + '\n',
);

fs.writeFileSync(
  path.join(out, 'config.json'),
  JSON.stringify(
    {
      version: 3,
      routes: [
        {
          src: '^/([^?]*)(?:\\?(.*))?$',
          dest: '/index?__path=/$1&$2',
          headers: { 'x-original-path': '/$1' },
        },
      ],
    },
    null,
    2,
  ) + '\n',
);

console.log('Vercel output written to .vercel/output');
