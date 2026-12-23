/* CPU after calls the TV left unanswered. MODE=held | keep. No children. */
var bus = require('./palmbus');
function cpu(label, ms, then) {
  var a = process.cpuUsage(), t = Date.now();
  setTimeout(function () { var b = process.cpuUsage(a); console.log(process.env.MODE + ' ' + label + ': ' + ((b.user + b.system) / 10 / (Date.now() - t)).toFixed(2) + '% of a core'); then(); }, ms);
}
function hang(n, then) {
  var left = n;
  for (var i = 0; i < n; i++) bus.call('com.webos.settingsservice/getSystemSettings', '{"category":"picture","keys":["brightness"]}', 1, function (err) {
    if (!--left) then(err ? err.message : 'answered');
  });
}
bus.call('com.webos.applicationManager/getForegroundAppInfo', '{}', 2000, function () {
  cpu('before', 8000, function () { hang(1, function (w) { console.log('1 call: ' + w); cpu('after 1', 8000, function () { hang(10, function (w2) { console.log('10 calls: ' + w2); cpu('after 11', 10000, function () { process.exit(0); }); }); }); }); });
});
