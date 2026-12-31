// A stand-in for an AI site: signs the visitor in on the first visit and reports whether later
// visits still carry the login. Usage: node login-server.js <log file>
const fs = require('fs');
let visits = 0;
require('http').createServer((req, res) => {
  if (req.url !== '/') return res.writeHead(404).end();
  const cookie = req.headers.cookie || '';
  const line = `visit ${++visits}: login=${cookie.includes('login=ok') ? 'yes' : 'no'} latest=${cookie.includes(`visit=${visits - 1}`) ? 'yes' : 'no'}`;
  fs.appendFileSync(process.argv[2], line + '\n');
  res.setHeader('Set-Cookie', ['login=ok', `visit=${visits}`].map((c) => `${c}; Max-Age=31536000; Path=/`));
  res.setHeader('Content-Type', 'text/html');
  res.end('<h1>Signed in</h1>');
}).listen(8099, '127.0.0.1');
