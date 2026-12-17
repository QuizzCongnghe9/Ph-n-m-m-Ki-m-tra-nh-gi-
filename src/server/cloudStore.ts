import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { DatabaseSync, SQLInputValue } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { getApp, getApps, initializeApp } from 'firebase-admin/app';
import { FieldValue, getFirestore, type Firestore } from 'firebase-admin/firestore';
import {
  drainCloudMutations,
  getStoreDb,
  getUploadsDir,
  setPersistedSessionSecret,
  type CloudDomain,
  type CloudMutationEvent,
} from './store.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const firebaseConfigPath = path.resolve(__dirname, '..', '..', 'firebase-applet-config.json');
const firebaseConfig = JSON.parse(fs.readFileSync(firebaseConfigPath, 'utf8')) as {
  projectId: string;
  firestoreDatabaseId?: string;
};

const adminApp = getApps().length
  ? getApp()
  : initializeApp({ projectId: firebaseConfig.projectId });

const adminDb: Firestore =
  firebaseConfig.firestoreDatabaseId && firebaseConfig.firestoreDatabaseId !== '(default)'
    ? getFirestore(adminApp, firebaseConfig.firestoreDatabaseId)
    : getFirestore(adminApp);

interface DomainConfig {
  table: string;
  pk: string;
  collection: string;
  columns: readonly string[];
}

const DOMAIN_CONFIGS: Record<CloudDomain, DomainConfig> = {
  settings: {
    table: 'app_settings',
    pk: 'key',
    collection: 'server_app_settings',
    columns: ['key', 'value', 'updatedAt'],
  },
  students: {
    table: 'student_accounts',
    pk: 'studentCode',
    collection: 'server_student_accounts',
    columns: [
      'studentCode',
      'displayName',
      'className',
      'schoolName',
      'passwordHash',
      'passwordSalt',
      'active',
      'createdByUid',
      'createdAt',
      'updatedAt',
    ],
  },
  teachers: {
    table: 'teacher_google_accounts',
    pk: 'email',
    collection: 'server_teacher_accounts',
    columns: ['email', 'displayName', 'active', 'addedByUid', 'createdAt', 'updatedAt'],
  },
  exams: {
    table: 'published_exams',
    pk: 'id',
    collection: 'server_exams',
    columns: [
      'id',
      'authorId',
      'title',
      'school',
      'examCode',
      'schoolYear',
      'subject',
      'grade',
      'className',
      'durationMinutes',
      'isPublished',
      'allowAiGeometryDraw',
      'sourceFileName',
      'sectionsJson',
      'createdAt',
      'updatedAt',
    ],
  },
  rooms: {
    table: 'exam_rooms',
    pk: 'id',
    collection: 'server_exam_rooms',
    columns: [
      'id',
      'classKey',
      'className',
      'roomName',
      'description',
      'createdByUid',
      'createdAt',
      'updatedAt',
    ],
  },
  assignments: {
    table: 'class_exam_assignments',
    pk: 'id',
    collection: 'server_class_assignments',
    columns: [
      'id',
      'roomId',
      'classKey',
      'className',
      'examId',
      'startDate',
      'endDate',
      'status',
      'note',
      'assignedByUid',
      'assignedByEmail',
      'createdAt',
      'updatedAt',
      'revokedAt',
    ],
  },
  submissions: {
    table: 'student_submissions',
    pk: 'id',
    collection: 'server_submissions',
    columns: [
      'id',
      'studentCode',
      'studentName',
      'className',
      'examId',
      'examTitle',
      'variantCode',
      'answersJson',
      'mcqScore',
      'tfScore',
      'shortScore',
      'autoTotalScore',
      'maxAutoScore',
      'essayScore',
      'essayMaxScore',
      'essayDetailsJson',
      'essayAttachmentsJson',
      'teacherFeedback',
      'durationSeconds',
      'status',
      'submittedAt',
      'updatedAt',
    ],
  },
  overrides: {
    table: 'essay_grading_overrides',
    pk: 'submissionId',
    collection: 'server_grading_overrides',
    columns: ['submissionId', 'essayScore', 'teacherFeedback', 'essayDetailsJson', 'updatedAt'],
  },
  matrices: {
    table: 'exam_matrices',
    pk: 'id',
    collection: 'server_exam_matrices',
    columns: [
      'id',
      'name',
      'subject',
      'grade',
      'className',
      'semester',
      'sourceFileName',
      'isDefault',
      'unitsJson',
      'createdByUid',
      'createdAt',
      'updatedAt',
    ],
  },
  bank: {
    table: 'question_bank',
    pk: 'id',
    collection: 'server_question_bank',
    columns: [
      'id',
      'matrixId',
      'grade',
      'className',
      'topicName',
      'unitId',
      'unitName',
      'questionType',
      'cognitiveLevel',
      'subItemLevelsJson',
      'learningOutcome',
      'specCode',
      'points',
      'prompt',
      'optionsJson',
      'correctOption',
      'subItemsJson',
      'correctAnswer',
      'solutionGuide',
      'diagramType',
      'sourceExamTitle',
      'createdByUid',
      'createdAt',
      'updatedAt',
    ],
  },
  attachments: {
    table: 'essay_attachments',
    pk: 'id',
    collection: 'server_essay_attachments',
    columns: [
      'id',
      'ownerUid',
      'examId',
      'questionId',
      'submissionId',
      'fileName',
      'mimeType',
      'kind',
      'sizeBytes',
      'storedFileName',
      'extractedText',
      'createdAt',
    ],
  },
};

const ALL_DATA_DOMAINS: CloudDomain[] = [
  'students',
  'teachers',
  'exams',
  'rooms',
  'assignments',
  'submissions',
  'overrides',
  'matrices',
  'bank',
  'attachments',
];

const RESERVED_SETTING_DOCS = new Set(['bootstrap_v1', 'session_secret', 'sync_versions']);
const MAX_INLINE_ATTACHMENT_BYTES = 620 * 1024;
const VERSION_CHECK_THROTTLE_MS = 2500;
const PERMISSION_RETRY_COOLDOWN_MS = 15_000;

export type CloudSyncStatus = 'uninitialized' | 'connected' | 'permission_denied' | 'error';

let cloudStatus: CloudSyncStatus = 'uninitialized';
let lastCloudError = '';
let lastInitAttemptAt = 0;
let lastVersionCheckAt = 0;
let localVersions: Partial<Record<CloudDomain, number>> = {};
let initPromise: Promise<void> | null = null;
let syncPromise: Promise<void> | null = null;

export function getCloudSyncStatus(): {
  status: CloudSyncStatus;
  error: string;
  projectId: string;
} {
  return {
    status: cloudStatus,
    error: lastCloudError,
    projectId: firebaseConfig.projectId,
  };
}

function encodeDocId(pkVal: string): string {
  if (/^[a-zA-Z0-9_-]{1,128}$/.test(pkVal)) {
    return pkVal;
  }
  return `b64_${Buffer.from(pkVal, 'utf8').toString('base64url')}`;
}

function isPermissionDeniedError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err || '');
  const code = (err as { code?: unknown } | null)?.code;
  return (
    code === 7 ||
    code === 'permission-denied' ||
    msg.includes('PERMISSION_DENIED') ||
    msg.includes('Missing or insufficient permissions') ||
    msg.includes('Could not load the default credentials')
  );
}

function buildRowPayload(
  domain: CloudDomain,
  row: Record<string, unknown>
): Record<string, unknown> {
  const cfg = DOMAIN_CONFIGS[domain];
  const payload: Record<string, unknown> = {};
  for (const col of cfg.columns) {
    if (row[col] !== undefined) {
      payload[col] = row[col];
    }
  }
  if (domain === 'attachments' && typeof row.storedFileName === 'string') {
    const sizeBytes = Number(row.sizeBytes) || 0;
    if (sizeBytes > 0 && sizeBytes <= MAX_INLINE_ATTACHMENT_BYTES) {
      try {
        const uploadsDir = getUploadsDir();
        const safeBase = path.basename(row.storedFileName).replace(/[^a-zA-Z0-9._-]/g, '');
        const fullPath = path.resolve(uploadsDir, safeBase);
        if (fullPath.startsWith(uploadsDir + path.sep) && fs.existsSync(fullPath)) {
          payload.fileBase64 = fs.readFileSync(fullPath).toString('base64');
        }
      } catch {
        // Ignore unreadable local attachment
      }
    }
  }
  return payload;
}

function restoreAttachmentFileFromPayload(payload: Record<string, unknown>): void {
  if (
    typeof payload.storedFileName !== 'string' ||
    typeof payload.fileBase64 !== 'string' ||
    !payload.fileBase64
  ) {
    return;
  }
  try {
    const uploadsDir = getUploadsDir();
    const safeBase = path.basename(payload.storedFileName).replace(/[^a-zA-Z0-9._-]/g, '');
    if (!safeBase) return;
    const fullPath = path.resolve(uploadsDir, safeBase);
    if (!fullPath.startsWith(uploadsDir + path.sep)) return;
    if (!fs.existsSync(fullPath)) {
      fs.writeFileSync(fullPath, Buffer.from(payload.fileBase64, 'base64'));
    }
  } catch {
    // Ignore disk write issues
  }
}

async function commitBatchedOps(
  ops: Array<
    | { type: 'set'; collection: string; docId: string; data: Record<string, unknown> }
    | { type: 'delete'; collection: string; docId: string }
  >
): Promise<void> {
  if (ops.length === 0) return;
  const CHUNK_SIZE = 380;
  for (let i = 0; i < ops.length; i += CHUNK_SIZE) {
    const chunk = ops.slice(i, i + CHUNK_SIZE);
    const batch = adminDb.batch();
    for (const op of chunk) {
      const ref = adminDb.collection(op.collection).doc(op.docId);
      if (op.type === 'set') {
        batch.set(ref, op.data);
      } else {
        batch.delete(ref);
      }
    }
    await batch.commit();
  }
}

function replaceLocalDomainRows(
  db: DatabaseSync,
  domain: CloudDomain,
  docs: Array<{ docId: string; data: Record<string, unknown> }>
): void {
  const cfg = DOMAIN_CONFIGS[domain];
  const cols = cfg.columns;
  const placeholders = cols.map(() => '?').join(', ');
  const insertStmt = db.prepare(
    `INSERT OR REPLACE INTO ${cfg.table} (${cols.join(', ')}) VALUES (${placeholders})`
  );

  db.exec('BEGIN IMMEDIATE');
  try {
    if (domain === 'settings') {
      db.prepare(
        `DELETE FROM app_settings WHERE key != 'session_secret'`
      ).run();
    } else {
      db.prepare(`DELETE FROM ${cfg.table}`).run();
    }

    for (const entry of docs) {
      if (domain === 'settings' && RESERVED_SETTING_DOCS.has(entry.docId)) {
        continue;
      }
      const data = entry.data;
      if (!data || data[cfg.pk] === undefined || data[cfg.pk] === null) continue;
      if (domain === 'attachments') {
        restoreAttachmentFileFromPayload(data);
      }
      const values = cols.map((col) => {
        const val = data[col];
        if (val === undefined) return null;
        return val as SQLInputValue;
      });
      insertStmt.run(...values);
    }

    db.exec('COMMIT');
  } catch (err) {
    try {
      db.exec('ROLLBACK');
    } catch {
      // Ignore rollback errors
    }
    throw err;
  }
}

async function pullDomainFromFirestore(db: DatabaseSync, domain: CloudDomain): Promise<void> {
  const cfg = DOMAIN_CONFIGS[domain];
  const snap = await adminDb.collection(cfg.collection).get();
  const docs = snap.docs.map((d) => ({
    docId: d.id,
    data: d.data() as Record<string, unknown>,
  }));
  replaceLocalDomainRows(db, domain, docs);
}

async function ensureCloudSessionSecret(db: DatabaseSync): Promise<void> {
  const secretRef = adminDb.collection('server_app_settings').doc('session_secret');
  const snap = await secretRef.get();
  if (snap.exists) {
    const val = snap.data()?.value;
    if (typeof val === 'string' && val.length >= 32) {
      setPersistedSessionSecret(val);
      return;
    }
  }

  const localRow = db
    .prepare(`SELECT value FROM app_settings WHERE key = 'session_secret'`)
    .get() as { value: string } | undefined;
  const candidate =
    process.env.SESSION_SECRET ||
    (localRow?.value && localRow.value.length >= 32
      ? localRow.value
      : crypto.randomBytes(32).toString('hex'));

  try {
    await secretRef.create({
      key: 'session_secret',
      value: candidate,
      updatedAt: new Date().toISOString(),
    });
    setPersistedSessionSecret(candidate);
  } catch {
    const reRead = await secretRef.get();
    const existingVal = reRead.data()?.value;
    if (typeof existingVal === 'string' && existingVal.length >= 32) {
      setPersistedSessionSecret(existingVal);
    } else {
      setPersistedSessionSecret(candidate);
    }
  }
}

async function bootstrapLocalToFirestore(db: DatabaseSync): Promise<void> {
  const ops: Array<{
    type: 'set';
    collection: string;
    docId: string;
    data: Record<string, unknown>;
  }> = [];

  for (const domain of [...ALL_DATA_DOMAINS, 'settings' as CloudDomain]) {
    const cfg = DOMAIN_CONFIGS[domain];
    const rows = db.prepare(`SELECT * FROM ${cfg.table}`).all() as Array<Record<string, unknown>>;
    for (const row of rows) {
      const pkVal = String(row[cfg.pk] || '');
      if (!pkVal) continue;
      if (domain === 'settings' && RESERVED_SETTING_DOCS.has(pkVal)) continue;
      ops.push({
        type: 'set',
        collection: cfg.collection,
        docId: encodeDocId(pkVal),
        data: buildRowPayload(domain, row),
      });
    }
  }

  await commitBatchedOps(ops);

  const initialVersions: Record<string, number> = {};
  for (const d of [...ALL_DATA_DOMAINS, 'settings' as CloudDomain]) {
    initialVersions[d] = 1;
    localVersions[d] = 1;
  }

  await adminDb
    .collection('server_app_settings')
    .doc('sync_versions')
    .set(initialVersions, { merge: true });

  await adminDb
    .collection('server_app_settings')
    .doc('bootstrap_v1')
    .set({
      completedAt: new Date().toISOString(),
      sourceProject: firebaseConfig.projectId,
    });
}

async function runInitCloudStore(): Promise<void> {
  lastInitAttemptAt = Date.now();
  const db = getStoreDb();

  try {
    const bootstrapRef = adminDb.collection('server_app_settings').doc('bootstrap_v1');
    const bootstrapSnap = await bootstrapRef.get();

    await ensureCloudSessionSecret(db);

    if (!bootstrapSnap.exists) {
      await bootstrapLocalToFirestore(db);
    } else {
      const versionsSnap = await adminDb
        .collection('server_app_settings')
        .doc('sync_versions')
        .get();
      const versionsData = (versionsSnap.data() || {}) as Record<string, unknown>;

      await Promise.all(
        [...ALL_DATA_DOMAINS, 'settings' as CloudDomain].map((d) =>
          pullDomainFromFirestore(db, d)
        )
      );

      for (const d of [...ALL_DATA_DOMAINS, 'settings' as CloudDomain]) {
        const v = Number(versionsData[d]);
        localVersions[d] = Number.isFinite(v) && v > 0 ? v : 1;
      }
    }

    lastVersionCheckAt = Date.now();
    cloudStatus = 'connected';
    lastCloudError = '';
    console.log(
      `[CloudStore] Connected to Firestore (${firebaseConfig.projectId}) — cloud sync active.`
    );
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err || '');
    lastCloudError = msg;
    if (isPermissionDeniedError(err)) {
      cloudStatus = 'permission_denied';
      console.warn(
        '[CloudStore] Firestore IAM permission not yet granted (roles/datastore.user). Running on local SQLite fallback until IAM is enabled.'
      );
    } else {
      cloudStatus = 'error';
      console.warn('[CloudStore] Failed to sync with Firestore on startup:', msg);
    }
  }
}

export async function initCloudStore(): Promise<void> {
  if (initPromise) return initPromise;
  initPromise = runInitCloudStore().finally(() => {
    initPromise = null;
  });
  return initPromise;
}

export async function ensureCloudFresh(
  domains: CloudDomain[] = ALL_DATA_DOMAINS,
  force = false
): Promise<void> {
  if (cloudStatus === 'uninitialized') {
    await initCloudStore();
    return;
  }

  if (cloudStatus === 'permission_denied' || cloudStatus === 'error') {
    if (force || Date.now() - lastInitAttemptAt >= PERMISSION_RETRY_COOLDOWN_MS) {
      await initCloudStore();
    }
    return;
  }

  if (!force && Date.now() - lastVersionCheckAt < VERSION_CHECK_THROTTLE_MS) {
    return;
  }

  if (syncPromise) {
    await syncPromise;
    return;
  }

  syncPromise = (async () => {
    try {
      const versionsSnap = await adminDb
        .collection('server_app_settings')
        .doc('sync_versions')
        .get();
      lastVersionCheckAt = Date.now();
      const versionsData = (versionsSnap.data() || {}) as Record<string, unknown>;
      const db = getStoreDb();

      const staleDomains = domains.filter((d) => {
        const remoteV = Number(versionsData[d]);
        if (!Number.isFinite(remoteV) || remoteV <= 0) return false;
        return localVersions[d] !== remoteV;
      });

      if (staleDomains.length > 0) {
        await Promise.all(
          staleDomains.map(async (d) => {
            await pullDomainFromFirestore(db, d);
            const remoteV = Number(versionsData[d]);
            if (Number.isFinite(remoteV) && remoteV > 0) {
              localVersions[d] = remoteV;
            }
          })
        );
      }
    } catch (err) {
      if (isPermissionDeniedError(err)) {
        cloudStatus = 'permission_denied';
        lastCloudError = err instanceof Error ? err.message : String(err);
      }
    }
  })().finally(() => {
    syncPromise = null;
  });

  await syncPromise;
}

export async function flushCloudMutations(): Promise<void> {
  const events: CloudMutationEvent[] = drainCloudMutations();
  if (events.length === 0) return;

  if (cloudStatus === 'uninitialized') {
    await initCloudStore();
  } else if (
    (cloudStatus === 'permission_denied' || cloudStatus === 'error') &&
    Date.now() - lastInitAttemptAt >= PERMISSION_RETRY_COOLDOWN_MS
  ) {
    await initCloudStore();
  }

  if (cloudStatus !== 'connected') {
    return;
  }

  const db = getStoreDb();
  const reconcileDomains = new Set<CloudDomain>();
  const upsertsByDomain = new Map<CloudDomain, Set<string>>();
  const deletesByDomain = new Map<CloudDomain, Set<string>>();
  const touchedDomains = new Set<CloudDomain>();

  for (const ev of events) {
    touchedDomains.add(ev.domain);
    if (ev.op === 'reconcile' || !ev.pk) {
      reconcileDomains.add(ev.domain);
      continue;
    }
    if (ev.op === 'upsert') {
      deletesByDomain.get(ev.domain)?.delete(ev.pk);
      let set = upsertsByDomain.get(ev.domain);
      if (!set) {
        set = new Set();
        upsertsByDomain.set(ev.domain, set);
      }
      set.add(ev.pk);
    } else if (ev.op === 'delete') {
      upsertsByDomain.get(ev.domain)?.delete(ev.pk);
      let set = deletesByDomain.get(ev.domain);
      if (!set) {
        set = new Set();
        deletesByDomain.set(ev.domain, set);
      }
      set.add(ev.pk);
    }
  }

  const ops: Array<
    | { type: 'set'; collection: string; docId: string; data: Record<string, unknown> }
    | { type: 'delete'; collection: string; docId: string }
  > = [];

  try {
    for (const domain of reconcileDomains) {
      const cfg = DOMAIN_CONFIGS[domain];
      const [remoteSnap, localRows] = [
        await adminDb.collection(cfg.collection).get(),
        db.prepare(`SELECT * FROM ${cfg.table}`).all() as Array<Record<string, unknown>>,
      ];

      const localDocIds = new Set<string>();
      for (const row of localRows) {
        const pkVal = String(row[cfg.pk] || '');
        if (!pkVal) continue;
        if (domain === 'settings' && RESERVED_SETTING_DOCS.has(pkVal)) continue;
        const docId = encodeDocId(pkVal);
        localDocIds.add(docId);
        ops.push({
          type: 'set',
          collection: cfg.collection,
          docId,
          data: buildRowPayload(domain, row),
        });
      }

      for (const remoteDoc of remoteSnap.docs) {
        if (domain === 'settings' && RESERVED_SETTING_DOCS.has(remoteDoc.id)) continue;
        if (!localDocIds.has(remoteDoc.id)) {
          ops.push({
            type: 'delete',
            collection: cfg.collection,
            docId: remoteDoc.id,
          });
        }
      }
    }

    for (const [domain, pks] of upsertsByDomain.entries()) {
      if (reconcileDomains.has(domain)) continue;
      const cfg = DOMAIN_CONFIGS[domain];
      const stmt = db.prepare(`SELECT * FROM ${cfg.table} WHERE ${cfg.pk} = ?`);
      for (const pkVal of pks) {
        if (domain === 'settings' && RESERVED_SETTING_DOCS.has(pkVal)) continue;
        const row = stmt.get(pkVal) as Record<string, unknown> | undefined;
        if (row) {
          ops.push({
            type: 'set',
            collection: cfg.collection,
            docId: encodeDocId(pkVal),
            data: buildRowPayload(domain, row),
          });
        }
      }
    }

    for (const [domain, pks] of deletesByDomain.entries()) {
      if (reconcileDomains.has(domain)) continue;
      const cfg = DOMAIN_CONFIGS[domain];
      for (const pkVal of pks) {
        if (domain === 'settings' && RESERVED_SETTING_DOCS.has(pkVal)) continue;
        ops.push({
          type: 'delete',
          collection: cfg.collection,
          docId: encodeDocId(pkVal),
        });
      }
    }

    await commitBatchedOps(ops);

    if (touchedDomains.size > 0) {
      const versionUpdates: Record<string, unknown> = {};
      for (const domain of touchedDomains) {
        versionUpdates[domain] = FieldValue.increment(1);
        localVersions[domain] = (localVersions[domain] || 1) + 1;
      }
      await adminDb
        .collection('server_app_settings')
        .doc('sync_versions')
        .set(versionUpdates, { merge: true });
      lastVersionCheckAt = Date.now();
    }
  } catch (err) {
    if (isPermissionDeniedError(err)) {
      cloudStatus = 'permission_denied';
      lastCloudError = err instanceof Error ? err.message : String(err);
    } else {
      console.warn(
        '[CloudStore] Failed to flush mutations to Firestore:',
        err instanceof Error ? err.message : String(err)
      );
    }
  }
}

export async function ensureAttachmentRestoredFromCloud(attachmentId: string): Promise<boolean> {
  if (cloudStatus !== 'connected') return false;
  try {
    const snap = await adminDb
      .collection('server_essay_attachments')
      .doc(encodeDocId(attachmentId))
      .get();
    if (!snap.exists) return false;
    const data = snap.data() as Record<string, unknown>;
    restoreAttachmentFileFromPayload(data);
    return true;
  } catch {
    return false;
  }
}

const SNAPSHOT_DOMAINS: CloudDomain[] = [
  'settings',
  'students',
  'teachers',
  'exams',
  'rooms',
  'assignments',
  'submissions',
  'overrides',
  'matrices',
  'bank',
];

export function exportWorkspaceSnapshot(): Record<string, Array<Record<string, unknown>>> {
  const db = getStoreDb();
  const snapshot: Record<string, Array<Record<string, unknown>>> = {};
  for (const domain of SNAPSHOT_DOMAINS) {
    const cfg = DOMAIN_CONFIGS[domain];
    const rows = db.prepare(`SELECT * FROM ${cfg.table}`).all() as Array<Record<string, unknown>>;
    snapshot[domain] = rows
      .filter((row) => {
        const pkVal = String(row[cfg.pk] || '');
        if (!pkVal) return false;
        if (domain === 'settings' && RESERVED_SETTING_DOCS.has(pkVal) && pkVal !== 'session_secret') {
          return false;
        }
        return true;
      })
      .map((row) => buildRowPayload(domain, row));
  }
  return snapshot;
}

export function mergeWorkspaceSnapshot(
  payload: Record<string, unknown>
): { importedCounts: Record<string, number> } {
  const db = getStoreDb();
  const importedCounts: Record<string, number> = {};

  db.exec('BEGIN IMMEDIATE');
  try {
    for (const domain of SNAPSHOT_DOMAINS) {
      const incomingRaw = payload[domain];
      if (!Array.isArray(incomingRaw) || incomingRaw.length === 0) continue;

      const cfg = DOMAIN_CONFIGS[domain];
      const existingRows = db
        .prepare(`SELECT ${cfg.pk} AS pkVal, updatedAt FROM ${cfg.table}`)
        .all() as Array<{ pkVal: unknown; updatedAt?: unknown }>;
      const existingMap = new Map<string, string>();
      for (const ex of existingRows) {
        if (ex.pkVal !== undefined && ex.pkVal !== null) {
          existingMap.set(String(ex.pkVal), typeof ex.updatedAt === 'string' ? ex.updatedAt : '');
        }
      }

      const cols = cfg.columns;
      const placeholders = cols.map(() => '?').join(', ');
      const insertStmt = db.prepare(
        `INSERT OR REPLACE INTO ${cfg.table} (${cols.join(', ')}) VALUES (${placeholders})`
      );

      let count = 0;
      for (const item of incomingRaw) {
        if (!item || typeof item !== 'object') continue;
        const row = item as Record<string, unknown>;
        const pkRaw = row[cfg.pk];
        if (pkRaw === undefined || pkRaw === null || String(pkRaw) === '') continue;
        const pkStr = String(pkRaw);
        if (domain === 'settings' && RESERVED_SETTING_DOCS.has(pkStr) && pkStr !== 'session_secret') {
          continue;
        }

        const existingUpdated = existingMap.get(pkStr);
        const incomingUpdated = typeof row.updatedAt === 'string' ? row.updatedAt : '';
        if (existingUpdated !== undefined) {
          if (domain === 'settings' && pkStr === 'session_secret') {
            // Adopt cloud session_secret only if incoming is older/canonical or valid >= 32 chars and we haven't created newer submissions
            if (!incomingUpdated || incomingUpdated >= existingUpdated) {
              continue;
            }
          } else if (!incomingUpdated || incomingUpdated <= existingUpdated) {
            continue;
          }
        }

        const values = cols.map((col) => {
          const val = row[col];
          if (val === undefined) return null;
          return val as SQLInputValue;
        });
        insertStmt.run(...values);
        if (domain === 'settings' && pkStr === 'session_secret' && typeof row.value === 'string' && row.value.length >= 32) {
          setPersistedSessionSecret(row.value);
        }
        count += 1;
      }
      if (count > 0) {
        importedCounts[domain] = count;
      }
    }

    db.exec('COMMIT');
  } catch (err) {
    try {
      db.exec('ROLLBACK');
    } catch {
      // Ignore rollback errors
    }
    throw err;
  }

  return { importedCounts };
}

