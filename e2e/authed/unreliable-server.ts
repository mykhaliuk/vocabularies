import http from 'node:http';
import type { AddressInfo } from 'node:net';

export const APP_ORIGIN = 'http://localhost:3100';
const BUCKET_ORIGIN = process.env.S3_ENDPOINT ?? 'http://s3.invalid';

export const HAS_BUCKET = !BUCKET_ORIGIN.includes('.invalid');

interface Fault {
  pattern: RegExp;
  delayMs: number;
  answerDelayMs: number;
  status: number | null;
  method: string | null;
  cutAfterBytes: number | null;
  isAnswerLost: boolean;
}

type Reachability = 'up' | 'down' | 'silent';

const TEXT_WITH_ADDRESSES = /^(?:text\/html|application\/json)/;

const CORS_HEADERS = {
  'access-control-allow-origin': '*',
  'access-control-allow-methods': 'GET, HEAD, PUT',
  'access-control-allow-headers': '*',
};

const startListening = async (server: http.Server) => {
  await new Promise<void>((resolve) => {
    server.listen(0, resolve);
  });
  const { port } = server.address() as AddressInfo;
  return `http://localhost:${port}`;
};

const readBody = async (answer: http.IncomingMessage) => {
  const parts: Buffer[] = [];
  for await (const part of answer) parts.push(part as Buffer);
  return Buffer.concat(parts);
};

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
    appServer.closeAllConnections();
    bucketServer.closeAllConnections();
  };

  const breakAnswer = async (
    answer: http.IncomingMessage,
    response: http.ServerResponse,
    sentBytes: number,
  ) => {
    const body = await readBody(answer);
    response.write(body.subarray(0, sentBytes), () => response.destroy());
  };

  const forwardToBucket = (
    request: http.IncomingMessage,
    response: http.ServerResponse,
    fault: Fault | undefined,
  ) => {
    if (request.method === 'OPTIONS') {
      response.writeHead(204, CORS_HEADERS);
      response.end();
      return;
    }
    const { origin: _origin, ...headers } = request.headers;
    headers.host = new URL(BUCKET_ORIGIN).host;
    const upstream = http.request(
      `${BUCKET_ORIGIN}${request.url}`,
      { method: request.method, headers },
      (answer) => {
        later(() => {
          response.writeHead(answer.statusCode ?? 502, {
            ...answer.headers,
            ...CORS_HEADERS,
          });
          const cutAfterBytes = fault?.cutAfterBytes ?? null;
          if (cutAfterBytes === null) answer.pipe(response);
          else void breakAnswer(answer, response, cutAfterBytes);
        }, fault?.answerDelayMs ?? 0);
      },
    );
    upstream.on('error', () => response.destroy());
    request.pipe(upstream);
  };

  const forwardToApp = (
    request: http.IncomingMessage,
    response: http.ServerResponse,
    fault: Fault | undefined,
  ) => {
    const { url: path = '/', method } = request;
    const headers = { ...request.headers, 'accept-encoding': 'identity' };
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
        const hasAddresses = TEXT_WITH_ADDRESSES.test(
          answer.headers['content-type'] ?? '',
        );
        later(async () => {
          if (fault?.isAnswerLost) {
            response.destroy();
            return;
          }
          if (!hasAddresses) {
            response.writeHead(answer.statusCode ?? 502, answerHeaders);
            answer.pipe(response);
            return;
          }
          const text = (await readBody(answer)).toString('utf8');
          const body = Buffer.from(text.replaceAll(bucketHost, ownBucketHost));
          delete answerHeaders['transfer-encoding'];
          if (answerHeaders['content-length']) {
            answerHeaders['content-length'] = String(body.byteLength);
          }
          response.writeHead(answer.statusCode ?? 502, answerHeaders);
          response.end(body);
        }, fault?.answerDelayMs ?? 0);
      },
    );
    upstream.on('error', () => response.destroy());
    request.pipe(upstream);
  };

  const seen: string[] = [];

  const createServer = (forward: typeof forwardToApp) =>
    http.createServer((request, response) => {
      seen.push(`${request.method} ${request.url}`);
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
        response.writeHead(fault.status, {
          'content-type': 'text/plain',
          ...CORS_HEADERS,
        });
        response.end('fault');
        return;
      }
      later(() => forward(request, response, fault), fault?.delayMs ?? 0);
    });

  const appServer = createServer(forwardToApp);
  const bucketServer = createServer(forwardToBucket);
  const origin = await startListening(appServer);
  const bucketOrigin = await startListening(bucketServer);
  const bucketHost = new URL(BUCKET_ORIGIN).host;
  const ownBucketHost = new URL(bucketOrigin).host;

  const addFault = (pattern: RegExp, fault: Partial<Fault>) => {
    faults.push({
      pattern,
      delayMs: 0,
      answerDelayMs: 0,
      status: null,
      method: null,
      cutAfterBytes: null,
      isAnswerLost: false,
      ...fault,
    });
  };

  return {
    origin,
    bucketOrigin,
    countRequests: (pattern: RegExp) =>
      seen.filter((request) => pattern.test(request)).length,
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
    loseAnswer: (pattern: RegExp) => addFault(pattern, { isAnswerLost: true }),
    failWith: (pattern: RegExp, status: number) =>
      addFault(pattern, { status }),
    cutAfter: (pattern: RegExp, cutAfterBytes: number) =>
      addFault(pattern, { cutAfterBytes }),
    forgetFaults: () => {
      faults.length = 0;
    },
    close: () => {
      disconnect();
      appServer.close();
      bucketServer.close();
    },
  };
};

export type UnreliableServer = Awaited<
  ReturnType<typeof startUnreliableServer>
>;
