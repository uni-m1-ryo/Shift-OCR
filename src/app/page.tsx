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

const panel = "sheet";
const row = "sheet-row";
const button = "btn";

const navRow = "-mx-4 flex min-h-13 items-center justify-between border-t border-line px-4 first:border-t-0 hover:bg-ground";

function Chevron() {
  return <svg viewBox="0 0 16 16" aria-hidden="true" className="size-4 text-sub">
    <path d="M6 3l5 5-5 5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
  </svg>;
}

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
          className="field flex-1" />
        <button className={button} onClick={copy}>コピー</button>
      </div>
      <p className="text-sm">7日間有効。あとから表示はできません。無効にするには<Link
        href="/settings" className="link">設定へ</Link></p>
    </> : <button className="btn justify-self-start"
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
  const error = <p role="alert" className="text-danger">読み込めません。ブラウザの保存設定を確認してください。</p>;
  return <main className="page grid max-w-3xl gap-5">
    <Link className="btn btn-primary min-h-14 text-lg" href="/scan">新しく読み取る</Link>
    <section className={panel}>
      <h2 className="sheet-head">作業中の下書き</h2>
      <p className="text-sm text-sub">下書きと切り出し画像は最終更新から7日で自動削除されます。</p>
      {drafts === undefined ? loading : drafts === null ? error : !drafts.length ?
        <p>下書きはありません。「新しく読み取る」からシフト表を選んでください。</p> :
        drafts.map(d => {
          const included = d.months.filter(m => m.include);
          const ready = included.length > 0 && included.every(m => m.month_confirmed);
          const count = included.reduce((sum, m) => sum + summarizeMonth(m).needsReview, 0);
          return <div key={d.id} className={row}>
            <div className="grid gap-1">
              <strong className="text-lg">{d.months.map(m => m.year_month).join("、")}</strong>
              <span className="text-sm text-sub">更新 {describeHistory(d.updated_at)} UTC</span>
              <span>{ready ? "確定済み" : included.length ? "未確定" : "登録対象なし"}　要確認 {count}件</span>
            </div>
            <Link prefetch={false} href={(ready ? "/export/" : "/review/") + encodeURIComponent(d.id)}
              className={button}>{ready ? "登録へ" : "確認・修正へ"}</Link>
          </div>;
        })}
    </section>
    <section className={panel}>
      <h2 className="sheet-head">登録済み</h2>
      {records === undefined ? loading : records === null ? error : !records.length ?
        <p>登録の記録はありません。</p> : records.map(s => <div key={s.id} className={row}>
          <strong className="text-lg">{s.year_month}</strong>
          <span>勤務 {s.days.filter(d => d.status === "work").length}件</span>
          <span className="text-sm text-sub">確定 {s.confirmed_at ? describeHistory(s.confirmed_at) + " UTC" : "日時不明"}</span>
          {isServerBackend() && <ShareButton scheduleId={s.id} />}
        </div>)}
    </section>
    <nav className="sheet gap-0 py-0 font-bold text-accent">
      <Link href="/settings" className={navRow}>設定<Chevron /></Link>
      {isMockCalendar() && <Link href="/mock-calendar" className={navRow}>モックのカレンダー<Chevron /></Link>}
    </nav>
    <AccountMenu />
  </main>;
}
