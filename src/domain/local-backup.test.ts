import { describe, expect, it } from 'vitest';
import { LOCAL_PROPERTY_KEY, LOCAL_USER_ID, makeLocalProperty } from './local-workspace';
import type { LocalDocument } from '../lib/local-documents';
import type { PropertyWrite } from '../lib/backend';
import { createLocalWorkspaceBackup, LOCAL_BACKUP_FORMAT, parseLocalWorkspaceBackup } from './local-backup';

function memoryStorage(seed: Record<string, unknown> = {}): Storage {
  const values = new Map(Object.entries(seed).map(([key, value]) => [key, JSON.stringify(value)]));
  return {
    get length() { return values.size; }, clear() { values.clear(); }, getItem(key) { return values.get(key) ?? null; },
    key(index) { return [...values.keys()][index] ?? null; }, removeItem(key) { values.delete(key); },
    setItem(key, value) { values.set(key, String(value)); },
  };
}

const propertyDraft: PropertyWrite = {
  branchId: 'ignored', title: 'خانهٔ روشن', address: 'مرکز شهر', type: 'APARTMENT', transaction: 'SALE',
  areaSqm: '95', bedrooms: 2, salePrice: '9500000000', currency: 'IRT',
};

describe('local workspace backup', () => {
  it('round-trips validated local workspace data', async () => {
    const property = makeLocalProperty(propertyDraft, [], new Date('2026-11-22T10:00:00Z'));
    const backup = await createLocalWorkspaceBackup(memoryStorage({ [LOCAL_PROPERTY_KEY]: [property] }), []);
    expect(backup.format).toBe(LOCAL_BACKUP_FORMAT);
    expect(parseLocalWorkspaceBackup(JSON.parse(JSON.stringify(backup))).properties).toEqual([property]);
    expect(parseLocalWorkspaceBackup(backup).documents).toEqual([]);
  });

  it('preserves the exact binary bytes of attached local documents', async () => {
    const bytes = Uint8Array.of(0, 10, 128, 255, 42);
    const document: LocalDocument = {
      id: 'document-1', userId: LOCAL_USER_ID, title: 'قرارداد', filename: 'agreement.pdf',
      mimeType: 'application/pdf', size: bytes.byteLength, category: 'CONTRACT',
      propertyId: null, customerId: null, savedAt: '2026-11-22T10:00:00.000Z', blob: new Blob([bytes], { type: 'application/pdf' }),
    };
    const backup = await createLocalWorkspaceBackup(memoryStorage(), [document]);
    const restored = parseLocalWorkspaceBackup(JSON.parse(JSON.stringify(backup))).documents[0];
    expect([...new Uint8Array(await restored.blob.arrayBuffer())]).toEqual([...bytes]);
  });

  it('rejects unsupported, incomplete, or invalid record backups without returning partial data', () => {
    const base = { format: LOCAL_BACKUP_FORMAT, version: 1, exportedAt: '2026-11-22T10:00:00.000Z', data: { properties: [], customers: [], followUps: [], transactions: [], commissions: [], documents: [] } };
    expect(() => parseLocalWorkspaceBackup({ ...base, version: 99 })).toThrow('قالب یا نسخه');
    expect(() => parseLocalWorkspaceBackup({ ...base, data: { ...base.data, properties: [{ title: 'خراب' }] } })).toThrow('رکورد نامعتبر');
  });

  it('rejects forged document metadata and mismatched binary lengths', () => {
    const base = { format: LOCAL_BACKUP_FORMAT, version: 1, exportedAt: '2026-11-22T10:00:00.000Z', data: { properties: [], customers: [], followUps: [], transactions: [], commissions: [], documents: [] } };
    const document = { id: 'doc-1', userId: 'local-user', title: 'قرارداد', filename: 'contract.pdf', mimeType: 'application/pdf', size: 2, category: 'CONTRACT', propertyId: null, customerId: null, savedAt: '2026-11-22T10:00:00.000Z', dataBase64: 'YQ==' };
    expect(() => parseLocalWorkspaceBackup({ ...base, data: { ...base.data, documents: [document] } })).toThrow('سازگار نیست');
    expect(() => parseLocalWorkspaceBackup({ ...base, data: { ...base.data, documents: [{ ...document, size: 11 * 1024 * 1024 }] } })).toThrow('فراداده');
  });
});
