import { copyFileSync, existsSync, mkdirSync } from 'node:fs';
import { build, context } from 'esbuild';

const WATCH = process.argv.includes('-w');

if (!existsSync('./build/')) {
  mkdirSync('./build/');
}

copyFileSync('./src/index.html', './build/index.html');
copyFileSync('./src/theme-boot.js', './build/theme-boot.js');

const options = {
  entryPoints: ['./src/index.tsx'],
  outdir: './build',
  format: 'esm',
  minify: !WATCH,
  bundle: true,
  treeShaking: true,
  splitting: true,
  target: ['es2020'],
  jsx: 'automatic',
  mainFields: ['browser', 'module', 'main'],
  conditions: ['browser', 'import', 'default'],
  define: {
    'process.env.NODE_ENV': JSON.stringify(WATCH ? 'development' : 'production')
  },
  tsconfig: 'tsconfig.json'
};

try {
  if (WATCH) {
    const ctx = await context(options);
    await ctx.watch();
    console.log('Watching web sources...');
  } else {
    await build(options);
  }
} catch (err) {
  console.error(err);
  process.exit(1);
}
