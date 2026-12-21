import { describe, expect, it } from "vitest";
import { countDescendantsByPost } from "./post-descendants.js";
import { MAX_POST_CHAIN_DEPTH, type Post } from "./post.js";
import { createObjectId, type ObjectId } from "../value-objects/object-id.js";

const id = (n: number): ObjectId => {
  const parsed = createObjectId(n.toString(16).padStart(24, "0"));
  if (!parsed.ok) throw parsed.error;
  return parsed.value;
};
const tripId = id(1);
const post = (n: number, parent: number | null): Post => ({ id: id(n), tripId, authorId: id(2),
  createdAt: new Date("2026-10-04T12:00:00.000Z"), description: "Recuerdo", mapsUrl: null,
  activityId: null, transportId: null, parentPostId: parent === null ? null : id(parent) });

describe("countDescendantsByPost", () => {
  it("counts direct children", () => {
    const counts = countDescendantsByPost([post(10, null), post(11, 10), post(12, 10)]);
    expect(counts.get(id(10))).toBe(2);
    expect(counts.get(id(11))).toBe(0);
    expect(counts.get(id(12))).toBe(0);
  });

  it("counts grandchildren and branches of the whole subtree", () => {
    // A(10) -> B(11) -> C(12); B(11) -> D(13)
    const counts = countDescendantsByPost([post(10, null), post(11, 10), post(12, 11), post(13, 11)]);
    expect(counts.get(id(10))).toBe(3);
    expect(counts.get(id(11))).toBe(2);
    expect(counts.get(id(12))).toBe(0);
    expect(counts.get(id(13))).toBe(0);
  });

  it("gives 0 to a leaf and to a post whose parent is missing from the list", () => {
    const counts = countDescendantsByPost([post(20, 99)]);
    expect(counts.get(id(20))).toBe(0);
    expect(counts.has(id(99))).toBe(false);
  });

  it("does not hang on a cycle and counts each post of the cycle once at most", () => {
    const counts = countDescendantsByPost([post(30, 31), post(31, 30), post(32, 30)]);
    expect(counts.get(id(30))).toBeLessThanOrEqual(2);
    expect(counts.get(id(31))).toBeLessThanOrEqual(2);
    expect(counts.get(id(32))).toBe(0);
  });

  it("walks a chain deeper than the supported bound without exploding", () => {
    const depth = MAX_POST_CHAIN_DEPTH + 5;
    const posts = [post(100, null), ...Array.from({ length: depth }, (_, index) => post(101 + index, 100 + index))];
    const counts = countDescendantsByPost(posts);
    expect(counts.get(id(100))).toBe(depth);
    expect(counts.get(id(100 + depth))).toBe(0);
  });
});
