/* An answer waiting while the loop stands still: taken, or given up? */
var bus = require('./palmbus');
function round(n) {
  if (!n) return process.exit(0);
  bus.call('com.webos.applicationManager/getForegroundAppInfo', '{}', 2000, function (err) { console.log(err ? 'given up: ' + err.message : 'answered'); setTimeout(function () { round(n - 1); }, 100); });
  setTimeout(function () { var u = Date.now() + 2500; while (Date.now() < u) {} }, 0);
}
bus.available(); setTimeout(function () { round(5); }, 200);
