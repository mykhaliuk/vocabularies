export const waitAtMost = (
  work: Promise<unknown>,
  limitMs: number,
): Promise<unknown> =>
  Promise.race([
    work,
    new Promise((resolve) => {
      setTimeout(resolve, limitMs);
    }),
  ]);

export const withTimeLimit = async <T>(
  limitMs: number,
  send: (signal: AbortSignal) => Promise<T>,
): Promise<T> => {
  const limit = new AbortController();
  const timer = setTimeout(() => limit.abort(), limitMs);
  try {
    return await send(limit.signal);
  } finally {
    clearTimeout(timer);
  }
};
