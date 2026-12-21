export interface CalendarEventInput {
  id: string; // シフトから決まる予定ID（二重登録防止）
  summary: string;
  allDay: boolean;
  // 終日なら date、時刻付きなら dateTime（オフセットなしのローカル日時 "YYYY-MM-DDTHH:MM:00" ＋ timeZone。夏時間はカレンダー側で解決。存在しない・2回ある時刻の検出は dst.ts）
  startDate?: string;
  endDate?: string;
  startDateTime?: string;
  endDateTime?: string;
  timeZone?: string;
}

export type UpsertResult = "created" | "exists" | "updated";

/** Googleカレンダーの差し替え口。mock / google（calendar.app.created） */
export interface CalendarExporter {
  readonly name: string;
  /** 専用「シフト」カレンダーを探す／作る。登録先アカウントも返す */
  ensureCalendar(): Promise<{ calendarId: string; accountEmail: string }>;
  /** 予定IDで照合し、無ければ作る（連打・再開しても重複しない） */
  upsertEvent(calendarId: string, ev: CalendarEventInput): Promise<UpsertResult>;
  deleteCalendar?(calendarId: string): Promise<void>;
}
