// Synthetic error route for Sentry wiring. This condition is the whole guard.
// graph-allow-orphan: called by hand to check Sentry on dev
export default defineEventHandler(() => {
  const env = process.env.APP_ENV ?? 'local';
  if (env === 'production') {
    throw createError({ statusCode: 404 });
  }
  throw new Error('synthetic test error from /api/dev/error');
});
