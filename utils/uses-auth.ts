import type { RouteLocationNormalized } from 'vue-router';

export const usesAuth = (route: RouteLocationNormalized): boolean => {
  const middleware = route.meta.middleware;
  const names = Array.isArray(middleware) ? middleware : [middleware];
  return names.includes('auth');
};
