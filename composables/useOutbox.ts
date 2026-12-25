import { OWNER_HEADER, hashOwner } from '~/shared/entry-owner';

export const SEND_LIMIT_MS = 10_000;

export const deviceOutbox = createOutboxStore();

export const readOwner = async () => (await readKeptAccount())?.email ?? null;

export const createOwnerHeaders = async (
  owner: string | null,
): Promise<Record<string, string>> =>
  owner === null ? {} : { [OWNER_HEADER]: await hashOwner(owner) };
