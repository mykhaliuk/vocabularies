#!/usr/bin/env node

const SETTING = 'SIGNIN_INVITED_EMAILS';
const isProduction = process.env.VERCEL_ENV === 'production';
const isSet = Boolean(process.env[SETTING]?.trim());

if (isProduction && !isSet) {
  console.error(
    `\n[signin-gate] REFUSING TO BUILD: ${SETTING} is missing\n` +
      '\n' +
      'Production must say who can sign in. Set the variable to the invited\n' +
      'addresses, with commas between them, or to * to open sign-in for\n' +
      'everybody. See docs/runbooks/release.md.\n',
  );
  process.exit(1);
}

console.log(
  isProduction
    ? '[signin-gate] the invited addresses are set ✓'
    : '[signin-gate] not a production build — nothing to check.',
);
