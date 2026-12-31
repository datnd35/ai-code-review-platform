// Generate the small, local SVG sprite from the Lucide distribution.
const fs = require('node:fs');
const path = require('node:path');
const names = [
  'search', 'git-pull-request', 'shield', 'workflow', 'brain', 'book', 'analytics', 'settings',
  'repository', 'history', 'list', 'flag', 'more', 'coins', 'boxes', 'plug', 'menu', 'panel',
  'panel-close', 'chevron-down', 'chevron-right', 'chevron-left', 'arrow-up-right', 'arrow-right',
  'arrow-left', 'refresh', 'close', 'play', 'filter', 'check', 'sparkles', 'edit', 'upload',
  'mail', 'circle', 'circle-dot', 'circle-dashed', 'delta', 'hexagon', 'list-filter', 'file',
  'database', 'terminal', 'cpu', 'arrow-down', 'square', 'minus', 'branch', 'copy', 'plus',
  'trash', 'eye', 'external', 'clock'
];
const aliases = {
  book: 'book-open', analytics: 'chart-no-axes-combined', repository: 'folder-git-2',
  more: 'ellipsis', panel: 'panel-left', 'panel-close': 'panel-left-close',
  refresh: 'refresh-cw', close: 'x', filter: 'sliders-horizontal', edit: 'pencil',
  external: 'external-link', delta: 'triangle', file: 'file-text', branch: 'git-branch', trash: 'trash-2',
};
const iconDir = path.join(path.dirname(require.resolve('lucide-static/package.json')), 'icons');
const symbols = names.map(name => {
  const svg = fs.readFileSync(path.join(iconDir, (aliases[name] || name) + '.svg'), 'utf8');
  const body = svg.match(/<svg\b[^>]*>([\s\S]*?)<\/svg>/)?.[1];
  if (!body) throw new Error('Invalid Lucide icon: ' + name);
  return `<symbol id="${name}" viewBox="0 0 24 24">${body}</symbol>`;
});
const out = path.join(__dirname, '../src/assets/icons');
fs.mkdirSync(out, { recursive: true });
fs.writeFileSync(path.join(out, 'lucide.svg'), '<svg xmlns="http://www.w3.org/2000/svg"><!-- Lucide icons, ISC license -->\n' + symbols.join('\n') + '\n</svg>\n');
fs.copyFileSync(path.join(iconDir, '../LICENSE'), path.join(out, 'LUCIDE-LICENSE'));
