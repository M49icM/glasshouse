/*
 * Stress: palmbus reads with some timed out at once, while local sockets open
 * and close. MODE=now (as released) | held (numbers held) | keep (handle kept).
 * Own process, read-only calls, no children. Ends itself after SECS.
 */
var bus = require('./palmbus'), net = require('net');
var secs = Number(process.env.SECS || 40), stats = { ok: 0, retry: 0, timeout: 0, other: 0, conns: 0 };
var URIS = ['com.webos.applicationManager/getForegroundAppInfo', 'com.webos.service.tvpower/power/getPowerState', 'com.webos.service.config/getConfigs'];
var ARGS = ['{}', '{}', '{"configNames":["tv.model.modelName"]}'];
var t0 = Date.now();
if (!bus.available()) { console.log('no palmbus: ' + bus.unavailableReason()); process.exit(2); }
function one(i, wait) {
  bus.call(URIS[i], ARGS[i], wait, function (err) {
    if (!err) stats.ok++; else if (err.retry) stats.retry++; else if (/no answer/.test(err.message)) stats.timeout++; else stats.other++;
  });
}
var srv = net.createServer(function (s) { s.on('error', function () {}); s.end('x'); });
srv.listen(0, '127.0.0.1', function () {
  var port = srv.address().port;
  function conn() { var c = net.connect(port, '127.0.0.1'); stats.conns++; c.on('error', function () {}); c.on('data', function () {}); }
  setInterval(function () { for (var i = 0; i < 3; i++) one(i, 2000); }, 40);
  setInterval(function () { one(0, 1); conn(); setTimeout(conn, 0); }, 200);
  setInterval(conn, 15);
});
function report(why) {
  var fds = require('fs').readdirSync('/proc/self/fd').length;
  console.log(JSON.stringify({ mode: process.env.MODE, why: why, secs: Math.round((Date.now() - t0) / 1000), fds: fds, stats: stats, rss: Math.round(process.memoryUsage().rss / 1048576) }));
}
setInterval(function () { report('running'); }, 10000);
setTimeout(function () { report('finished'); process.exit(0); }, secs * 1000);
