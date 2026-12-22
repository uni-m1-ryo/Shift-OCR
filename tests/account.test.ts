import { describe, expect, it, vi } from "vitest";
import { guardTarget, signOutAndClear, syncLocalOwner } from "@/lib/account";

describe("syncLocalOwner", () => {
  function storage(owner: string | null) {
    return {
      readOwner: () => owner,
      writeOwner: vi.fn(),
      clearLocalData: vi.fn(async () => {}),
    };
  }

  it("同じ持ち主ならデータも記録も変えない", async () => {
    const local = storage("a");
    await syncLocalOwner("a", local);
    expect(local.clearLocalData).not.toHaveBeenCalled();
    expect(local.writeOwner).not.toHaveBeenCalled();
  });

  it.each(["b", null])("持ち主が %s なら消去後に記録する", async owner => {
    const local = storage(owner);
    await syncLocalOwner("a", local);
    expect(local.clearLocalData).toHaveBeenCalledBefore(local.writeOwner);
    expect(local.writeOwner).toHaveBeenCalledWith("a");
  });

  it("消去に失敗したら持ち主を変えない", async () => {
    const local = storage("b");
    local.clearLocalData.mockRejectedValue(new Error("消去失敗"));
    await expect(syncLocalOwner("a", local)).rejects.toThrow("消去失敗");
    expect(local.writeOwner).not.toHaveBeenCalled();
  });
});

describe("signOutAndClear", () => {
  it("ログアウトしてから消去する", async () => {
    const signOut = vi.fn(async () => ({ error: null }));
    const clearLocalData = vi.fn(async () => {});
    expect(await signOutAndClear({ signOut, clearLocalData })).toBe("ok");
    expect(signOut).toHaveBeenCalledBefore(clearLocalData);
  });

  for (const [label, signOut] of [
    ["error", async () => ({ error: new Error() })],
    ["例外", async () => { throw new Error(); }],
  ] as const) {
    it(`ログアウト失敗時は消去しない（${label}）`, async () => {
      const clearLocalData = vi.fn(async () => {});
      expect(await signOutAndClear({ signOut, clearLocalData })).toBe("signout_failed");
      expect(clearLocalData).not.toHaveBeenCalled();
    });
  }

  it("アカウント削除後はログアウトに失敗しても消去する", async () => {
    const clearLocalData = vi.fn(async () => {});
    const signOut = async () => { throw new Error(); };
    expect(await signOutAndClear({ signOut, clearLocalData, accountDeleted: true })).toBe("ok");
    expect(clearLocalData).toHaveBeenCalledOnce();
  });

  it("消去の失敗を区別する", async () => {
    const signOut = async () => ({ error: null });
    const clearLocalData = async () => { throw new Error(); };
    expect(await signOutAndClear({ signOut, clearLocalData })).toBe("cleanup_failed");
  });
});

it("guardTarget はログイン、プライバシー、共有の画面だけを除外する", () => {
  expect(guardTarget("/share")).toBe(false);
  expect(guardTarget("/share/other")).toBe(true);
  expect(guardTarget("/login")).toBe(false);
  expect(guardTarget("/privacy")).toBe(false);
  for (const path of ["/", "/settings", "/login/other", "/new"]) expect(guardTarget(path)).toBe(true);
});
