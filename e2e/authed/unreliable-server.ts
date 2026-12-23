import http from 'node:http';
import type { AddressInfo } from 'node:net';

// A server that can disappear, go silent or get slow, for the service worker
// too: page.route() does not see the requests of a worker. Each one has its own
// port, so each has its own worker, caches and storage. Cookies ignore ports.

export const APP_ORIGIN = 'http://localhost:3100';

interface Fault {
  pattern: RegExp;
  delayMs: number;
  answerDelayMs: number;
  status: number | null;
  method: string | null;
}

type Reachability = 'up' | 'down' | 'silent';

export const startUnreliableServer = async () => {
  let reachability: Reachability = 'up';
  const faults: Fault[] = [];
  const timers = new Set<NodeJS.Timeout>();

  const later = (work: () => void, delayMs: number) => {
    const timer = setTimeout(() => {
      timers.delete(timer);
      work();
    }, delayMs);
    timers.add(timer);
  };

  const disconnect = () => {
    for (const timer of timers) clearTimeout(timer);
    timers.clear();
    server.closeAllConnections();
  };

  const forward = (
    request: http.IncomingMessage,
    response: http.ServerResponse,
    answerDelayMs: number,
  ) => {
    const { url: path = '/', method, headers } = request;
    const upstream = http.request(
      `${APP_ORIGIN}${path}`,
      { method, headers },
      (answer) => {
        const answerHeaders = { ...answer.headers };
        // As Vercel sends it. Without it the browser reuses its own copy and
        // hides a translation that is missing on the device.
        if (path.startsWith('/_i18n/')) {
          answerHeaders['cache-control'] = 'public, max-age=0, must-revalidate';
        }
        later(() => {
          response.writeHead(answer.statusCode ?? 502, answerHeaders);
          answer.pipe(response);
        }, answerDelayMs);
      },
    );
    upstream.on('error', () => response.destroy());
    request.pipe(upstream);
  };

  const server = http.createServer((request, response) => {
    if (reachability === 'silent') return;
    if (reachability === 'down') {
      request.socket.destroy();
      return;
    }
    const fault = faults.find(
      ({ pattern, method }) =>
        pattern.test(request.url ?? '') &&
        (method === null || method === request.method),
    );
    if (fault?.status) {
      response.writeHead(fault.status, { 'content-type': 'text/plain' });
      response.end('fault');
      return;
    }
    later(
      () => forward(request, response, fault?.answerDelayMs ?? 0),
      fault?.delayMs ?? 0,
    );
  });
  await new Promise<void>((resolve) => {
    server.listen(0, resolve);
  });
  const { port } = server.address() as AddressInfo;

  const addFault = (pattern: RegExp, fault: Partial<Fault>) => {
    faults.push({
      pattern,
      delayMs: 0,
      answerDelayMs: 0,
      status: null,
      method: null,
      ...fault,
    });
  };

  return {
    origin: `http://localhost:${port}`,
    goDown: () => {
      reachability = 'down';
      disconnect();
    },
    // Accepts each request and never answers, as a weak signal does.
    goSilent: () => {
      reachability = 'silent';
      disconnect();
    },
    comeBack: () => {
      reachability = 'up';
    },
    delay: (pattern: RegExp, delayMs: number) => addFault(pattern, { delayMs }),
    // The app server works at once; only its answer travels slowly.
    delayAnswer: (
      pattern: RegExp,
      answerDelayMs: number,
      method: string | null = null,
    ) => addFault(pattern, { answerDelayMs, method }),
    failWith: (pattern: RegExp, status: number) =>
      addFault(pattern, { status }),
    forgetFaults: () => {
      faults.length = 0;
    },
    close: () => {
      disconnect();
      server.close();
    },
  };
};

export type UnreliableServer = Awaited<
  ReturnType<typeof startUnreliableServer>
>;
