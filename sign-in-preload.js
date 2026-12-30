// Runs in every service page. On Google's sign-in hosts, make navigator.userAgent match the
// user agent main.js sends in the request header; everywhere else it does nothing.
const { contextBridge } = require('electron');
const read = (name) => process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3) || '';
if (read('google-hosts').split(',').includes(location.hostname)) {
  contextBridge.executeInMainWorld({
    func: (ua) => {
      const define = (key, value) => Object.defineProperty(Navigator.prototype, key, { get: () => value, configurable: true, enumerable: true });
      define('userAgent', ua);
      define('appVersion', ua.replace(/^Mozilla\//, ''));
    },
    args: [decodeURIComponent(read('native-ua'))]
  });
}
