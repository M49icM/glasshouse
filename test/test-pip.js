/**
 * test/test-pip.js - the small TV window (lib/pip.js, assets/pip-app)
 *
 * Strict ES5: runs on node 0.10 / 0.12.
 */
var assert = require('assert');
var fs = require('fs');
var os = require('os');
var path = require('path');
var vm = require('vm');
var pip = require('../server/lib/pip');

console.log('Running test-pip.js ...');

var dir = path.join(os.tmpdir(), 'pip-' + process.pid);
fs.mkdirSync(dir);
var front = 'com.retroarch.webos', key = false, app = [], installs = true;
var byTv = false, opensLast = false, clock = 1000;
var shown = null, tv = null, watching = false;
var iptv = {
  tunerId: 'p0000000000',
  hasPlaylists: function () { return true; },
  watching: function () { return watching; },
  lineup: function () {
    return { channels: [
      { id: 'p0000000000:tlocked', locked: true }, { id: 'p0000000000:tone' },
      { id: 'pa:xtwo', sources: [{ id: 'pa:xtwo' }, { id: 'p0000000000:ttwo' }] }, { id: 'pa:xgone', missing: true }] };
  },
  lastOnScreen: function () { return shown ? { id: shown } : null; },
  lastTv: function () { return { id: tv }; },
  tunerHereItem: function (id) { return 'p0000000000:' + id; },
  tuneHere: function (body, cb) {
    cb(body.key === 'tlocked' ? { ok: false, error: 'pin' } : { ok: true, url: 'tv://' + body.key });
  },
  playUrl: function (pl, k, full, cb) {
    assert.strictEqual(full, false, 'not as the full-screen player, which records and is returned to');
    cb({ url: '/api/iptv/relay?pl=' + pl + '&key=' + k });
  }
};
pip.init({ stateDir: dir, iptv: /** @type {*} */ (iptv), foreground: function () { return front; }, allowed: function () { return true; },
  key: function () { return key; }, byTv: function () { return byTv; }, iptvOpensLast: function () { return opensLast; }, now: function () { return clock; },
  app: function (action, cb) { app.push(action); cb({ ok: installs }); } });

// Answered at once here: nothing is waited for once the window is to go or to grow.
function state() {
  var got = null, real = global.setTimeout;
  global.setTimeout = /** @type {*} */ (function (fn, ms) { if (ms < 1000) fn(); return 0; });
  try { pip.state(function (r) { got = r; }); } finally { global.setTimeout = real; }
  return got;
}
function opened() { var got = null; pip.open(function (r) { got = r; }); return got; }

// Which channel.
assert.strictEqual(opened().url, 'tv://tone', 'the first that is not locked, with nothing watched yet');
assert.strictEqual(opened().type, 'service/webos-broadcast-preview');
shown = 'pa:xtwo';
var r = opened();
assert.strictEqual(r.url, '/api/iptv/relay?pl=pa&key=xtwo');
assert.strictEqual(r.type, '');
assert.strictEqual(r.corner, 'bottom-right');
shown = null;
assert.strictEqual(opened().url, '/api/iptv/relay?pl=pa&key=xtwo', 'kept over a restart');
tv = 'ttwo';
assert.strictEqual(opened().url, 'tv://ttwo', 'the TV\'s own, watched last, by any of its sources');
shown = 'pa:xgone';
assert.strictEqual(opened().url, 'tv://ttwo', 'not one that is gone');
shown = 'p0000000000:tlocked';
r = opened();
assert.strictEqual(r.ok, false);
assert.strictEqual(r.error, 'pin');
assert.ok(r.text);
shown = null;

// Not over the TV's own video.
// The live state names an input without its prefix.
['hdmi1', 'com.webos.app.hdmi1', 'livetv', 'com.webos.app.livetv', 'com.tvweb.iptv'].forEach(function (id) {
  front = id;
  assert.strictEqual(opened().error, 'video', id);
  assert.strictEqual(state().stay, false, id);
});
front = 'com.webos.app.home';
watching = true;
assert.strictEqual(state().stay, false, 'a channel full screen in Glasshouse Home');
watching = false;
assert.strictEqual(state().stay, true);

// Glasshouse IPTV opening on the last channel: grown until it plays the channel itself, or never does.
opensLast = true;
front = 'com.tvweb.iptv';
r = state();
assert.ok(r.stay && r.grow);
assert.ok(state().grow, 'asked again');
watching = true;
assert.strictEqual(state().stay, false, 'it plays already');
watching = false;
pip.iptvPlays();
assert.strictEqual(state().stay, false, 'the video output is wanted');
front = 'com.retroarch.webos';
state();
front = 'com.tvweb.iptv';
assert.ok(state().grow);
clock += 5000;
assert.strictEqual(state().stay, false);
// The TV opening its last input for a moment as a game loads.
front = 'com.retroarch.webos';
state();
byTv = true;
front = 'com.tvweb.iptv';
r = state();
assert.ok(r.stay && !r.grow);
clock += 900;
assert.strictEqual(state().stay, true);
clock += 1600;
assert.strictEqual(state().stay, false, 'it stayed there');
byTv = opensLast = false;
front = 'com.webos.app.home';

// The dashboard's choices, and the app on and off the TV.
function set(body) { var got = null; pip.set(body, function (x) { got = x; }); return got; }
assert.strictEqual(pip.tile(), '');
assert.strictEqual(set({ corner: 'middle' }).ok, false);
assert.strictEqual(set({ corner: 'top-left', size: 'large' }).corner, 'top-left');
assert.strictEqual(state().size, 'large');
assert.deepEqual(app, [], 'no app for that');
installs = false;
assert.strictEqual(set({ tile: true }).ok, false);
assert.strictEqual(pip.tileOn(), false, 'no tile without the app');
installs = true;
assert.strictEqual(set({ tile: true }).tile, true);
assert.ok(pip.tile());
app = [];
key = true;
set({ tile: false });
assert.deepEqual(app, [], 'a key still opens it');
set({ tile: true });
key = false;
app = [];
set({ tile: false });
assert.deepEqual(app, ['remove']);

// The page: opens the channel, leaves the keys where they are, and closes at the next press.
var html = fs.readFileSync(path.join(__dirname, '../server/assets/pip-app/index.html'), 'utf8');
var script = /<script>([\s\S]*)<\/script>/.exec(html)[1];
var timers = [], events = {}, props = [], asked = [], closed = 0, stay = true, grow = false;
function element() {
  return { children: [], style: {}, get firstChild() { return this.children[0]; },
    setAttribute: function (k, v) { this[k] = v; }, removeAttribute: function (k) { delete this[k]; },
    appendChild: function (c) { this.children.push(c); }, removeChild: function () { this.children.shift(); },
    load: function () {}, pause: function () {}, play: function () { return null; } };
}
var video = element(), box = element(), body = { className: '', classList: {
  add: function (c) { if ((' ' + body.className + ' ').indexOf(' ' + c + ' ') === -1) body.className += ' ' + c; },
  remove: function (c) { body.className = body.className.split(' ').filter(function (x) { return x !== c; }).join(' '); }
} };
var win = {
  PalmSystem: { launchParams: '{"press":3}', activate: function () {}, window: { setProperty: function (k, v) {
    props.push(k + '=' + v);
  } } },
  addEventListener: function (n, f) { events[n] = f; }, close: function () { closed++; }
};
function Xhr() {}
Xhr.prototype.open = function (m, u) { this.url = u; };
Xhr.prototype.send = function () {
  asked.push(this.url);
  this.responseText = JSON.stringify(/\/open/.test(this.url) ? { ok: true, url: 'tv://one', type: 'service/webos-broadcast-preview', corner: 'top-left', size: 'small' }
    : { ok: true, stay: stay, grow: grow, corner: 'top-left', size: 'small' });
  this.onload();
};
function run() { var due = timers; timers = []; due.forEach(function (t) { if (t.ms < 5000) t.fn(); }); }
vm.runInNewContext(script, { window: win, XMLHttpRequest: Xhr, JSON: JSON, Date: Date, encodeURIComponent: encodeURIComponent,
  setTimeout: function (fn, ms) { timers.push({ fn: fn, ms: ms }); return timers.length; }, clearTimeout: function () {},
  document: { body: body, addEventListener: function (n, f) { events[n] = f; },
    getElementById: function (id) { return id === 'v' ? video : box; }, createElement: element } });
assert.strictEqual(video.children[0].src, 'tv://one');
assert.strictEqual(video.muted, true);
assert.strictEqual(body.className, 'top-left small');
run(); run(); run();
assert.deepEqual(props, ['needFocus=false'], 'the keys stay with the game');
video.onplaying();
run();
assert.strictEqual(body.className, 'top-left small playing', 'the drawn text goes once the channel plays');
grow = true;
run(); run();
assert.strictEqual(body.className, 'top-left small playing grown');
grow = false;
run(); run();
assert.strictEqual(body.className, 'top-left small playing');
events.webOSRelaunch({ detail: { press: 3 } });
run();
assert.strictEqual(closed, 0, 'the same press handed over twice does not close it');
events.webOSRelaunch({ detail: { press: 4 } });
assert.strictEqual(video.children.length, 0, 'the decoder let go');
run();
assert.strictEqual(closed, 1);

fs.readdirSync(dir).forEach(function (f) { fs.unlinkSync(path.join(dir, f)); });
fs.rmdirSync(dir);
console.log('test-pip.js: ok');
