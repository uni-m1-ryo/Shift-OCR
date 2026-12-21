import type { Flag, OcrResult, ResolvedDay, YearMonth } from "./types";

/** 1か月分の作業中データ（確認・修正画面の状態） */
export interface DraftMonth {
  year_month: YearMonth;
  ocr: OcrResult; // 読み取りの生の結果（変更しない）
  days: ResolvedDay[]; // 凡例変換・検証・ユーザー修正を反映した現在の内容
  monthFlags: Flag[];
  /** 確認済みにした日付（強調された日を1日ずつ確認する用） */
  reviewed_dates: string[];
  /** 「この月の内容で正しい」を押したか。内容を変えると false に戻る */
  month_confirmed: boolean;
  /** year_month_evidence が無いときは、ユーザーが年月を確認するまで false */
  year_month_confirmed: boolean;
  /** 登録する月か（未記入が多い月などを外せる） */
  include: boolean;
}

/** 端末内（IndexedDB）に最長7日置く下書き。元画像（切り出し後JPEG）は別キーに Blob で保存 */
export interface Draft {
  id: string;
  created_at: string; // ISO
  updated_at: string; // ISO
  months: DraftMonth[];
  image_key: string | null; // 切り出し後の画像を引くキー
}

export const DRAFT_TTL_DAYS = 7;
