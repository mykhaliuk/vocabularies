import { PWA_MOMENTS_CACHE_PREFIX } from '~/shared/pwa-caches';

const SIZE_HEADER = 'x-moment-bytes';
const FOLDER = '/kept-moment/';

const cacheNameOf = (epoch: string) => `${PWA_MOMENTS_CACHE_PREFIX}${epoch}`;
const addressOf = (id: string) => `${FOLDER}${id}`;
const idOf = ({ url }: Request) => new URL(url).pathname.slice(FOLDER.length);

export const canKeepFiles = () => typeof caches !== 'undefined';

export const readMomentFile = async (
  epoch: string,
  id: string,
): Promise<Blob | null> => {
  if (!canKeepFiles()) return null;
  const cacheName = cacheNameOf(epoch);
  const kept = await caches.match(addressOf(id), { cacheName });
  return kept ? kept.blob() : null;
};

export const readMomentSizes = async (epoch: string) => {
  const sizes = new Map<string, number>();
  const name = cacheNameOf(epoch);
  if (!(await caches.has(name))) return sizes;
  const cache = await caches.open(name);
  const requests = await cache.keys();
  const answers = await Promise.all(requests.map((file) => cache.match(file)));
  requests.forEach((request, index) => {
    const size = Number(answers[index]?.headers.get(SIZE_HEADER) ?? 0);
    sizes.set(idOf(request), size);
  });
  return sizes;
};

export const writeMomentFile = async (
  epoch: string,
  id: string,
  file: Blob,
) => {
  const cache = await caches.open(cacheNameOf(epoch));
  const headers = {
    'content-type': file.type,
    [SIZE_HEADER]: String(file.size),
  };
  await cache.put(addressOf(id), new Response(file, { headers }));
};

export const removeMomentFiles = async (epoch: string, ids: string[]) => {
  if (ids.length === 0) return;
  const cache = await caches.open(cacheNameOf(epoch));
  await Promise.all(ids.map((id) => cache.delete(addressOf(id))));
};

export const deleteMomentCache = (epoch: string) =>
  caches.delete(cacheNameOf(epoch));

export const listMomentCaches = async (): Promise<string[]> => {
  if (!canKeepFiles()) return [];
  const names = await caches.keys();
  return names.filter((name) => name.startsWith(PWA_MOMENTS_CACHE_PREFIX));
};

export const deleteMomentCachesExcept = async (
  epoch: string | null,
  names: string[],
) => {
  const kept = epoch === null ? null : cacheNameOf(epoch);
  const others = names.filter((name) => name !== kept);
  await Promise.all(others.map((name) => caches.delete(name)));
};
