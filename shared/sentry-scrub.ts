import type {
  ErrorEvent,
  EventHint,
  QueryParams,
  StackParser,
} from '@sentry/core';

const EMAIL_REGEX = /[\w.+-]+@[\w-]+(\.[\w-]+)+/g;
const EMAIL_PLACEHOLDER = '<email>';
const MAX_DEPTH = 6;

const SECRET_PARAMS = new Set([
  'token',
  'pollkey',
  'code',
  'x-amz-signature',
  'x-amz-credential',
  'x-amz-security-token',
]);
const SECRET_PLACEHOLDER = '[redacted]';
// The escaped delimiters (%3F, %253F, ...) are a URL inside another URL's
// query. A value ends at one, so the inner parameters match in turn.
const QUERY_PARAM_REGEX =
  /(&amp;|[?&#]|%(?:25)*(?:3F|26))([^=&#?\s]{1,64}?)(=|%(?:25)*3D)(?:(?!%(?:25)*(?:3F|26))[^?&#\s"'<>])*/gi;

const isSecretParam = (name: string) => {
  try {
    return SECRET_PARAMS.has(decodeURIComponent(name).toLowerCase());
  } catch {
    return SECRET_PARAMS.has(name.toLowerCase());
  }
};

const redactUrlSecrets = (text: string) =>
  text.replace(
    QUERY_PARAM_REGEX,
    (match, delimiter: string, name: string, equals: string) =>
      isSecretParam(name)
        ? delimiter + name + equals + SECRET_PLACEHOLDER
        : match,
  );

const redactQueryParams = (params: QueryParams): QueryParams => {
  if (typeof params === 'string') {
    return redactUrlSecrets(`?${params}`).slice(1);
  }
  const pairs = Array.isArray(params) ? params : Object.entries(params);
  return pairs.map((pair): [string, string] =>
    isSecretParam(pair[0]) ? [pair[0], SECRET_PLACEHOLDER] : pair,
  );
};

const QUERY_VALUES_REGEX = /(Failed query: [\s\S]*?\nparams: )[\s\S]*/;

const QUERY_VALUES_BEFORE_FRAMES_REGEX =
  /(Failed query: [\s\S]*?\nparams: )[\s\S]*?((?:\n {4}at [^\n]*(?::\d+:\d+|<anonymous>|native|index \d+)\)?)*)$/;

export const withoutQueryValues =
  (parse: StackParser): StackParser =>
  (stack, ...options) =>
    parse(
      stack.replace(
        QUERY_VALUES_BEFORE_FRAMES_REGEX,
        `$1${SECRET_PLACEHOLDER}$2`,
      ),
      ...options,
    );

const redactQueryValues = (text: string) =>
  text.replace(QUERY_VALUES_REGEX, `$1${SECRET_PLACEHOLDER}`);

const scrubString = (value: string) =>
  redactUrlSecrets(redactQueryValues(value)).replace(
    EMAIL_REGEX,
    EMAIL_PLACEHOLDER,
  );

const scrubValue = (value: unknown, depth: number): unknown => {
  if (typeof value === 'string') return scrubString(value);
  if (depth >= MAX_DEPTH) return value;
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i++) {
      value[i] = scrubValue(value[i], depth + 1);
    }
    return value;
  }
  if (value && typeof value === 'object') {
    for (const [key, child] of Object.entries(value)) {
      Reflect.set(value, key, scrubValue(child, depth + 1));
    }
    return value;
  }
  return value;
};

const dropSensitive = (event: ErrorEvent) => {
  if (event.request) {
    if (event.request.cookies) delete event.request.cookies;
    if (event.request.headers) {
      delete event.request.headers.cookie;
      delete event.request.headers.Cookie;
      delete event.request.headers.authorization;
      delete event.request.headers.Authorization;
    }
    if ('data' in event.request) delete event.request.data;
    if (event.request.query_string) {
      event.request.query_string = redactQueryParams(
        event.request.query_string,
      );
    }
  }
  if (event.user) {
    delete event.user.email;
    delete event.user.ip_address;
  }
};

const dropConsoleArguments = (event: ErrorEvent) => {
  for (const { category, data } of event.breadcrumbs ?? []) {
    if (category === 'console' && data) delete data.arguments;
  }
};

const scrubEvent = (event: ErrorEvent) => {
  dropSensitive(event);

  dropConsoleArguments(event);

  if (event.message) event.message = scrubString(event.message);
  if (event.transaction) event.transaction = scrubString(event.transaction);

  if (event.exception && Array.isArray(event.exception.values)) {
    for (const value of event.exception.values) {
      if (value && value.value) value.value = scrubString(value.value);
      for (const frame of value?.stacktrace?.frames ?? []) {
        if (frame.filename) frame.filename = redactUrlSecrets(frame.filename);
        if (frame.abs_path) frame.abs_path = redactUrlSecrets(frame.abs_path);
      }
    }
  }

  scrubValue(event.request, 0);
  scrubValue(event.contexts, 0);
  scrubValue(event.tags, 0);
  scrubValue(event.extra, 0);
  scrubValue(event.user, 0);
  scrubValue(event.breadcrumbs, 0);

  return event;
};

export const safeScrub = (event: ErrorEvent) => {
  try {
    return scrubEvent(event);
  } catch (error) {
    console.error('[sentry] scrubEvent failed; dropping event', error);
    return null;
  }
};

// Expected client errors (404 and other 4xx) are normal traffic, not faults —
// a missing page or a rejected request is the app working as designed, not a
// bug to alert on. statusCode rides on the original Nuxt/H3 exception, so we
// inspect the hint rather than the serialized event.
const isExpectedClientError = (hint?: EventHint) => {
  const error = hint && hint.originalException;
  if (!error || typeof error !== 'object') return false;
  if (!('statusCode' in error)) return false;
  const status = Number(error.statusCode);
  return Number.isFinite(status) && status >= 400 && status < 500;
};

export const beforeSend = (event: ErrorEvent, hint?: EventHint) => {
  if (isExpectedClientError(hint)) return null;
  return safeScrub(event);
};
