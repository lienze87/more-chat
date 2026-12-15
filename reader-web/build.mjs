import {build} from 'vite';
import solid from 'vite-plugin-solid';
import {writeFileSync} from 'node:fs';
import {join} from 'node:path';

const root = import.meta.dirname;
await build({
  root,
  configFile: false,
  publicDir: false,
  plugins: [
    solid(),
    {
      name: 'reader-html',
      enforce: 'post',
      generateBundle(_, bundle) {
        const files = Object.values(bundle);
        const script = files.find(file => file.type === 'chunk');
        const style = files.find(file => file.fileName.endsWith('.css'));
        if (!script || !style || files.length !== 2)
          throw new Error('阅读器需要恰好一个脚本和一个样式表');
        const html = `<!doctype html><html><head>
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data: https://arxiv.org/html/; script-src 'unsafe-inline'; style-src 'unsafe-inline'">
<style>${style.source}</style></head><body><main></main>
<script type="application/json" id="reader-data">__READER_DATA__</script>
<script>${script.code.replace(/<\/script/gi, '<\\/script')}</script></body></html>`;
        writeFileSync(
          join(root, 'compiled.js'),
          'export default ' + JSON.stringify(html) + ';\n',
        );
      },
    },
  ],
  build: {
    write: false,
    target: 'es2020',
    watch: process.argv.includes('--watch') ? {} : null,
    lib: {entry: join(root, 'src/main.tsx'), name: 'Reader', formats: ['iife']},
  },
});
