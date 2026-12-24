import type { Env, RetentionPolicy } from "./types";
import { validateProfile } from "./profile";
import { stateStub } from "./state";

export interface EncryptedBackupEnvelope {
  format: "personal-agent-encrypted-backup";
  version: 1;
  kdf: "PBKDF2-SHA256";
  iterations: number;
  salt: string;
  iv: string;
  ciphertext: string;
}

export const BACKUP_CATEGORIES = ["profile", "memory", "personaSummary", "opportunities", "applications", "communications", "services", "policy", "retentionPolicy"] as const;
export type BackupCategory = typeof BACKUP_CATEGORIES[number];

const MAX_CIPHERTEXT_BYTES = 12 * 1024 * 1024;
const MIN_PASSPHRASE_LENGTH = 12;
const MAX_PASSPHRASE_LENGTH = 256;
const DEFAULT_ITERATIONS = 100000;
const ARRAY_LIMITS: Partial<Record<BackupCategory, number>> = { memory: 500, opportunities: 500, applications: 500, communications: 500, services: 100 };

function base64Encode(bytes: Uint8Array): string {
  let binary = "";
  for (let offset = 0; offset < bytes.length; offset += 0x8000) binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000));
  return btoa(binary);
}

function base64Decode(value: string): Uint8Array {
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(value) || value.length % 4 !== 0) throw new Error("backup contains invalid base64 data");
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return bytes;
}

function validatePassphrase(passphrase: unknown): string {
  if (typeof passphrase !== "string" || passphrase.length < MIN_PASSPHRASE_LENGTH || passphrase.length > MAX_PASSPHRASE_LENGTH) throw new Error(`backup passphrase must be ${MIN_PASSPHRASE_LENGTH} to ${MAX_PASSPHRASE_LENGTH} characters`);
  return passphrase;
}

async function deriveKey(passphrase: string, salt: Uint8Array, iterations: number): Promise<CryptoKey> {
  const material = await crypto.subtle.importKey("raw", new TextEncoder().encode(passphrase), "PBKDF2", false, ["deriveKey"]);
  // Copy into an owned ArrayBuffer so TypeScript and WebCrypto agree that the
  // BufferSource cannot be backed by a SharedArrayBuffer.
  const saltBuffer = Uint8Array.from(salt).buffer;
  return crypto.subtle.deriveKey(
    { name: "PBKDF2", salt: saltBuffer, iterations, hash: "SHA-256" },
    material,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"]
  );
}

export async function encryptBackup(data: unknown, passphrase: unknown, iterations = DEFAULT_ITERATIONS): Promise<EncryptedBackupEnvelope> {
  const secret = validatePassphrase(passphrase);
  if (!Number.isInteger(iterations) || iterations !== 100000) throw new Error("invalid backup KDF iterations (Cloudflare Workers supports 100000)");
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveKey(secret, salt, iterations);
  const plaintext = new TextEncoder().encode(JSON.stringify(data));
  const ciphertext = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, plaintext));
  return {
    format: "personal-agent-encrypted-backup", version: 1, kdf: "PBKDF2-SHA256", iterations,
    salt: base64Encode(salt), iv: base64Encode(iv), ciphertext: base64Encode(ciphertext)
  };
}

export async function decryptBackup(envelope: unknown, passphrase: unknown): Promise<unknown> {
  const secret = validatePassphrase(passphrase);
  if (!envelope || typeof envelope !== "object" || Array.isArray(envelope)) throw new Error("encrypted backup must be an object");
  const item = envelope as Record<string, unknown>;
  if (item.format !== "personal-agent-encrypted-backup" || item.version !== 1 || item.kdf !== "PBKDF2-SHA256") throw new Error("unsupported backup format");
  if (!Number.isInteger(item.iterations) || (item.iterations as number) !== 100000) throw new Error("invalid backup KDF iterations (Cloudflare Workers supports 100000)");
  if (typeof item.salt !== "string" || typeof item.iv !== "string" || typeof item.ciphertext !== "string") throw new Error("encrypted backup is missing required fields");
  const salt = base64Decode(item.salt);
  const iv = base64Decode(item.iv);
  const ciphertext = base64Decode(item.ciphertext);
  if (salt.length !== 16 || iv.length !== 12 || ciphertext.length === 0 || ciphertext.length > MAX_CIPHERTEXT_BYTES) throw new Error("encrypted backup field sizes are invalid");
  const key = await deriveKey(secret, salt, item.iterations as number);
  let plaintext: ArrayBuffer;
  try { plaintext = await crypto.subtle.decrypt({ name: "AES-GCM", iv: Uint8Array.from(iv).buffer }, key, Uint8Array.from(ciphertext).buffer); }
  catch { throw new Error("backup decryption failed: wrong passphrase or tampered file"); }
  const text = new TextDecoder("utf-8", { fatal: true }).decode(new Uint8Array(plaintext));
  return JSON.parse(text) as unknown;
}

export function validateRetentionPolicy(value: unknown): RetentionPolicy {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("retention policy must be an object");
  const item = value as Record<string, unknown>;
  for (const field of ["runRetentionDays", "auditRetentionDays", "communicationRetentionDays"] as const) {
    if (!Number.isInteger(item[field]) || (item[field] as number) < 1 || (item[field] as number) > 3650) throw new Error(`${field} must be an integer from 1 to 3650`);
  }
  return { runRetentionDays: item.runRetentionDays as number, auditRetentionDays: item.auditRetentionDays as number, communicationRetentionDays: item.communicationRetentionDays as number };
}

function validatePolicyShape(value: unknown): void {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("policy in backup must be an object");
  const item = value as Record<string, unknown>;
  for (const field of ["minimumMonthlySalaryBDT", "minimumProjectValueBDT"]) {
    if (typeof item[field] !== "number" || !Number.isFinite(item[field]) || (item[field] as number) < 0 || (item[field] as number) > 1000000000) throw new Error(`policy ${field} is invalid`);
  }
  if (!Number.isInteger(item.minimumProjectDurationDays) || (item.minimumProjectDurationDays as number) < 1 || (item.minimumProjectDurationDays as number) > 3650) throw new Error("policy minimumProjectDurationDays is invalid");
  for (const field of ["allowedTopics", "requireApprovalFor"]) {
    const list = item[field];
    if (!Array.isArray(list) || list.length > 30 || list.some((entry) => typeof entry !== "string" || !entry.trim() || entry.length > 300)) throw new Error(`policy ${field} is invalid`);
  }
}

function validatePersonaSummaryShape(value: unknown): void {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("personaSummary in backup must be an object");
  const item = value as Record<string, unknown>;
  if (typeof item.summary !== "string" || item.summary.length > 3000) throw new Error("backup personaSummary summary is invalid");
  if (item.communicationStyle !== undefined && (typeof item.communicationStyle !== "string" || item.communicationStyle.length > 500)) throw new Error("backup personaSummary communicationStyle is invalid");
  for (const field of ["strengthsAndTraits", "prioritiesAndBoundaries"] as const) {
    if (item[field] !== undefined && (!Array.isArray(item[field]) || (item[field] as unknown[]).length > 12 || (item[field] as unknown[]).some((entry) => typeof entry !== "string" || entry.length > 200))) {
      throw new Error(`backup personaSummary ${field} is invalid`);
    }
  }
}

export interface BackupPayload {
  format: "personal-agent-backup-payload";
  version: 1;
  exportedAt: string;
  includedKeys: BackupCategory[];
  excludedKeys: string[];
  data: Partial<Record<BackupCategory, unknown>>;
}

export function validateBackupPayload(input: unknown): { data: Partial<Record<BackupCategory, unknown>>; categories: BackupCategory[] } {
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new Error("backup payload must be an object");
  const payload = input as Record<string, unknown>;
  if (payload.format !== "personal-agent-backup-payload" || payload.version !== 1) throw new Error("unsupported backup payload format");
  if (!payload.data || typeof payload.data !== "object" || Array.isArray(payload.data)) throw new Error("backup payload data must be an object");
  const source = payload.data as Record<string, unknown>;
  const data: Partial<Record<BackupCategory, unknown>> = {};
  const categories: BackupCategory[] = [];
  for (const category of BACKUP_CATEGORIES) {
    if (!(category in source) || source[category] === undefined) continue;
    const value = source[category];
    if (category === "profile") validateProfile(value);
    else if (category === "personaSummary") validatePersonaSummaryShape(value);
    else if (category === "policy") validatePolicyShape(value);
    else if (category === "retentionPolicy") validateRetentionPolicy(value);
    else {
      const limit = ARRAY_LIMITS[category] || 500;
      if (!Array.isArray(value) || value.length > limit) throw new Error(`backup ${category} must be an array of at most ${limit} records`);
      if (value.some((entry) => !entry || typeof entry !== "object" || Array.isArray(entry) || JSON.stringify(entry).length > 20000)) throw new Error(`backup ${category} contains an invalid record`);
    }
    data[category] = value;
    categories.push(category);
  }
  if (!categories.length) throw new Error("backup payload contains no restorable categories");
  return { data, categories };
}

export async function exportBackupPayload(env: Env): Promise<BackupPayload> {
  const response = await stateStub(env).fetch("https://state/data/export");
  if (!response.ok) throw new Error("Could not read state for backup");
  const exported = await response.json<Record<string, unknown>>();
  const data: Partial<Record<BackupCategory, unknown>> = {};
  for (const category of BACKUP_CATEGORIES) if (exported[category] !== undefined) data[category] = exported[category];
  return {
    format: "personal-agent-backup-payload",
    version: 1,
    exportedAt: new Date().toISOString(),
    includedKeys: [...BACKUP_CATEGORIES],
    excludedKeys: ["documents (Google Drive files and metadata)", "auditEvents", "usage", "providerHealth", "agentRuns", "agentJobs", "rateLimits", "loginAttempts", "telegramUpdates"],
    data
  };
}

export async function restoreBackupPayload(env: Env, input: unknown): Promise<{ restored: BackupCategory[] }> {
  const validated = validateBackupPayload(input);
  const response = await stateStub(env).fetch("https://state/backup/restore", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ confirm: "RESTORE", data: validated.data })
  });
  if (!response.ok) throw new Error("Backup restore was rejected by durable state");
  const result = await response.json<{ restored?: string[] }>();
  return { restored: (result.restored || []).filter((key): key is BackupCategory => (BACKUP_CATEGORIES as readonly string[]).includes(key)) };
}
