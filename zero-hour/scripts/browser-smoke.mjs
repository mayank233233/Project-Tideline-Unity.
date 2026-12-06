import { WebSocket } from 'ws';

const endpoint = process.env.CHROME_CDP_ENDPOINT || 'http://127.0.0.1:9222';
const maxWaitMs = 25_000;
const startedAt = Date.now();

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

async function findPageTarget() {
  while (Date.now() - startedAt < maxWaitMs) {
    try {
      const response = await fetch(endpoint + '/json/list');
      if (response.ok) {
        const targets = await response.json();
        const page = targets.find(target =>
          target.type === 'page' &&
          typeof target.webSocketDebuggerUrl === 'string' &&
          target.url.includes('/browser-smoke.html')
        );
        if (page) return page;
      }
    } catch {}
    await sleep(100);
  }
  throw new Error('Chrome DevTools page target did not become available');
}

function connectCdp(url) {
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(url);
    const pending = new Map();
    let nextId = 0;
    let closed = false;

    socket.once('open', () => resolve({
      socket,
      command(method, params = {}, timeoutMs = 5000) {
        if (closed || socket.readyState !== WebSocket.OPEN) {
          return Promise.reject(new Error('Chrome DevTools connection is not open'));
        }
        const id = ++nextId;
        return new Promise((commandResolve, commandReject) => {
          const timer = setTimeout(() => {
            pending.delete(id);
            commandReject(new Error('Chrome DevTools command timed out: ' + method));
          }, timeoutMs);
          pending.set(id, {
            resolve: value => { clearTimeout(timer); commandResolve(value); },
            reject: error => { clearTimeout(timer); commandReject(error); }
          });
          socket.send(JSON.stringify({ id, method, params }), error => {
            if (!error) return;
            const entry = pending.get(id);
            pending.delete(id);
            if (entry) entry.reject(error);
          });
        });
      },
      close() {
        closed = true;
        for (const entry of pending.values()) entry.reject(new Error('Chrome DevTools connection closed'));
        pending.clear();
        socket.close();
      }
    }));

    socket.on('message', raw => {
      let message;
      try { message = JSON.parse(raw.toString()); } catch { return; }
      if (!message.id) return;
      const entry = pending.get(message.id);
      if (!entry) return;
      pending.delete(message.id);
      if (message.error) entry.reject(new Error(message.error.message || 'Chrome DevTools command failed'));
      else entry.resolve(message);
    });

    socket.once('error', reject);
    socket.once('close', () => {
      closed = true;
      for (const entry of pending.values()) entry.reject(new Error('Chrome DevTools socket closed'));
      pending.clear();
    });
  });
}

const target = await findPageTarget();
const cdp = await connectCdp(target.webSocketDebuggerUrl);
try {
  await cdp.command('Runtime.enable');
  const expression = `(() => {
    const output = document.getElementById('browser-smoke-result');
    return {
      state: document.documentElement.getAttribute('data-browser-smoke'),
      output: output ? output.textContent : 'browser smoke output element missing',
      url: location.href,
      readyState: document.readyState
    };
  })()`;

  let latest = null;
  while (Date.now() - startedAt < maxWaitMs) {
    const response = await cdp.command('Runtime.evaluate', {
      expression,
      returnByValue: true,
      awaitPromise: true
    });
    latest = response.result?.result?.value || null;
    if (latest && (latest.state === 'passed' || latest.state === 'failed')) break;
    await sleep(200);
  }

  if (!latest || latest.state !== 'passed') {
    process.stderr.write('ZERO HOUR browser smoke failed or timed out: ' + JSON.stringify(latest) + '\\n');
    process.exitCode = 1;
  } else {
    process.stdout.write('ZERO HOUR browser smoke passed: ' + latest.output + '\\n');
  }
} finally {
  cdp.close();
}
