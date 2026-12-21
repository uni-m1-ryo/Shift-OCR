// ブラウザ側のサービスの配線（docs/DESIGN.md「サービスの配線」）。
// 保存先は端末またはサーバー。下書きは端末に保存する。
// 画面からは必ずここを通して使い、アダプターを直接 new しない（差し替えをここ1か所にする）。
import { LocalMockCalendar } from "@/adapters/calendar/local-mock";
import { GoogleCalendarExporter } from "@/adapters/calendar/google";
import { getToken } from "@/lib/google-token";
import type { CalendarEventInput, CalendarExporter } from "@/ports/calendar";
import { LocalRepository } from "@/adapters/repo/local";
import { ServerRepository } from "@/adapters/repo/server-client";
import { DEFAULT_SETTINGS, DEFAULT_SUB_LABEL_RULES } from "@/domain/defaultLegend";
import type { Legend } from "@/domain/types";
import { DraftStore, indexedDbBackend } from "@/lib/draft-store";
import { syncLocalOwner as syncOwner } from "@/lib/account";
import { LAST_CROP_KEY } from "@/lib/scan";
import type { ReviewContext } from "@/lib/review";
import type { Repository } from "@/ports/repository";

let draftStore: DraftStore | null = null;
let repository: LocalRepository | null = null;
let serverRepository: ServerRepository | null = null;
export const isServerBackend = () => process.env.NEXT_PUBLIC_DATA_BACKEND === "server";

function assertBrowser() {
  if (typeof window === "undefined") throw new Error("ブラウザ専用の機能です");
}

export function getDraftStore(): DraftStore {
  assertBrowser();
  return (draftStore ??= new DraftStore(indexedDbBackend()));
}

export function getRepository(): Repository & { clearAll(): Promise<void> } {
  assertBrowser();
  if (isServerBackend()) return (serverRepository ??= new ServerRepository());
  if (process.env.NEXT_PUBLIC_DATA_BACKEND === "supabase") throw new Error("Supabase の保存は未実装です（M1はモックで動かす）");
  return getLocalRepository();
}

function getLocalRepository() {
  return (repository ??= new LocalRepository(window.localStorage));
}

let seeding: Promise<void> | null = null;

/**
 * 端末に凡例が無ければ、サーバーから初期値を受け取って保存する（初回だけ）。
 * 本物の凡例は git に入れずサーバーの環境変数に置くため（docs/DESIGN.md「凡例の初期値」）。
 * 失敗しても止めない（コード内の架空の初期値で動き、次の呼び出しで再試行する）。
 */
export function ensureInitialLegend(): Promise<void> {
  if (isServerBackend()) return Promise.resolve();
  assertBrowser();
  getRepository(); // 生成を済ませる
  const repo = repository!;
  if (repo.hasStoredLegend()) return Promise.resolve();
  return (seeding ??= (async () => {
    try {
      const res = await fetch("/api/legend/initial", { cache: "no-store" });
      if (!res.ok) return;
      const body = await res.json() as { legend?: Legend };
      if (body.legend && typeof body.legend === "object") await repo.seedLegend(body.legend);
    } catch {
      // オフラインなど。次の呼び出しで再試行する。
    } finally {
      seeding = null;
    }
  })());
}

/** 確認画面の再計算に使う凡例・規則・設定 */
export async function loadReviewContext(): Promise<ReviewContext> {
  await ensureInitialLegend();
  const repo = getRepository();
  const [legend, settings] = await Promise.all([repo.getLegend(), repo.getSettings()]);
  return { legend, settings, rules: DEFAULT_SUB_LABEL_RULES };
}

/** 端末内のデータをすべて消す（設定画面の「データ削除」、ログアウト時） */
export async function clearLocalData(): Promise<void> {
  const server = isServerBackend();
  await Promise.all([getDraftStore().clearAll(), (server ? getLocalRepository() : getRepository()).clearAll()]);
  if (server) localStorage.removeItem(LAST_CROP_KEY);
}

const OWNER_KEY = "shiftocr.owner";

export async function syncLocalOwner(userId: string): Promise<void> {
  if (!isServerBackend()) return;
  await syncOwner(userId, {
    readOwner: () => localStorage.getItem(OWNER_KEY),
    writeOwner: id => localStorage.setItem(OWNER_KEY, id),
    clearLocalData,
  });
}

export function newId(): string {
  return crypto.randomUUID();
}

let calendar: LocalMockCalendar | null = null;
export const isMockCalendar = () => process.env.NEXT_PUBLIC_CALENDAR_BACKEND !== "google";

export function getCalendarExporter(timeZone = DEFAULT_SETTINGS.timezone): CalendarExporter & {
  listEvents?(): CalendarEventInput[];
  clear?(): void;
} {
  assertBrowser();
  if (!isMockCalendar()) {
    const repo = getRepository();
    return new GoogleCalendarExporter({
      getToken, timeZone, fetch: window.fetch.bind(window),
      loadRef: async () => (await repo.getSettings()).google_calendar ?? null,
      saveRef: async ref => repo.saveSettings({ ...await repo.getSettings(), google_calendar: ref }),
    });
  }
  return (calendar ??= new LocalMockCalendar(window.localStorage));
}
