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
}
export type ArchiveAction = ArchiveQuery | { kind: 'image'; ordinal: number; digest: string };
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
export interface ArchivePage {
  kind: 'rows';
  datasets: { name: string; count: number }[];
  rows: ArchiveRow[];
  total: number;
  selected?: ArchiveRow & { content: string | null; truncated: boolean };
}
export type ArchiveResponse =
  ArchivePage | { kind: 'image'; ordinal: number; digest: string; png: string };
