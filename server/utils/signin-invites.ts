import { normalizeEmail } from '~/server/utils/auth';

const EVERY_ADDRESS = '*';
const PRODUCTION = 'production';

const readInvitedAddresses = (): string[] | null => {
  const setting = process.env.SIGNIN_INVITED_EMAILS;
  if (setting === undefined || setting.trim() === '') return null;
  return setting.split(',').map(normalizeEmail).filter(Boolean);
};

export const isInvitedAddress = (email: string): boolean => {
  const invited = readInvitedAddresses();
  if (invited === null) return process.env.APP_ENV !== PRODUCTION;
  return invited.includes(EVERY_ADDRESS) || invited.includes(email);
};
