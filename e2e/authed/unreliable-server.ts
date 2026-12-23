import http from 'node:http';
import type { AddressInfo } from 'node:net';

// A server that can disappear or get slow, for the service worker too:
// page.route() does not see the requests of a worker. Each one has its own
// port, so each has its own worker, caches and storage. Cookies ignore ports.

const APP_PORT = 3100;

interface Fault {
  pattern: RegExp;
  delayMs: number;
  status: number | null;
}

export const startUnreliableServer = async () => {
  let isDown = false;
  let faults: Fault[] = [];

  const forward = (
    request: http.IncomingMessage,
    response: http.ServerResponse,
  ) => {
    const { url: path = '/', method, headers } = request;
    const upstream = http.request(
      { host: 'localhost', port: APP_PORT, path, method, headers },
      (answer) => {
        const answerHeaders = { ...answer.headers };
        // As Vercel sends it. Without it the browser reuses its own copy and
        // hides a translation that is missing on the device.
        if (path.startsWith('/_i18n/')) {
          answerHeaders['cache-control'] = 'public, max-age=0, must-revalidate';
        }
        response.writeHead(answer.statusCode ?? 502, answerHeaders);
        answer.pipe(response);
      },
    );
    upstream.on('error', () => response.destroy());
    request.pipe(upstream);
  };

  const server = http.createServer((request, response) => {
    if (isDown) {
      request.socket.destroy();
      return;
    }
    const fault = faults.find(({ pattern }) => pattern.test(request.url ?? ''));
    if (fault?.status) {
      response.writeHead(fault.status, { 'content-type': 'text/plain' });
      response.end('fault');
      return;
    }
    setTimeout(forward, fault?.delayMs ?? 0, request, response);
  });
  await new Promise<void>((resolve) => {
    server.listen(0, resolve);
  });
  const { port } = server.address() as AddressInfo;

  return {
    origin: `http://localhost:${port}`,
    goDown: () => {
      isDown = true;
      server.closeAllConnections();
    },
    comeBack: () => {
      isDown = false;
      faults = [];
    },
    delay: (pattern: RegExp, delayMs: number) => {
      faults.push({ pattern, delayMs, status: null });
    },
    failWith: (pattern: RegExp, status: number) => {
      faults.push({ pattern, delayMs: 0, status });
    },
    close: () => {
      server.closeAllConnections();
      server.close();
    },
  };
};

export type UnreliableServer = Awaited<
  ReturnType<typeof startUnreliableServer>
>;
