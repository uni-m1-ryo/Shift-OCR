"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import type { Draft } from "@/domain/draft";
import type { ScheduleRecord } from "@/ports/repository";
import { summarizeMonth } from "@/lib/review-view";
import { getDraftStore, getRepository, isMockCalendar, isServerBackend } from "@/lib/services";
import { createShare } from "@/lib/share-client";
import { describeHistory } from "@/lib/settings-form";
import { AccountMenu } from "./account-menu";

const panel = "grid min-w-0 content-start gap-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm";
const row = "flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 pt-4";
const primary = "rounded-xl bg-teal-700 px-4 py-3 text-center font-bold text-white hover:bg-teal-800";

function ShareButton({ scheduleId }: { scheduleId: string }) {
  const [url, setUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  async function issue() {
    setBusy(true);
    setMessage("");
    try {
      setUrl(await createShare(scheduleId));
    } catch {
      setMessage("共有リンクを作れませんでした。");
    } finally {
      setBusy(false);
    }
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
      setMessage("コピーしました。");
    } catch {
      setMessage("リンクを選択してコピーしてください。");
    }
  }

  return <div className="grid w-full min-w-0 gap-2">
    {url ? <>
      <div className="flex gap-2">
        <input aria-label="共有リンク" readOnly value={url} onFocus={e => e.target.select()}
          className="min-w-0 flex-1 rounded-lg border border-slate-300 p-2" />
        <button className={primary} onClick={copy}>コピー</button>
      </div>
      <p className="text-sm">7日間有効。あとから表示はできません。無効にするには<Link
        href="/settings" className="font-bold text-teal-700 underline">設定へ</Link></p>
    </> : <button className="justify-self-start font-bold text-teal-700 disabled:opacity-50"
      disabled={busy} onClick={issue}>共有リンクを作る</button>}
    {message && <p role="status">{message}</p>}
  </div>;
}

export default function Home() {
  const [drafts, setDrafts] = useState<Draft[] | null>();
  const [records, setRecords] = useState<ScheduleRecord[] | null>();
  useEffect(() => {
    let active = true;
    async function loadDrafts() {
      const list = await getDraftStore().listDrafts();
      if (active) setDrafts(list);
    }
    async function loadRecords() {
      const list = await getRepository().listSchedules();
      if (active) setRecords(list.filter(s => s.status === "confirmed")
        .sort((a, b) => (b.confirmed_at ?? "").localeCompare(a.confirmed_at ?? "")));
    }
    loadDrafts().catch(() => { if (active) setDrafts(null); });
    loadRecords().catch(() => { if (active) setRecords(null); });
    return () => { active = false; };
  }, []);

  const loading = <p role="status">読み込み中…</p>;
  const error = <p role="alert" className="text-red-800">読み込めません。ブラウザの保存設定を確認してください。</p>;
  return <main className="mx-auto grid max-w-3xl gap-5 px-4 py-8 text-slate-900 tabular-nums">
    <AccountMenu />
    <h1 className="text-2xl font-bold">シフトOCR</h1>
    <Link className={primary + " text-lg"} href="/scan">新しく読み取る</Link>
    <section className={panel}>
      <h2 className="text-xl font-bold">作業中の下書き</h2>
      <p className="text-sm text-slate-600">下書きと切り出し画像は最終更新から7日で自動削除されます。</p>
      {drafts === undefined ? loading : drafts === null ? error : !drafts.length ?
        <p>下書きはありません。「新しく読み取る」からシフト表を選んでください。</p> :
        drafts.map(d => {
          const included = d.months.filter(m => m.include);
          const ready = included.length > 0 && included.every(m => m.month_confirmed);
          const count = included.reduce((sum, m) => sum + summarizeMonth(m).needsReview, 0);
          return <div key={d.id} className={row}>
            <div className="grid gap-1">
              <strong>{d.months.map(m => m.year_month).join("、")}</strong>
              <span className="text-sm text-slate-600">更新 {describeHistory(d.updated_at)} UTC</span>
              <span>{ready ? "確定済み" : included.length ? "未確定" : "登録対象なし"}　要確認 {count}件</span>
            </div>
            <Link prefetch={false} href={(ready ? "/export/" : "/review/") + encodeURIComponent(d.id)}
              className={primary}>{ready ? "登録へ" : "確認・修正へ"}</Link>
          </div>;
        })}
    </section>
    <section className={panel}>
      <h2 className="text-xl font-bold">登録済み</h2>
      {records === undefined ? loading : records === null ? error : !records.length ?
        <p>登録の記録はありません。</p> : records.map(s => <div key={s.id} className={row}>
          <strong>{s.year_month}</strong>
          <span>勤務 {s.days.filter(d => d.status === "work").length}件</span>
          <span className="text-sm text-slate-600">確定 {s.confirmed_at ? describeHistory(s.confirmed_at) + " UTC" : "日時不明"}</span>
          {isServerBackend() && <ShareButton scheduleId={s.id} />}
        </div>)}
    </section>
    <nav className="flex flex-wrap justify-between gap-3 font-bold text-teal-700">
      <Link href="/settings">設定</Link>
      {isMockCalendar() && <Link href="/mock-calendar">モックのカレンダー</Link>}
    </nav>
  </main>;
}
