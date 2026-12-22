export function guardTarget(pathname: string): boolean {
  return pathname !== "/login" && pathname !== "/privacy" && pathname !== "/share";
}

export async function syncLocalOwner(userId: string, storage: {
  readOwner(): string | null;
  writeOwner(id: string): void;
  clearLocalData(): Promise<void>;
}): Promise<void> {
  if (storage.readOwner() === userId) return;
  await storage.clearLocalData();
  storage.writeOwner(userId);
}

export async function signOutAndClear({ signOut, clearLocalData, accountDeleted = false }: {
  signOut(): Promise<{ error?: unknown }>;
  clearLocalData(): Promise<void>;
  accountDeleted?: boolean;
}): Promise<"ok" | "signout_failed" | "cleanup_failed"> {
  // アカウント削除後はセッションも連鎖削除されている。
  try {
    const result = await signOut();
    if (result.error && !accountDeleted) return "signout_failed";
  } catch {
    if (!accountDeleted) return "signout_failed";
  }
  try {
    await clearLocalData();
    return "ok";
  } catch {
    return "cleanup_failed";
  }
}
