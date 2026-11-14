import type { Post } from "./post.js";
import type { ObjectId } from "../value-objects/object-id.js";

/**
 * How many memories continue each post, counting the whole subtree (children, grandchildren and every branch), not only the direct
 * children. Pure projection of the posts already read: nothing is persisted, so relinking or deleting a memory only changes the next
 * count. Each post is resolved once and memoized (O(n)); the walk uses an explicit stack, so a chain deeper than
 * `MAX_POST_CHAIN_DEPTH` (data that the save rules do not allow) is counted without overflowing the call stack, and a cycle in stored
 * data stops instead of hanging (the posts of the cycle count only the part already resolved).
 */
export const countDescendantsByPost = (posts: readonly Post[]): Map<ObjectId, number> => {
  const children = new Map<ObjectId, Post[]>();
  for (const post of posts) {
    if (post.parentPostId == null) continue;
    const siblings = children.get(post.parentPostId);
    if (siblings === undefined) children.set(post.parentPostId, [post]); else siblings.push(post);
  }
  const counts = new Map<ObjectId, number>(), onStack = new Set<ObjectId>();
  for (const root of posts) {
    if (counts.has(root.id)) continue;
    const stack: { post: Post; expanded: boolean }[] = [{ post: root, expanded: false }];
    while (stack.length > 0) {
      const frame = stack[stack.length - 1]!;
      const own = children.get(frame.post.id) ?? [];
      if (!frame.expanded) {
        frame.expanded = true;
        onStack.add(frame.post.id);
        // A child already counted (or on this path: a cycle) is not expanded again.
        for (const child of own) if (!counts.has(child.id) && !onStack.has(child.id)) stack.push({ post: child, expanded: false });
        continue;
      }
      stack.pop();
      onStack.delete(frame.post.id);
      // A child still on the path is a back edge of a cycle: it is an ancestor, never a descendant.
      counts.set(frame.post.id, own.filter((child) => !onStack.has(child.id))
        .reduce((total, child) => total + 1 + (counts.get(child.id) ?? 0), 0));
    }
  }
  return counts;
};
