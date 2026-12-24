export const OWNER_HEADER = 'x-vocabu-owner';
export const OWNER_MISMATCH = 'OWNER_MISMATCH';

const toHex = (bytes: ArrayBuffer) =>
  Array.from(new Uint8Array(bytes), (byte) =>
    byte.toString(16).padStart(2, '0'),
  ).join('');

export const hashOwner = async (email: string): Promise<string> => {
  const bytes = new TextEncoder().encode(email.trim().toLowerCase());
  return toHex(await crypto.subtle.digest('SHA-256', bytes));
};
