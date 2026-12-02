import { LOCAL_CUSTOMER_KEY, LOCAL_FOLLOW_UP_KEY, LOCAL_PROPERTY_KEY, LOCAL_USER_ID, readLocalCustomers, readLocalFollowUps, readLocalProperties } from './local-workspace';
import { readCommissionRecords, type CommissionRecord } from './finance';
import { readTransactionRecords, type TransactionRecord } from './transactions';
import type { CustomerRecord } from './customers';
import type { FollowUpRecord } from './follow-ups';
import type { Property } from './properties';
import type { LocalDocument, LocalDocumentCategory } from '../lib/local-documents';

export const LOCAL_BACKUP_FORMAT = 'melkino-local-workspace-backup';
export const LOCAL_BACKUP_VERSION = 1;
export const LOCAL_FINANCE_KEY = (userId: string) => `melkino-local-finance-v1:${encodeURIComponent(userId)}`;
export const LOCAL_TRANSACTIONS_KEY = (userId: string) => `melkino-local-transactions-v1:${encodeURIComponent(userId)}`;
export const MAX_BACKUP_BYTES = 80 * 1024 * 1024;
const MAX_DOCUMENT_BYTES = 10 * 1024 * 1024;

type BackupDocument = Omit<LocalDocument, 'blob'> & { dataBase64: string };
export type LocalWorkspaceBackup = {
  format: typeof LOCAL_BACKUP_FORMAT;
  version: typeof LOCAL_BACKUP_VERSION;
  exportedAt: string;
  data: {
    properties: Property[];
    customers: CustomerRecord[];
    followUps: FollowUpRecord[];
    transactions: TransactionRecord[];
    commissions: CommissionRecord[];
    documents: BackupDocument[];
  };
};
export type RestoredLocalWorkspace = Omit<LocalWorkspaceBackup['data'], 'documents'> & { documents: LocalDocument[] };

function makeMemoryStorage(entries: Record<string, unknown>): Storage {
  const data = new Map(Object.entries(entries).map(([key, value]) => [key, JSON.stringify(value)]));
  return {
    get length() { return data.size; },
    clear() { data.clear(); },
    getItem(key) { return data.get(key) ?? null; },
    key(index) { return [...data.keys()][index] ?? null; },
    removeItem(key) { data.delete(key); },
    setItem(key, value) { data.set(key, String(value)); },
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value));
}
function isDateString(value: unknown): value is string {
  return typeof value === 'string' && Number.isFinite(Date.parse(value));
}
function isBackupDocument(value: unknown): value is BackupDocument {
  if (!isRecord(value)) return false;
  return typeof value.id === 'string' && typeof value.userId === 'string'
    && typeof value.title === 'string' && typeof value.filename === 'string'
    && typeof value.mimeType === 'string' && typeof value.size === 'number'
    && Number.isInteger(value.size) && value.size >= 0 && value.size <= MAX_DOCUMENT_BYTES
    && ['CONTRACT', 'IDENTITY', 'PROPERTY', 'OTHER'].includes(String(value.category))
    && (value.propertyId === null || typeof value.propertyId === 'string')
    && (value.customerId === null || typeof value.customerId === 'string')
    && (value.transactionId === undefined || value.transactionId === null || typeof value.transactionId === 'string')
    && isDateString(value.savedAt) && typeof value.dataBase64 === 'string'
    && value.dataBase64.length === 4 * Math.ceil(value.size / 3)
    && /^[A-Za-z0-9+/]*={0,2}$/.test(value.dataBase64);
}

export function parseLocalWorkspaceBackup(raw: unknown, userId = LOCAL_USER_ID): RestoredLocalWorkspace {
  if (!isRecord(raw) || raw.format !== LOCAL_BACKUP_FORMAT || raw.version !== LOCAL_BACKUP_VERSION || !isDateString(raw.exportedAt) || !isRecord(raw.data)) {
    throw new Error('قالب یا نسخهٔ فایل پشتیبان ملکینو معتبر نیست.');
  }
  const data = raw.data;
  if (!Array.isArray(data.properties) || !Array.isArray(data.customers) || !Array.isArray(data.followUps)
    || !Array.isArray(data.transactions) || !Array.isArray(data.commissions) || !Array.isArray(data.documents)) {
    throw new Error('ساختار اطلاعات فایل پشتیبان کامل نیست.');
  }
  const txKey = LOCAL_TRANSACTIONS_KEY(userId);
  const commissionKey = LOCAL_FINANCE_KEY(userId);
  const storage = makeMemoryStorage({
    [LOCAL_PROPERTY_KEY]: data.properties,
    [LOCAL_CUSTOMER_KEY]: data.customers,
    [LOCAL_FOLLOW_UP_KEY]: data.followUps,
    [txKey]: data.transactions,
    [commissionKey]: data.commissions,
  });
  const properties = readLocalProperties(storage);
  const customers = readLocalCustomers(storage);
  const followUps = readLocalFollowUps(storage);
  const transactions = readTransactionRecords(storage, txKey, userId);
  const commissions = readCommissionRecords(storage, commissionKey, userId);
  if (properties.length !== data.properties.length || customers.length !== data.customers.length
    || followUps.length !== data.followUps.length || transactions.length !== data.transactions.length
    || commissions.length !== data.commissions.length) {
    throw new Error('فایل پشتیبان شامل رکورد نامعتبر است؛ هیچ داده‌ای تغییر نکرد.');
  }
  if (!data.documents.every(isBackupDocument)) throw new Error('فراداده یا فایل یکی از اسناد پشتیبان معتبر نیست.');
  const documentIds = new Set(data.documents.map((document) => (document as BackupDocument).id));
  if (documentIds.size !== data.documents.length) throw new Error('شناسهٔ اسناد در فایل پشتیبان تکراری است.');
  const totalBytes = data.documents.reduce((sum, document) => sum + (document as BackupDocument).size, 0);
  if (totalBytes > MAX_BACKUP_BYTES) throw new Error('حجم کل اسناد از سقف بازیابی مرورگر بیشتر است.');
  const documents: LocalDocument[] = data.documents.map(({ dataBase64, ...metadata }) => {
    let binary: string;
    try { binary = atob(dataBase64); } catch { throw new Error('محتوای یکی از اسناد پشتیبان قابل خواندن نیست.'); }
    if (binary.length !== metadata.size) throw new Error(`حجم سند «${metadata.filename}» با اطلاعات پشتیبان سازگار نیست.`);
    const bytes = new Uint8Array(binary.length);
    for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
    return { ...metadata, userId, category: metadata.category as LocalDocumentCategory, blob: new Blob([bytes], { type: metadata.mimeType }) };
  });
  return {
    properties,
    customers,
    followUps,
    transactions: transactions.map((record) => ({ ...record, userId })),
    commissions: commissions.map((record) => ({ ...record, userId })),
    documents,
  };
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(offset, Math.min(offset + chunkSize, bytes.length)));
  }
  return btoa(binary);
}

export async function createLocalWorkspaceBackup(storage: Pick<Storage, 'getItem'>, documents: LocalDocument[], userId = LOCAL_USER_ID): Promise<LocalWorkspaceBackup> {
  const properties = readLocalProperties(storage);
  const customers = readLocalCustomers(storage);
  const followUps = readLocalFollowUps(storage);
  const transactions = readTransactionRecords(storage, LOCAL_TRANSACTIONS_KEY(userId), userId);
  const commissions = readCommissionRecords(storage, LOCAL_FINANCE_KEY(userId), userId);
  if (documents.some((document) => document.size > MAX_DOCUMENT_BYTES)) throw new Error('یکی از اسناد از سقف ۱۰ مگابایت بیشتر است و در پشتیبان گنجانده نشد.');
  if (documents.reduce((total, document) => total + document.size, 0) > MAX_BACKUP_BYTES) throw new Error('حجم اسناد از سقف ۸۰ مگابایت برای پشتیبان مرورگر بیشتر است.');
  const encodedDocuments: BackupDocument[] = await Promise.all(documents.map(async ({ blob, ...document }) => ({
    ...document,
    dataBase64: bytesToBase64(new Uint8Array(await blob.arrayBuffer())),
  })));
  return {
    format: LOCAL_BACKUP_FORMAT,
    version: LOCAL_BACKUP_VERSION,
    exportedAt: new Date().toISOString(),
    data: { properties, customers, followUps, transactions, commissions, documents: encodedDocuments },
  };
}
