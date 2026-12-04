import { normalizeAttractionFields } from './normalizeAttractionFields.js';

export { normalizeAttractionFields } from './normalizeAttractionFields.js';

export function mapAttractionRow(row: Record<string, unknown>) {
  return normalizeAttractionFields(row);
}