import { expect, test } from "vitest";
import type { Draft } from "@/domain/draft";
import { DraftStore, memoryBackend, indexedDbBackend } from "@/lib/draft-store";

const now = new Date("2026-12-10T00:00Z");
function draft(id: string, day: number): Draft {
  return {
    id, months: [], image_key: id, created_at: "2026-12-01T00:00:00Z",
    updated_at: new Date(Date.UTC(2026, 11, day)).toISOString(),
  };
}

test("保存時と読込時に複製し、更新の新しい順に返す", async () => {
  const store = new DraftStore(memoryBackend(), () => now);
  const a = draft("a", 5);
  await store.saveDraft(a);
  a.image_key = null;
  await store.saveDraft(draft("b", 6));
  const loaded = await store.loadDraft("a");
  expect(loaded).toEqual(draft("a", 5));
  loaded!.image_key = null;
  expect(await store.listDrafts()).toEqual([draft("b", 6), draft("a", 5)]);
  expect(() => indexedDbBackend()).toThrow();
});

test("更新から7日で読込・一覧・一括削除のいずれでも画像ごと消す", async () => {
  const backend = memoryBackend();
  const store = new DraftStore(backend, () => now);
  for (const [i, id] of ["a", "b", "c", "d"].entries()) {
    await store.saveDraft(draft(id, i + 1));
    await store.saveImage(id, new Blob([id]));
  }
  expect(await store.loadDraft("a")).toBeNull();
  expect(await store.loadImage("a")).toBeNull();
  expect(await store.purgeExpired()).toBe(2);
  expect(await store.purgeExpired()).toBe(0);
  await store.saveDraft(draft("e", 1));
  expect(await store.listDrafts()).toEqual([draft("d", 4)]);
  expect(await backend.keys()).toEqual(["draft:d", "image:d"]);
});

test("個別削除と全削除", async () => {
  const store = new DraftStore(memoryBackend(), () => now);
  await store.saveDraft(draft("a", 9));
  await store.saveImage("a", new Blob(["jpeg"]));
  expect(await (await store.loadImage("a"))?.text()).toBe("jpeg");
  await store.deleteDraft("a");
  expect(await store.loadDraft("a")).toBeNull();
  expect(await store.loadImage("a")).toBeNull();
  await store.saveDraft(draft("b", 8));
  await store.saveImage("x", new Blob());
  await store.clearAll();
  expect(await store.listDrafts()).toEqual([]);
  expect(await store.loadImage("x")).toBeNull();
});
