'use strict';
// lib/iptvreturn: which apps go back to the IPTV channel they were opened over.
var assert = require('assert');
var ret = require('../server/lib/iptvreturn');

console.log('Running test-iptvreturn.js ...');

var IPTV = 'com.tvweb.iptv', HOME = 'com.tvweb.home', TV = 'com.webos.app.livetv';
var on = null, time = 0;
function start() {
  on = null;
  ret.init({
    playing: function () { return on; },
    isPlayer: function (id) { return id === IPTV || id === HOME; },
    isLauncher: function (id) { return id === HOME || id === 'com.webos.app.home'; },
    isInput: function (id) { return id === TV || id === 'com.webos.app.hdmi1'; },
    now: function () { return time; }
  });
}
function watch(app) {
  ret.foreground(app);
  on = { id: 'p1:c7', stoppedAgo: 0 };
}
var BACK = { app: IPTV, pl: 'p1', key: 'c7' };

start();
watch(IPTV);
ret.foreground('youtube', 400);
assert.deepEqual(ret.closed('youtube'), BACK);
assert.strictEqual(ret.closed('youtube'), null, 'once');
console.log('  ✓ an app opened over a channel goes back to it');

start();
watch(IPTV);
on.stoppedAgo = 100;
assert.strictEqual(ret.closed(IPTV, true), null);
on.stoppedAgo = 1000;
ret.foreground('youtube', 1100);
assert.deepEqual(ret.closed('youtube'), BACK, 'Glasshouse IPTV closed as the app started, before it was in front');

start();
watch(IPTV);
on.stoppedAgo = 6000;
ret.foreground('youtube', 6500);
assert.deepEqual(ret.closed('youtube'), BACK, 'stopped by the app as it loaded');
start();
watch(IPTV);
on.stoppedAgo = 6000;
ret.foreground('youtube', 400);
assert.strictEqual(ret.closed('youtube'), null, 'stopped before the app was launched: the guide was on');
start();
ret.foreground(IPTV);
ret.foreground('youtube', 400);
assert.strictEqual(ret.closed('youtube'), null, 'nothing played');
console.log('  ✓ only where the channel was on until then');

start();
watch(IPTV);
ret.foreground(HOME);
on = { id: 'p1:c7', stoppedAgo: 60000 };
ret.foreground('youtube', 400);
assert.deepEqual(ret.closed('youtube'), BACK);
[[240000, BACK], [360000, null]].forEach(function (c) {
  start();
  watch(IPTV);
  ret.foreground(HOME);
  on = { id: 'p1:c7', stoppedAgo: c[0] };
  time += c[0];
  ret.foreground('youtube', 400);
  assert.deepEqual(ret.closed('youtube'), c[1], 'after ' + c[0] / 60000 + ' minutes at Glasshouse Home');
});
start();
watch(HOME);
ret.foreground('youtube', 400);
assert.deepEqual(ret.closed('youtube'), { app: HOME, pl: 'p1', key: 'c7' }, 'played in Glasshouse Home itself');
console.log('  ✓ through Glasshouse Home, and from its own player');

[[TV, 'youtube'], ['netflix', 'youtube'], ['netflix', HOME, 'youtube'], [HOME, TV, HOME, 'youtube'], [IPTV]].forEach(function (path) {
  start();
  watch(IPTV);
  path.forEach(function (id, i) {
    ret.foreground(id, 400);
    if (!i) on = { id: 'p1:c7', stoppedAgo: 60000 };
  });
  assert.strictEqual(ret.closed(path[path.length - 1]), null, path.join(' > '));
});
console.log('  ✓ not once an input or another app was in front between');

start();
watch(IPTV);
assert.strictEqual(ret.closed(IPTV), null, 'left closed');
ret.foreground('youtube', 400);
assert.strictEqual(ret.closed('youtube'), null, 'and an app after it does not open it again');
console.log('  ✓ Glasshouse IPTV closed by its viewer stays closed');

console.log('ALL test-iptvreturn.js assertions passed!');
