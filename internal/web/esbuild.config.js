import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync } from 'fs';
import path from 'path';
import { build, context } from 'esbuild';
import sveltePlugin from 'esbuild-svelte';
import postcss from 'postcss';
import tailwindcss from '@tailwindcss/postcss';

const WATCH = process.argv.includes('-w');
const ignoredWarnings = new Set(['legacy_mode_deprecated', 'event_directive_deprecated', 'element_invalid_self_closing_tag']);

//make sure the directoy exists before stuff gets put into it
if (!existsSync('./build/')) {
  mkdirSync('./build/');
}

copyFileSync('./src/index.html', './build/index.html');

const contentFiles = readdirSync('./src', { recursive: true })
  .map((entry) => path.resolve('./src', entry.toString()))
  .filter((entry) => /\.(svelte|ts|html)$/.test(entry));

const tailwindPlugin = {
  name: 'tailwindcss',
  setup(build) {
    build.onLoad({ filter: /\.css$/ }, async (args) => {
      const source = readFileSync(args.path, 'utf8');
      const result = await postcss([tailwindcss({ base: process.cwd() })]).process(source, {
        from: args.path
      });
      return { contents: result.css, loader: 'css', watchFiles: contentFiles };
    });
  }
};

const options = {
  entryPoints: ['./src/index.ts'],
  outdir: './build',
  format: 'esm',
  minify: true,
  bundle: true,
  treeShaking: true,
  splitting: true,
  mainFields: ['svelte', 'browser', 'module', 'main'],
  conditions: ['svelte', 'browser'],
  plugins: [
    tailwindPlugin,
    sveltePlugin({
      compilerOptions: {
        dev: WATCH
      },
      filterWarnings: (warning) => !ignoredWarnings.has(warning.code) && !warning.code?.startsWith('a11y_')
    })
  ],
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
