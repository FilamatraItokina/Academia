import { buildPaginatedResult, type PaginatedResult } from '../../shared/pagination.ts';
import * as auditRepo from './audit.repository.ts';
import type { ListAuditLogsQuery } from './audit.schema.ts';
import type { AuditLogInput, AuditLogItem } from './audit.types.ts';

const SENSITIVE_KEY_PATTERN = /(password|passwordhash|secret|token|authorization|apikey|api_key|credential|passphrase|medicalnotes|medical_notes)/i;
const MAX_REDACT_DEPTH = 6;

export function redactAuditDetails(value: unknown, depth = 0): unknown {
  if (depth > MAX_REDACT_DEPTH || value === null || value === undefined) {
    return value;
  }
  if (Array.isArray(value)) {
    return value.map((item) => redactAuditDetails(item, depth + 1));
  }
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
      if (SENSITIVE_KEY_PATTERN.test(key)) {
        out[key] = '[REDACTED]';
      } else {
        out[key] = redactAuditDetails(entry, depth + 1);
      }
    }
    return out;
  }
  return value;
}

export async function recordAuditEvent(input: AuditLogInput): Promise<void> {
  try {
    const sanitizedDetails =
      input.details && typeof input.details === 'object'
        ? (redactAuditDetails(input.details) as Record<string, unknown>)
        : input.details;
    await auditRepo.createAuditLog({
      ...input,
      details: sanitizedDetails,
    });
  } catch (err) {
    console.error('Non-blocking audit error:', err);
  }
}

export async function listAuditLogs(
  query: ListAuditLogsQuery
): Promise<PaginatedResult<AuditLogItem>> {
  const { items, total } = await auditRepo.findAuditLogs(query);
  return buildPaginatedResult(items, total, query.page, query.limit);
}
