"use client";

// 登録済みの1か月分の行。ホーム（最新の月）と過去の記録の画面で使う。
import { useState } from "react";
import Link from "next/link";
import type { ScheduleRecord } from "@/ports/repository";
import { isServerBackend } from "@/lib/services";
import { describeHistory } from "@/lib/settings-form";
import { createShare } from "@/lib/share-client";

const button = "btn";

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

  return <div className="grid w-full min-w-0 grid-cols-1 gap-2">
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

export default function RegisteredRow({ record }: { record: ScheduleRecord }) {
  return <div className="sheet-row">
    <strong className="text-lg">{record.year_month}</strong>
    <span>勤務 {record.days.filter(d => d.status === "work").length}件</span>
    <span className="text-sm text-sub">確定 {record.confirmed_at ? describeHistory(record.confirmed_at) + " UTC" : "日時不明"}</span>
    {isServerBackend() && <ShareButton scheduleId={record.id} />}
  </div>;
}
