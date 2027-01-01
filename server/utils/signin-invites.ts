const EVERY_ADDRESS = '*';
const PRODUCTION = 'production';
const ADDRESS_SEPARATOR = /[\s,;]+/;

export const isInvitedAddress = (email: string): boolean => {
  const setting = process.env.SIGNIN_INVITED_EMAILS?.trim();
  if (!setting) return process.env.APP_ENV !== PRODUCTION;
  if (setting === EVERY_ADDRESS) return true;
  return setting.toLowerCase().split(ADDRESS_SEPARATOR).includes(email);
};
