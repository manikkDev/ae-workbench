// Benchmark candidate: Node 22 with NO native addon (os module only). Floor reference, NOT equivalent:
// no GPU, no disk, no commit, no per-process stats for other PIDs (Node has no built-in FFI to reach PDH).
const os = require('os');
let prev = os.cpus().map(c => c.times), seq = 0;
setInterval(() => {
  const cur = os.cpus().map(c => c.times);
  let busy = 0, total = 0;
  cur.forEach((t, i) => {
    const p = prev[i], d = k => t[k] - p[k];
    const all = d('user') + d('nice') + d('sys') + d('idle') + d('irq');
    total += all; busy += all - d('idle');
  });
  prev = cur;
  process.stdout.write(JSON.stringify({ seq: ++seq, cpu: total ? 100 * busy / total : null,
    mem: { total: os.totalmem(), free: os.freemem() } }) + '\n');
}, 2000);
