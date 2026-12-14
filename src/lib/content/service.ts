import { createHash, randomUUID } from 'node:crypto';
import type { Prisma, PrismaClient } from '@/generated/prisma/client';
import { contentCommand, contentKey, contentPayload, contentDefinitions, type ContentKey } from './schema';
import { defaultContent } from './defaults';
import { visibleContent } from './visibility';
export class ContentError extends Error { constructor(readonly kind: 'forbidden' | 'invalid' | 'conflict' | 'not_found') { super(kind); } }
const versionSelect = { id: true, number: true, payload: true, createdAt: true } as const;
async function owner(tx: Pick<Prisma.TransactionClient, 'user'>, actorId: string) {
  if ((await tx.user.findUnique({ where: { id: actorId }, select: { role: true } }))?.role !== 'ADMIN') throw new ContentError('forbidden');
}
function valid(key: ContentKey, payload: unknown) {
  const result = contentPayload.safeParse(payload);
  if (!result.success || result.data.kind !== contentDefinitions[key].kind) throw new ContentError('invalid'); return result.data;
}
export async function publishedContent(db: Pick<PrismaClient, 'contentDocument'>, key: ContentKey) {
  const doc = await db.contentDocument.findUnique({ where: { key }, select: { published: { select: { payload: true } } } });
  return doc?.published ? visibleContent(valid(key, doc.published.payload)) : defaultContent(key);
}
export async function contentDetail(db: PrismaClient, actorId: string, key: ContentKey) {
  if (!contentKey.safeParse(key).success) throw new ContentError('invalid');
  return db.$transaction(async tx => {
    await owner(tx, actorId);
    const doc = await tx.contentDocument.findUnique({ where: { key }, include: { draft: { select: versionSelect }, published: { select: versionSelect } } });
    const versions = await tx.contentVersion.findMany({ where: { documentKey: key }, orderBy: { number: 'desc' }, take: 50, select: { id: true, number: true, createdAt: true, actions: { where: { type: { in: ['BASELINE', 'PUBLISH', 'ROLLBACK'] } }, take: 1, select: { id: true } } } });
    const actions = await tx.contentAction.findMany({ where: { documentKey: key }, orderBy: { revision: 'desc' }, take: 100, select: { id: true, type: true, versionId: true, revision: true, createdAt: true } });
    return { key, revision: doc?.revision ?? 0, draft: doc?.draft ?? null, published: doc?.published ?? null, defaultPayload: defaultContent(key), versions: versions.map(({ actions, ...version }) => ({ ...version, wasPublished: actions.length > 0 })), actions };
  }, { isolationLevel: 'RepeatableRead' });
}
export async function contentVersionPreview(db: PrismaClient, actorId: string, key: ContentKey, id: string) {
  await owner(db, actorId);
  const row = await db.contentVersion.findFirst({ where: { id, documentKey: key }, select: versionSelect }); if (!row) throw new ContentError('not_found'); return { ...row, payload: valid(key, row.payload) };
}
export async function changeContent(db: PrismaClient, actorId: string, raw: unknown) {
  const parsed = contentCommand.safeParse(raw); if (!parsed.success) throw new ContentError('invalid'); const data = parsed.data;
  if (data.action === 'save') valid(data.key, data.payload);
  const fingerprint = createHash('sha256').update(JSON.stringify([actorId, data])).digest('hex');
  return db.$transaction(async tx => {
    await owner(tx, actorId);
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`content-request:${data.requestKey}`}, 0))`;
    const previous = await tx.contentAction.findUnique({ where: { requestKey: data.requestKey } });
    if (previous) { if (previous.fingerprint !== fingerprint) throw new ContentError('conflict'); return { revision: previous.revision, versionId: previous.versionId }; }
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`content-document:${data.key}`}, 0))`;
    let doc = await tx.contentDocument.findUnique({ where: { key: data.key } });
    if ((doc?.revision ?? 0) !== data.expectedRevision) throw new ContentError('conflict');
    if (!doc) {
      doc = await tx.contentDocument.create({ data: { key: data.key } });
      const baseline = await tx.contentVersion.create({ data: { documentKey: data.key, number: 0, payload: defaultContent(data.key) } });
      await tx.contentAction.create({ data: { documentKey: data.key, versionId: baseline.id, actorId, revision: 0, type: 'BASELINE', requestKey: randomUUID(), fingerprint: createHash('sha256').update(`baseline:${data.key}`).digest('hex') } });
      doc = await tx.contentDocument.update({ where: { key: data.key }, data: { publishedVersionId: baseline.id } });
    }
    const revision = doc.revision + 1; let versionId: string;
    if (data.action === 'save') {
      const version = await tx.contentVersion.create({ data: { documentKey: data.key, number: revision, payload: data.payload } }); versionId = version.id;
      await tx.contentDocument.update({ where: { key: data.key }, data: { revision, draftVersionId: versionId } });
    } else {
      const version = await tx.contentVersion.findFirst({ where: { id: data.versionId, documentKey: data.key }, select: { id: true, payload: true } }); if (!version) throw new ContentError('not_found'); valid(data.key, version.payload);
      if (data.action === 'publish' && (doc.draftVersionId !== version.id || doc.publishedVersionId === version.id)) throw new ContentError('conflict');
      if (data.action === 'rollback' && (doc.publishedVersionId === version.id || !await tx.contentAction.count({ where: { documentKey: data.key, versionId: version.id, type: { in: ['BASELINE', 'PUBLISH', 'ROLLBACK'] } } }))) throw new ContentError('conflict');
      versionId = version.id;
      await tx.contentDocument.update({ where: { key: data.key }, data: { revision, publishedVersionId: versionId, ...(data.action === 'publish' ? { draftVersionId: null } : {}) } });
    }
    await tx.contentAction.create({ data: { documentKey: data.key, versionId, actorId, revision, type: data.action.toUpperCase(), requestKey: data.requestKey, fingerprint } });
    await tx.auditLog.create({ data: { actorId, action: `content.${data.action}`, entityType: 'ContentDocument', entityId: data.key } });
    return { revision, versionId };
  });
}
