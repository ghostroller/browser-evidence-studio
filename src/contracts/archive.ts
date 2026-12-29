export interface ArchiveRef {
  id: string;
  runId: string;
  projectId: string;
  profileId: string;
  executionId?: string;
  version: string;
  inputHash: string;
}

export const archivePageSize = 20;
export const archiveFilters = ['全部记录', '有截图', '无截图', '异常记录', '重复编号'] as const;
export interface ArchiveQuery {
  kind: 'rows';
  page: number;
  search: string;
  dataset: string | null;
  filter: (typeof archiveFilters)[number];
  relatedTo?: number;
  issuePage?: number;
}
export const archiveFormats = ['xlsx', 'csv', 'json', 'sqlite', 'images'] as const;
export type ArchiveFormat = (typeof archiveFormats)[number];
export type ArchiveAction =
  | ArchiveQuery
  | { kind: 'image'; ordinal: number; digest: string }
  | { kind: 'export'; format: ArchiveFormat };
export interface ArchiveRequest {
  ref: ArchiveRef;
  action: ArchiveAction;
}

export interface ArchiveRow {
  ordinal: number;
  id: string | null;
  dataset: string;
  image: string | null;
  error: string | null;
  duplicate: boolean;
  fields: { name: string; value: string }[];
  more: boolean;
}
export interface ArchiveIssue {
  kind: '漏项' | '重复' | '记录异常' | '采集异常';
  id: string | null;
  ordinal: number | null;
  reason: string;
}
export interface ArchiveChecks {
  records: number;
  duplicates: number;
  missing: number | null;
  failures: number;
  noData: number;
  nullData: number;
  emptyText: number;
  images: number;
  missingImages: number;
  issues: ArchiveIssue[];
}
export interface ArchivePage {
  kind: 'rows';
  checks: ArchiveChecks;
  datasets: { name: string; count: number }[];
  rows: ArchiveRow[];
  total: number;
  selected?: ArchiveRow & { content: string | null; truncated: boolean };
}
export type ArchiveResponse =
  | ArchivePage
  | { kind: 'image'; ordinal: number; digest: string; png: string }
  | { kind: 'export'; directory: string | null; format: ArchiveFormat };
