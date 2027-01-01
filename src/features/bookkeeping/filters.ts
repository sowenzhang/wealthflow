import type { LedgerFilter } from '../../domain/ledgerReview';

export type ReviewFilter = Required<Pick<LedgerFilter, 'tagIds' | 'tagMode' | 'excludeTagIds'>> & { categoryId?: string; day?: string };

export const emptyReviewFilter: ReviewFilter = { tagIds: [], tagMode: 'any', excludeTagIds: [] };

export function hasActiveFilter(filter: ReviewFilter) {
  return Boolean(filter.categoryId || filter.day || filter.tagIds.length || filter.excludeTagIds.length);
}
