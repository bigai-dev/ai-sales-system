import { revalidateTag } from "next/cache";

/**
 * Throw away cached numbers for a tag so the very next page view reads fresh
 * data. (The "default" profile used before served the OLD numbers once more
 * and only refreshed in the background, so screens looked stale after a save.)
 */
export function refreshTag(tag: string): void {
  revalidateTag(tag, { expire: 0 });
}
