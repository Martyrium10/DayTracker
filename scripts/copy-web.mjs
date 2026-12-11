// Kopiert die Web-App (index.html, css, js, fonts) nach www/. Capacitor packt
// www/ in die Android-App. www/ wird nicht ins Repo eingecheckt.
import { cpSync, rmSync, mkdirSync } from 'node:fs';

const TEILE = ['index.html', 'css', 'js', 'fonts'];

rmSync('www', { recursive: true, force: true });
mkdirSync('www');
for (const teil of TEILE) cpSync(teil, `www/${teil}`, { recursive: true });
console.log('Web-App nach www/ kopiert:', TEILE.join(', '));
