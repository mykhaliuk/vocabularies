import { and, eq, ne } from 'drizzle-orm';
import { entries } from '~/db/schema/entries';
import { media } from '~/db/schema/media';
import {
  contentTypeMatchesKey,
  derivedKeys,
  mintMediaId,
  mintOriginalKey,
  parseOriginalKey,
} from '~/server/utils/media-key';
import { MediaRejection, processMedia } from '~/server/utils/media-process';
import { enqueueMediaProcessing } from '~/server/utils/media-queue';
import { presignPut } from '~/server/utils/storage';
import { useDb } from '~/server/utils/db';
import { loadEntitlements } from './entitlements';
import { isEntryMomentConflict } from '~/server/utils/pg-errors';
import { DOMAIN_ERROR_CODES, DomainError } from './errors';
import type { InferSelectModel } from 'drizzle-orm';
import type { MediaKind } from '~/db/schema/media';
import type { AuthUser } from '~/server/utils/auth';
import type {
  MediaManifest,
  ProcessMediaOptions,
  ProcessMediaResult,
} from '~/server/utils/media-process';

export type MediaRow = InferSelectModel<typeof media>;

const UPLOAD_TTL_SEC = 600;

export interface UploadSlotInput {
  contentType: string;
  sizeBytes: number;
}

// Bound to its entry at mint (createEntry only, whose entry cannot already
// hold a moment) or aimed at one to claim at ready — never both, which the
// `never` arms make a typecheck error rather than a runtime guard.
export type SlotTarget =
  | { entryId?: never; pendingEntryId?: never }
  | { entryId: string; pendingEntryId?: never }
  | { entryId?: never; pendingEntryId: string };

export interface UploadSlot {
  mediaId: string;
  key: string;
  uploadUrl: string;
  maxBytes: number;
}

export interface MintedSlot {
  slot: UploadSlot;
  row: MediaRow;
}

const kindOfContentType = (contentType: string): MediaKind =>
  contentType.startsWith('video/') ? 'video' : 'audio';

const requireUploadRight = (
  user: AuthUser,
  input: UploadSlotInput,
): MediaKind => {
  const kind = kindOfContentType(input.contentType);
  if (kind === 'video' && !user.entitlements.videoUpload) {
    throw new DomainError(
      DOMAIN_ERROR_CODES.videoUploadForbidden,
      'video upload requires a premium plan',
    );
  }

  if (input.sizeBytes > user.entitlements.maxUploadBytes) {
    throw new DomainError(
      DOMAIN_ERROR_CODES.uploadTooLarge,
      `upload exceeds the ${user.entitlements.maxUploadBytes} byte limit`,
    );
  }
  return kind;
};

const signUpload = async (
  user: AuthUser,
  input: UploadSlotInput,
  { mediaId, key }: { mediaId: string; key: string },
): Promise<UploadSlot> => {
  try {
    const uploadUrl = await presignPut(key, input.contentType, {
      kind: 'originals',
      ttlSec: UPLOAD_TTL_SEC,
      contentLength: input.sizeBytes,
    });
    const { maxUploadBytes: maxBytes } = user.entitlements;
    return { mediaId, key, uploadUrl, maxBytes };
  } catch (error) {
    console.error('[domain.media] presign failed', { key, error });
    throw new DomainError(
      DOMAIN_ERROR_CODES.storageUnavailable,
      'storage unavailable',
      { cause: error },
    );
  }
};

export const mintUploadSlot = async (
  user: AuthUser,
  input: UploadSlotInput,
  target: SlotTarget = {},
): Promise<MintedSlot> => {
  const entryId = target.entryId ?? null;
  const pendingEntryId = target.pendingEntryId ?? null;
  const kind = requireUploadRight(user, input);
  const mediaId = mintMediaId();
  const key = mintOriginalKey(user.id, mediaId, input.contentType);
  const slot = await signUpload(user, input, { mediaId, key });

  const db = useDb();
  const [row] = await db
    .insert(media)
    .values({
      id: mediaId,
      entryId,
      pendingEntryId,
      ownerId: user.id,
      kind,
      originalKey: key,
    })
    .returning();
  if (!row) throw new Error('[domain.media] insert returned no row');

  return { slot, row };
};

export const bindUploadOnce = async (
  user: AuthUser,
  input: UploadSlotInput,
  { mediaId, entryId }: { mediaId: string; entryId: string },
): Promise<{ media: MediaRow; upload: UploadSlot | null }> => {
  const kind = requireUploadRight(user, input);
  const originalKey = mintOriginalKey(user.id, mediaId, input.contentType);
  const db = useDb();
  await db.transaction(async (tx) => {
    await tx
      .select({ id: entries.id })
      .from(entries)
      .where(eq(entries.id, entryId))
      .for('key share');
    await tx
      .insert(media)
      .values({ id: mediaId, entryId, ownerId: user.id, kind, originalKey })
      .onConflictDoNothing();
  });
  const [row] = await db
    .select()
    .from(media)
    .where(
      and(
        eq(media.id, mediaId),
        eq(media.ownerId, user.id),
        eq(media.entryId, entryId),
      ),
    )
    .limit(1);
  if (!row || !contentTypeMatchesKey(row.originalKey, input.contentType)) {
    throw new DomainError(
      DOMAIN_ERROR_CODES.entryMomentConflict,
      'entry already has a moment',
    );
  }
  if (row.confirmedAt !== null || row.status !== 'processing') {
    return { media: row, upload: null };
  }
  const key = row.originalKey;
  const upload = await signUpload(user, input, { mediaId, key });
  return { media: row, upload };
};

export const getOwnMedia = async (
  ownerId: string,
  mediaId: string,
): Promise<MediaRow> => {
  const db = useDb();
  const [row] = await db
    .select()
    .from(media)
    .where(and(eq(media.id, mediaId), eq(media.ownerId, ownerId)))
    .limit(1);
  if (!row) {
    throw new DomainError(DOMAIN_ERROR_CODES.mediaNotFound, 'unknown media');
  }
  return row;
};

// Confirm = "the original is in the bucket, start processing". Transport
// has already verified the object (HeadObject) and the key shape; here the
// row is checked for ownership and the job is dispatched. Re-confirming an
// already-processed upload is a no-op — at-least-once friendly.
export const confirmMediaUpload = async (
  ownerId: string,
  mediaId: string,
  key: string,
): Promise<{ status: MediaRow['status']; transport: string | null }> => {
  const row = await getOwnMedia(ownerId, mediaId);
  if (row.status === 'ready' || row.status === 'failed') {
    return { status: row.status, transport: null };
  }
  if (row.confirmedAt === null) {
    await useDb()
      .update(media)
      .set({ confirmedAt: new Date(), updatedAt: new Date() })
      .where(and(eq(media.id, mediaId), eq(media.ownerId, ownerId)));
  }
  const transport = await enqueueMediaProcessing(
    key,
    ownerId,
    processUploadedMedia,
  );
  return { status: 'processing', transport };
};

// Why the claim waits for `ready` rather than mint or confirm: ADR-0009,
// "Replacing an entry's moment". The entries row is locked FIRST so this
// cannot deadlock against DELETE /api/entries/:id, which takes the same two
// locks in that order through its cascade.
const claimPendingEntry = async (
  ownerId: string,
  mediaId: string,
  entryId: string,
) => {
  const db = useDb();
  await db.transaction(async (tx) => {
    const [entry] = await tx
      .select({ id: entries.id, ownerId: entries.ownerId })
      .from(entries)
      .where(eq(entries.id, entryId))
      .for('update')
      .limit(1);

    if (!entry || entry.ownerId !== ownerId) {
      await tx
        .update(media)
        .set({ pendingEntryId: null, updatedAt: new Date() })
        .where(and(eq(media.id, mediaId), eq(media.ownerId, ownerId)));
      if (entry) {
        console.error('[domain.media] pending entry belongs to another user', {
          mediaId,
          entryId,
          mediaOwnerId: ownerId,
          entryOwnerId: entry.ownerId,
        });
      } else {
        console.warn('[domain.media] pending entry gone before claim', {
          mediaId,
          entryId,
        });
      }
      return;
    }

    await tx
      .delete(media)
      .where(
        and(
          eq(media.entryId, entryId),
          eq(media.ownerId, ownerId),
          ne(media.id, mediaId),
        ),
      );
    let bound;
    try {
      bound = await tx
        .update(media)
        .set({ entryId, pendingEntryId: null, updatedAt: new Date() })
        .where(and(eq(media.id, mediaId), eq(media.ownerId, ownerId)))
        .returning({ id: media.id });
    } catch (error) {
      // The entry lock above is what normally makes this unreachable: two
      // claims serialise, and the second deletes the first's row before
      // binding. If the invariant fires anyway, the outcome is PERMANENT —
      // the entry already has its moment — so it must be named rather than
      // escaping as a bare 500 that QStash would retry forever (VKB-137).
      if (isEntryMomentConflict(error)) {
        throw new DomainError(
          DOMAIN_ERROR_CODES.entryMomentConflict,
          'entry already has a moment',
        );
      }
      throw error;
    }
    if (bound.length === 0) {
      throw new Error('[domain.media] pending claim bound no row');
    }
  });
};

// Retries must never regress a ready row (failed→ready self-heals,
// ready→failed would be permanent) — mirrors the manifest no-clobber rule
// in media-process.ts.
const recordMediaReady = async (
  ownerId: string,
  mediaId: string,
  manifest: MediaManifest,
) => {
  const keys = derivedKeys(ownerId, mediaId);
  const db = useDb();
  const updated = await db
    .update(media)
    .set({
      status: 'ready',
      kind: manifest.kind,
      derivativeKey: manifest.kind === 'video' ? keys.video : keys.audio,
      posterKey: manifest.kind === 'video' ? keys.poster : null,
      durationSec: manifest.durationSec,
      width: manifest.width,
      height: manifest.height,
      peaks: manifest.peaks,
      error: null,
      updatedAt: new Date(),
    })
    .where(and(eq(media.id, mediaId), eq(media.ownerId, ownerId)))
    .returning({ id: media.id, pendingEntryId: media.pendingEntryId });
  const row = updated[0];
  if (!row) {
    // Pre-schema spike uploads have manifests but no rows — the outcome is
    // still recorded in R2, so this is loud but not fatal.
    console.warn('[domain.media] ready outcome for unknown row', { mediaId });
    return;
  }
  if (row.pendingEntryId) {
    await claimPendingEntry(ownerId, mediaId, row.pendingEntryId);
  }
};

const recordMediaFailure = async (
  ownerId: string,
  mediaId: string,
  message: string,
) => {
  const db = useDb();
  await db
    .update(media)
    .set({ status: 'failed', error: message, updatedAt: new Date() })
    .where(
      and(
        eq(media.id, mediaId),
        eq(media.ownerId, ownerId),
        ne(media.status, 'ready'),
      ),
    );
};

// The processing job as a domain operation: run the pipeline, then record
// the outcome on the media row. Called by the QStash worker route and, on
// local stages, directly as the inline fallback injected into the queue.
// Transient errors leave the row 'processing' and propagate so the caller
// retries; rejections are terminal and become 'failed'.
//
// `options.force` (VKB-81) passes straight through to processMedia's
// ready-manifest guard, unused today — the QStash worker route never reads
// it off the request body, since a redelivered/retried message must NOT be
// able to force a re-run — but it is the entry point a future deliberate
// reprocess (admin action, CLI) would call with `{ force: true }`.
export const processUploadedMedia = async (
  rawKey: string,
  userId: string,
  options: ProcessMediaOptions = {},
): Promise<ProcessMediaResult> => {
  const { mediaId, key } = parseOriginalKey(rawKey, userId);
  try {
    const manifest = await processMedia(key, userId, options);
    // The slot-mint gate keys off the DECLARED content type; the probe
    // keys off the bytes. A video smuggled under an audio/* declaration
    // (mp4/m4a containers carry both) lands here as kind 'video' — re-check
    // the entitlement on the probed kind so the mint gate cannot be
    // bypassed. Runs on every delivery: an at-least-once redelivery must
    // not resurrect a row this check has failed.
    //
    // The owner load stays inside the branch: audio is the common path (a free
    // user cannot upload video at all), and hoisting it would spend a query
    // per audio upload on a result nothing reads.
    if (manifest.kind === 'video') {
      const owner = await loadEntitlements(userId);
      if (!owner.videoUpload) {
        throw new MediaRejection('video moments require a premium plan');
      }
    }
    await recordMediaReady(userId, mediaId, manifest);
    return manifest;
  } catch (error) {
    if (error instanceof MediaRejection) {
      await recordMediaFailure(userId, mediaId, error.message);
    }
    throw error;
  }
};
