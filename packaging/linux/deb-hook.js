// Adds our step to electron-builder's own Debian install script, so that script stays up to date.
const fs = require('fs');
const path = require('path');
const template = path.join(path.dirname(require.resolve('app-builder-lib/package.json')), 'templates/linux/after-install.tpl');
fs.writeFileSync(path.join(__dirname, 'after-install.tpl'), fs.readFileSync(template, 'utf8') + "\nsh '/opt/${sanitizedProductName}/resources/retire-appimage.sh'\n");
