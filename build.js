/* 把 src 下的 html/css/js 合并为单文件 泽国长卷.html */
const fs = require('fs');
const path = require('path');
const src = path.join(__dirname, 'src');
const html = fs.readFileSync(path.join(src, 'index.html'), 'utf8');
const css = fs.readFileSync(path.join(src, 'style.css'), 'utf8');
const sim = fs.readFileSync(path.join(src, 'sim.js'), 'utf8');
const ui = fs.readFileSync(path.join(src, 'ui.js'), 'utf8');
const out = html
  .replace('<link rel="stylesheet" href="style.css">', '<style>\n' + css + '\n</style>')
  .replace('<script src="sim.js"></script>', '<script>\n' + sim + '\n</script>')
  .replace('<script src="ui.js"></script>', '<script>\n' + ui + '\n</script>');
const dest = path.join(src, '..', '泽国长卷.html');
fs.writeFileSync(dest, out, 'utf8');
console.log('built', dest, (out.length / 1024).toFixed(1) + 'KB');
