// Runs every test. Arguments go to Electron, for example: npm test -- --no-sandbox
const { spawnSync } = require('child_process');
for (const t of ['session-file', 'wipe', 'transfer']) {
  if (spawnSync(process.execPath, [require.resolve('./' + t), ...process.argv.slice(2)], { stdio: 'inherit' }).status !== 0) process.exit(1);
}
