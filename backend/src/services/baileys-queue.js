export function createInbox(limit = 64, concurrency = 4) {
  const lanes = new Map();
  const idle = new Set();
  let depth = 0;
  const running = new Set();
  function pump() {
    for (const [sender, tasks] of lanes) {
      if (running.size >= concurrency) break;
      if (running.has(sender)) continue;
      running.add(sender);
      const { work, resolve, reject } = tasks.shift();
      Promise.resolve().then(work).then(resolve, reject).finally(() => {
        running.delete(sender);
        if (!tasks.length) lanes.delete(sender);
        if (!--depth) {
          for (const done of idle) done();
          idle.clear();
        }
        pump();
      });
    }
  }
  return {
    get depth() { return depth; },
    drain: () => depth ? new Promise(resolve => idle.add(resolve)) : Promise.resolve(),
    add(sender, work) {
      if (depth >= limit) return null;
      depth++;
      return new Promise((resolve,reject) => {
        if (!lanes.has(sender)) lanes.set(sender,[]);
        lanes.get(sender).push({ work, resolve, reject });
        pump();
      });
    },
  };
}
