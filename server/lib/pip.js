'use strict';
/*
 * lib/pip.js - a small window with a TV channel over the app in front
 *
 * A key on the remote, or a tile at the end of the input bar, opens
 * com.tvweb.pip (assets/pip-app/), a transparent window with a muted <video>
 * in one corner, and closes it again. It plays the channel last watched in
 * Glasshouse IPTV, a playlist's or the TV's own, on the TV's video decoder.
 *
 * The TV has one video output, so the window is refused over whatever uses
 * it: an HDMI input, LG's Live TV and Glasshouse IPTV. RetroArch draws its
 * games with the graphics chip and stays in the picture around it (a C1,
 * webOS 6.5.3). The page asks all the time whether it may stay, so it lets go
 * of the decoder and the tuner soon after one of those comes to the front.
 * Glasshouse IPTV opening on the last channel is its own full screen: the
 * window grows to it, and closes once IPTV plays the channel itself.
 *
 * Strict ES5: runs on node 0.12.
 */
var path = require('path');
var util = require('./util');
var overlayStay = require('./overlaystay');
var say = require('./say');
var clock = require('./clock');
var msg = say.msg;

var APP = 'com.tvweb.pip';
var IPTV_APP = 'com.tvweb.iptv';
var CORNERS = ['bottom-right', 'bottom-left', 'top-right', 'top-left'];
var SIZES = ['small', 'medium', 'large'];
// The apps that play on the TV's own video output.
// The live state names one without its com.webos.app. prefix.
var VIDEO_APPS = /^(?:com\.webos\.app\.)?(livetv|av\d*|comp\d*|hdmi\d*|externalinput(\..+)?|usbc\d*|miracast.*)$/;
// The page asks again at each answer; this long without a word, it is gone.
var GONE_MS = 5000;
// A question waits this long for something to change, looked at this often.
var WAIT_MS = 1000, LOOK_MS = 100;
// As a game loads or closes, the TV opens its last input for up to 1.4 s (a C1, webOS 6.5.3).
var TV_OPENED_MS = 2500;
// Glasshouse IPTV has the channel up after 1.8 to 3.2 s there.
var GROWN_MS = 5000;

var stateDir = '/var/lib/tvweb';
/** @type {typeof import('./iptv') | null} */
var iptvModule = null;
var foregroundFn = function () { return ''; };
var allowedFn = function () { return false; };
/** @type {function(string, function(*): void): void} */
var appFn = function (action, cb) { cb({ ok: false }); };
var keyFn = function () { return false; };
// Whether the TV opened that app itself as another left, rather than someone.
var byTvFn = function (id) { return false; };
var iptvOpensLastFn = function () { return false; };
var now = Date.now;
var goneTimer = null;
// What plays over the window: { id, at, byTv, grows, playing }, or null.
var over = null;
var told = false;   // the page has been told to grow

function file() { return path.join(stateDir, 'pip.json'); }

function settings() {
  var j = util.readJson(file(), null) || {};
  return {
    corner: CORNERS.indexOf(j.corner) === -1 ? CORNERS[0] : j.corner,
    size: SIZES.indexOf(j.size) === -1 ? 'medium' : j.size,
    tile: j.tile === true,
    channel: typeof j.channel === 'string' ? j.channel : ''
  };
}

function save(s) {
  try { util.writeJsonAtomic(file(), s); } catch (e) { return e.message; }
  return '';
}

function available() { return !!iptvModule && allowedFn() && iptvModule.hasPlaylists(); }

// What the dashboard shows. key: whether a key on the remote opens it.
function summary() {
  var s = settings();
  return { ok: true, available: available(), corner: s.corner, size: s.size, tile: s.tile, key: keyFn() };
}

// Whether what is on screen plays on the TV's video output already.
function videoInFront() {
  var id = String(foregroundFn() || '');
  return id === IPTV_APP || VIDEO_APPS.test(id) || !!(iptvModule && iptvModule.watching());
}

// The channel to show: the one last on screen, else the TV's own last watched
// (kept over a restart), else the one this window showed last, else the first.
function pick() {
  if (!iptvModule) return '';
  var channels = (iptvModule.lineup() || {}).channels || [];
  function known(id) {
    return !!id && channels.some(function (c) {
      return !c.unplayable && !c.missing && (c.id === id || (c.sources || []).some(function (s) { return s.id === id; }));
    });
  }
  var shown = iptvModule.lastOnScreen(), tv = iptvModule.lastTv();
  var wanted = [shown && shown.id, tv && tv.id && iptvModule.tunerHereItem(tv.id), settings().channel].filter(known)[0];
  if (wanted) return wanted;
  var first = channels.filter(function (c) { return !c.unplayable && !c.missing && !c.locked && !c.lg; })[0];
  return first ? first.id : '';
}

// Drawn on the TV by its own page, so in the TV's language.
function refused(why) {
  var locale = clock.qtLocale();
  var text = why === 'video' ? say.textForLocale('srv.pip.video', 'The small TV window works over apps that do not play video themselves, such as games.', locale)
    : why === 'pin' ? say.textForLocale('srv.pip.pin', 'This channel is locked. Open it in Glasshouse IPTV.', locale)
      : say.textForLocale('srv.pip.noChannel', 'No channel to show. Watch one in Glasshouse IPTV first.', locale);
  return { ok: false, error: why, text: text };
}

// For the page as it opens: cb({ ok, url, type, corner, size }), or { ok: false, text } to show.
function open(cb) {
  if (!iptvModule) return cb(refused('channel'));
  if (videoInFront()) return cb(refused('video'));
  var id = pick(), cut = id.indexOf(':');
  if (cut < 1) return cb(refused('channel'));
  var pl = id.slice(0, cut), key = id.slice(cut + 1), s = settings();
  function play(url, type) {
    if (s.channel !== id) { s.channel = id; save(s); }
    console.log('pip: opened on ' + id);
    over = null;
    heard();
    cb({ ok: true, url: url, type: type, corner: s.corner, size: s.size });
  }
  if (pl === iptvModule.tunerId) {
    return iptvModule.tuneHere({ key: key }, function (r) {
      if (!r || !r.ok || !r.url) return cb(refused(r && r.error === 'pin' ? 'pin' : 'channel'));
      // The preview kind leaves the channel LG's Live TV opens on as it was.
      play(r.url, 'service/webos-broadcast-preview');
    });
  }
  iptvModule.playUrl(pl, key, false, function (r) {
    if (!r || r.error || !r.url) return cb(refused('channel'));
    play(r.url, '');
  });
}

// LG's window manager closes an overlay after two minutes without a press (lib/overlaystay).
function heard() {
  overlayStay.hold();
  clearTimeout(goneTimer);
  goneTimer = setTimeout(overlayStay.release, GONE_MS);
  if (goneTimer.unref) goneTimer.unref();
}

// Whether the window stays and, over Glasshouse IPTV about to play, grows.
function look() {
  var id = String(foregroundFn() || '');
  if (!videoInFront()) { over = null; return { stay: true, grow: false }; }
  if (!over || over.id !== id) {
    var byTv = byTvFn(id);
    over = { id: id, at: now(), byTv: byTv, grows: id === IPTV_APP && !byTv && iptvOpensLastFn(), playing: false };
  }
  var ms = now() - over.at;
  if (over.byTv) return { stay: ms < TV_OPENED_MS, grow: false };
  // Already playing by the time it is named in front: there is no picture left to grow.
  var grow = over.grows && !over.playing && !iptvModule.watching() && ms < GROWN_MS;
  return { stay: grow, grow: grow };
}

// For the page while it is up: whether it stays, and where. Answered as that changes, or after a second.
function state(cb) {
  var before = null, left = Math.round(WAIT_MS / LOOK_MS);
  (function again() {
    var s = settings(), l = look();
    var answer = { ok: true, stay: l.stay, grow: l.grow, corner: s.corner, size: s.size };
    var text = JSON.stringify(answer);
    if (before === null) before = text;
    if (l.stay && !(l.grow && !told) && text === before && left-- > 0) return setTimeout(again, LOOK_MS);
    told = l.grow;
    if (l.stay) heard();
    else {
      clearTimeout(goneTimer);
      overlayStay.release();
    }
    cb(answer);
  })();
}

// Glasshouse IPTV opens a channel, and needs the video output the window holds.
function iptvPlays() { if (over) over.playing = true; }

// The page's account of what it saw, a line in the log.
function note(text) {
  console.log('pip: ' + String(text || '').replace(/[^\w .,:=\/-]/g, '').slice(0, 160));
}

/*
 * From the dashboard: { corner, size, tile }, each where given. The app goes
 * on the TV before the tile shows, and off it once neither the tile nor a key
 * opens it. cb(summary or { ok: false, error }).
 */
function set(body, cb) {
  var s = settings(), had = s.tile;
  body = body || {};
  if (body.corner !== undefined) {
    if (CORNERS.indexOf(body.corner) === -1) return cb({ ok: false, error: 'corner' });
    s.corner = body.corner;
  }
  if (body.size !== undefined) {
    if (SIZES.indexOf(body.size) === -1) return cb({ ok: false, error: 'size' });
    s.size = body.size;
  }
  if (typeof body.tile === 'boolean') s.tile = body.tile;
  function store() {
    var error = save(s);
    if (error) return cb({ ok: false, error: error });
    if (had && !s.tile && !keyFn()) appFn('remove', function () {});
    cb(summary());
  }
  if (!s.tile || had) return store();
  appFn('install', function (r) {
    if (!r || !r.ok) return cb({ ok: false, error: msg('srv.pip.install', 'The small TV window could not be put on the TV. Try again in a moment.') });
    store();
  });
}

function init(opts) {
  opts = opts || {};
  if (opts.stateDir) stateDir = opts.stateDir;
  if (opts.iptv) iptvModule = opts.iptv;
  if (typeof opts.foreground === 'function') foregroundFn = opts.foreground;
  if (typeof opts.allowed === 'function') allowedFn = opts.allowed;
  if (typeof opts.app === 'function') appFn = opts.app;
  if (typeof opts.key === 'function') keyFn = opts.key;
  if (typeof opts.byTv === 'function') byTvFn = opts.byTv;
  if (typeof opts.iptvOpensLast === 'function') iptvOpensLastFn = opts.iptvOpensLast;
  if (typeof opts.now === 'function') now = opts.now;
}

module.exports = {
  APP: APP, init: init, available: available, summary: summary, set: set,
  open: open, state: state, note: note, iptvPlays: iptvPlays,
  // Whether the input bar's tile needs the app on the TV.
  tileOn: function () { return settings().tile; },
  // The name of the input bar's tile in the TV's language, or '' without one.
  tile: function () { return settings().tile && available() ? say.textForLocale('srv.pip.tile', 'TV window', clock.qtLocale()) : ''; }
};
