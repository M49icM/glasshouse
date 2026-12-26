'use strict';
/*
 * lib/iptvreturn.js - an app that closes going back to the Glasshouse IPTV
 * channel it was opened over
 *
 * Glasshouse IPTV is an app to the TV, not an input, so where an app that
 * closes goes back to the last input (lib/homebar syncLastApp), one opened
 * over a channel in it went to LG's Live TV or an HDMI input. The channel is
 * opened again instead, at once on the app's close: sam opens nothing itself
 * while another app is starting, so no input shows first (webOS 5 and 6,
 * lib/home.js appLifeEvent, which calls this with sam's events).
 *
 * Only an app opened straight from the channel, or from a launcher or bar
 * opened over it within LAUNCHER_MS, goes back to it. Glasshouse IPTV closed by its viewer is
 * left closed.
 *
 * Strict ES5: runs on node 0.12.
 */

// The player stops as its page is hidden, which can come before the app over it is in front.
var STOPPED_MS = 3000;
// A launcher in front longer than this and the channel is no longer what the app was opened over.
var LAUNCHER_MS = 300000;

var playingFn = function () { return null; };
var isPlayerFn = function (id) { return false; };
var isLauncherFn = function (id) { return false; };
var isInputFn = function (id) { return false; };
var now = Date.now;

var front = '';
var channel = null;   // { app, id, at }: the channel left, the app that played it, and when
var over = '';        // the app opened over it

function forget() {
  channel = null;
  over = '';
}

// The channel on in the app left, up to when id was launched, startedAgo ms before (undefined where unknown).
function leftPlaying(startedAgo) {
  var p = isPlayerFn(front) ? playingFn() : null;
  if (!p || p.stoppedAgo > (startedAgo === undefined ? STOPPED_MS : startedAgo)) return null;
  return { app: front, id: p.id, at: now() };
}

// id came to the front. Overlays and the screen saver are left out by the caller.
function foreground(id, startedAgo) {
  if (!id || id === front) return;
  var left = leftPlaying(startedAgo), fromLauncher = isLauncherFn(front);
  front = id;
  if (isInputFn(id) || (isPlayerFn(id) && !isLauncherFn(id))) return forget();
  if (left) channel = left;
  else if (!fromLauncher || over || (channel && now() - channel.at > LAUNCHER_MS)) forget();
  over = channel && !isLauncherFn(id) ? id : '';
}

/*
 * The app in front closed: the channel it was opened over, { app, pl, key },
 * once, or null. starting: whether another app is starting. Glasshouse IPTV
 * closes itself for that one, often before it is in front (a C1, webOS 6.5.3:
 * 0.2 s after its launch, 0.9 s before), and has then not been left by its viewer.
 */
function closed(id, starting) {
  if (starting && id === front && isPlayerFn(id)) return null;
  var back = channel && over === id ? channel : null;
  if (front === id) front = '';
  forget();
  if (!back) return null;
  var cut = back.id.indexOf(':');
  return { app: back.app, pl: back.id.slice(0, cut), key: back.id.slice(cut + 1) };
}

/*
 * opts.playing(): { id: 'playlist:key', stoppedAgo } of the channel on full
 * screen, 0 ms ago while it is on, or the last one; opts.isPlayer(app),
 * opts.isLauncher(app), opts.isInput(app);
 * opts.now.
 */
function init(opts) {
  playingFn = opts.playing;
  isPlayerFn = opts.isPlayer;
  isLauncherFn = opts.isLauncher;
  isInputFn = opts.isInput;
  now = opts.now || Date.now;
  front = '';
  forget();
}

module.exports = { init: init, foreground: foreground, closed: closed, forget: forget };
