import { PWA_AVATARS_CACHE } from '~/shared/pwa-caches';

const addressOf = (id: string) => `/kept-photo/${id}`;

// Raised by each removal, so a download or an upload that is still running when
// the person signs out cannot put their photo back.
let removals = 0;

export const forgetKeptPhoto = async () => {
  removals += 1;
  if (typeof caches === 'undefined') return;
  await caches.delete(PWA_AVATARS_CACHE);
};

const findKept = async (id: string): Promise<Blob | null> => {
  if (typeof caches === 'undefined') return null;
  try {
    const cache = await caches.open(PWA_AVATARS_CACHE);
    const kept = await cache.match(addressOf(id));
    return kept === undefined ? null : await kept.blob();
  } catch (error) {
    console.error('[kept-photo] read failed', error);
    return null;
  }
};

const keep = async (id: string, image: Blob, removalsAtStart: number) => {
  if (typeof caches === 'undefined' || removals !== removalsAtStart) return;
  try {
    const cache = await caches.open(PWA_AVATARS_CACHE);
    await cache.put(addressOf(id), new Response(image));
    for (const request of await cache.keys()) {
      const isOther = new URL(request.url).pathname !== addressOf(id);
      if (isOther) await cache.delete(request);
    }
    if (removals !== removalsAtStart) await caches.delete(PWA_AVATARS_CACHE);
  } catch (error) {
    console.error('[kept-photo] write failed', error);
  }
};

const download = async (): Promise<Blob> => {
  const { url } = await $fetch<{ url: string }>('/api/me/avatar-url');
  const response = await fetch(url);
  if (!response.ok) throw new Error(`photo download: ${response.status}`);
  return response.blob();
};

export const useKeptPhoto = () => {
  const photoUrl = ref<string | null>(null);
  let shownId: string | null = null;
  // Only the latest request may change the screen.
  let turn = 0;
  let isClosed = false;

  const show = (image: Blob | null, id: string | null) => {
    if (photoUrl.value !== null) URL.revokeObjectURL(photoUrl.value);
    photoUrl.value = image === null ? null : URL.createObjectURL(image);
    shownId = id;
  };

  const showKept = async (id: string): Promise<boolean> => {
    const current = ++turn;
    const image = await findKept(id);
    if (current !== turn) return true;
    if (image === null) return false;
    show(image, id);
    return true;
  };

  const showCurrent = async (id: string) => {
    if (shownId === id && photoUrl.value !== null) return;
    if (await showKept(id)) return;
    const current = turn;
    const removalsAtStart = removals;
    try {
      const image = await download();
      if (current !== turn) return;
      show(image, id);
      await keep(id, image, removalsAtStart);
    } catch (error) {
      console.error('[kept-photo] download failed', error);
      if (current === turn) show(null, null);
    }
  };

  // Called when an upload starts; the result is called when it is confirmed.
  const prepareChosen = (image: Blob) => {
    const removalsAtStart = removals;
    return async (id: string) => {
      if (!isClosed) {
        turn += 1;
        show(image, id);
      }
      await keep(id, image, removalsAtStart);
    };
  };

  const drop = async () => {
    turn += 1;
    show(null, null);
    try {
      await forgetKeptPhoto();
    } catch (error) {
      console.error('[kept-photo] removal failed', error);
    }
  };

  onScopeDispose(() => {
    isClosed = true;
    turn += 1;
    show(null, null);
  });

  return { photoUrl, showKept, showCurrent, prepareChosen, drop };
};
