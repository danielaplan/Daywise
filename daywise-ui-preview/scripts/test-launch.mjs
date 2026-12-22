import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const app=readFileSync('src/App.tsx','utf8');
assert.match(app,/if \(!adultConfirmed \|\| authBusy\) return/);
assert.match(app,/disabled=\{authBusy \|\| !adultConfirmed\}/);
assert.doesNotMatch(app,/PolicyGate|acknowledge_daywise_policy/);
assert.match(app,/I confirm that I am at least 18 years old, agree to the Terms of Service/);
for(const n of ['privacy','terms']) assert.match(readFileSync(`public/${n}/index.html`,'utf8'),/18 years old|18 or older/);
console.log('PASS static launch assertions');
