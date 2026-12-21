"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { use, useEffect, useRef, useState } from "react";
import type { Draft } from "@/domain/draft";
import { buildEvents } from "@/domain/events";
import { buildIcsWithReport } from "@/domain/ics";
import type { ResolvedDay, Settings } from "@/domain/types";
import { authClient } from "@/lib/auth-client";
import { GOOGLE_CONNECTION_EXPIRED, loadProgress, monthScheduleId, prepareSchedules, runExport, type ExportProgress } from "@/lib/export";
import { connect, disconnect, preloadGoogle } from "@/lib/google-token";
import { exportableDays } from "@/lib/review";
import { getCalendarExporter, getDraftStore, getRepository, isMockCalendar } from "@/lib/services";

const button = "cursor-pointer rounded-xl border border-slate-300 px-4 py-3 font-medium hover:bg-slate-50";
const primary = "cursor-pointer rounded-xl bg-teal-700 px-4 py-3 text-center font-bold text-white hover:bg-teal-800 disabled:cursor-default disabled:opacity-50";
const panel = "grid min-w-0 content-start gap-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm";
const labels = { pending: "待機", succeeded: "成功", failed: "失敗", unknown: "不明" };
const colors = { pending: "text-slate-500", succeeded: "text-teal-700", failed: "text-red-800", unknown: "text-amber-800" };

export default function ExportPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  return (
    <main className="mx-auto max-w-6xl px-4 py-8 text-slate-900 tabular-nums [overflow-wrap:anywhere] [&_input]:accent-teal-700">
      <Link href={"/review/" + encodeURIComponent(id)} className="text-sm font-bold text-teal-700">確認・修正に戻る</Link>
      <h1 className="my-4 text-2xl font-bold">シフトの登録</h1>
      <Registration key={id} id={id} />
    </main>
  );
}

interface Source {
  draft: Draft;
  days: ResolvedDay[];
  settings: Settings;
}

async function saveHistory(draft: Draft) {
  const repo = getRepository();
  const confirmed_at = new Date().toISOString();
  for (const month of draft.months) {
    if (!month.include || !month.month_confirmed) continue;
    const { year_month, days } = month;
    const id = monthScheduleId(draft.id, year_month);
    const previous = await repo.getSchedule(id);
    if (previous?.status === "confirmed" && JSON.stringify(previous.days) === JSON.stringify(days)) continue;
    await repo.saveSchedule({ id, year_month, days, status: "confirmed", confirmed_at });
  }
}

function Registration({ id }: { id: string }) {
  const router = useRouter();
  const [message, setMessage] = useState("下書きを読み込み中…");
  const [source, setSource] = useState<Source>();
  const [progress, setProgress] = useState<ExportProgress>();
  const [email, setEmail] = useState("");
  const [checked, setChecked] = useState(false);
  const [busy, setBusy] = useState(false);
  const [resume, setResume] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState("");
  const controller = useRef<AbortController | null>(null);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      const draft = await getDraftStore().loadDraft(id);
      if (cancelled) return;
      if (!draft) return setMessage("下書きが見つかりません。保存期限は7日間です。");
      const days = exportableDays(draft);
      if (!days.length) return setMessage("確定済みの月がありません");
      const repo = getRepository();
      const settings = await repo.getSettings();
      await prepareSchedules(draft, repo);
      const p = await loadProgress(id, days, settings, repo);
      const first = p.items[0];
      const started = p.pending < p.total || (first !== undefined &&
        await repo.getExportStatus(monthScheduleId(id, first.date.slice(0, 7)), first.id) === "pending");
      if (cancelled) return;
      setSource({ draft, days, settings });
      setProgress(p);
      setResume(started);
      if (!p.total) return;
      if (p.succeeded === p.total) {
        try {
          await saveHistory(draft);
          if (!cancelled) setSaved(true);
        } catch {
          if (!cancelled) setError("履歴を保存できません。保存設定を確認して再読み込みしてください。");
        }
      }
      if (!isMockCalendar()) return;
      try {
        const account = await getCalendarExporter().ensureCalendar();
        if (!cancelled) setEmail(account.accountEmail);
      } catch {
        if (!cancelled) setError("登録先を確認できません。ICSをご利用ください。");
      }
    }
    load().catch(() => {
      if (!cancelled) setMessage("下書きや登録状況を読み込めません。ブラウザの保存設定を確認してください。");
    });
    return () => {
      cancelled = true;
      controller.current?.abort();
    };
  }, [id]);

  if (!source || !progress) return <p role="status">{message}</p>;
  const { draft, days, settings } = source;
  const done = progress.total > 0 && progress.succeeded === progress.total;
  const events = buildEvents(days, settings);
  const months = [...new Set(days.map(day => day.date.slice(0, 7)))];

  const register = async () => {
    if (!checked || !email || controller.current) return;
    controller.current = new AbortController();
    setBusy(true);
    setError("");
    try {
      const result = await runExport({
        draftId: id, days, settings, repo: getRepository(), exporter: getCalendarExporter(settings.timezone),
        onProgress: next => {
          setProgress(next);
          if (!isMockCalendar() && next.items.some(item => item.error === GOOGLE_CONNECTION_EXPIRED)) {
            controller.current?.abort();
            disconnect();
            setEmail("");
            setChecked(false);
          }
        },
        signal: controller.current.signal,
      });
      setProgress(result);
      setResume(false);
      if (result.succeeded === result.total) {
        await saveHistory(draft);
        setSaved(true);
      }
    } catch {
      setError("登録状況または履歴を保存できません。保存設定を確認して再読み込みしてください。");
    } finally {
      controller.current = null;
      setBusy(false);
    }
  };

  const remove = async () => {
    if (!window.confirm("下書きと切り出し画像を削除しますか？ 登録済みの予定は残ります。")) return;
    try {
      await getDraftStore().deleteDraft(id);
      router.replace("/");
    } catch {
      setError("下書きを削除できませんでした。");
    }
  };

  return (
    <div className="grid items-start gap-6 lg:grid-cols-2">
      <div className="grid min-w-0 gap-4">
        <section className={panel}>
          <h2 className="text-xl font-bold">登録内容（{progress.total}件）</h2>
          <p>{days[0]!.date} 〜 {days.at(-1)!.date}</p>
          {months.map(month => {
            const list = events.filter(e => (e.startDate ?? e.startDateTime!).startsWith(month));
            const leave = list.filter(e => e.allDay).length;
            return <p key={month} className="flex flex-wrap justify-between gap-2">
              <strong>{month}</strong><span>勤務 {list.length - leave}件　有給 {leave}件</span>
            </p>;
          })}
        </section>
        <section className={panel}>
          <h2 className="text-xl font-bold">登録先の確認</h2>
          {isMockCalendar() && <p className="rounded-xl bg-amber-50 p-3 text-amber-900">モック（実際のGoogleには送られません）</p>}
          {email && <strong>{email}</strong>}
          {!progress.total ? <p>登録対象の予定がありません。</p> : done ? <>
            <p role="status" className="font-bold text-teal-800">すべての予定を登録しました。</p>
            {saved && <button className={button} onClick={remove}>下書きを削除する</button>}
          </> : <>
            {!isMockCalendar() && !email && !busy &&
              <GoogleConnect timeZone={settings.timezone} onConnected={setEmail} />}
            <label><input type="checkbox" checked={checked} disabled={busy || !email}
              onChange={e => setChecked(e.target.checked)} /> このアカウントに登録する</label>
            <button className={primary} disabled={!checked || !email || busy} onClick={register}>
              {busy ? "登録中…" : resume ? "前回の続きから再開" :
                progress.failed || progress.unknown ? "失敗した分を再試行" : "Googleカレンダーに追加"}
            </button>
          </>}
          {error && <p role="alert" className="text-red-800">{error}</p>}
          {isMockCalendar() && <Link href="/mock-calendar" prefetch={false} className="font-bold text-teal-700">モックのカレンダーを見る</Link>}
        </section>
        {progress.total > 0 && <Download events={events} month={months[0]!} />}
      </div>
      {progress.total > 0 && <section className={panel}>
        <h2 className="text-xl font-bold">登録状況</h2>
        <progress aria-label="処理済みの予定" className="w-full accent-teal-700"
          value={progress.total - progress.pending} max={progress.total} />
        <p role="status">成功 {progress.succeeded}件　失敗 {progress.failed}件　不明 {progress.unknown}件　待機 {progress.pending}件</p>
        <ul className="divide-y divide-slate-200">
          {progress.items.map(item => <li key={item.id} className="grid grid-cols-[auto_1fr_auto] gap-3 py-3">
            <time>{item.date}</time><span>{item.summary}</span>
            <strong className={colors[item.status]}>{labels[item.status]}</strong>
            {item.error && <p className={"col-span-3 text-sm " + colors[item.status]}>{item.error}</p>}
          </li>)}
        </ul>
      </section>}
    </div>
  );
}

function GoogleConnect({ timeZone, onConnected }: { timeZone: string; onConnected(email: string): void }) {
  const { data, isPending } = authClient.useSession();
  const [connecting, setConnecting] = useState(false);
  const [failed, setFailed] = useState(false);
  useEffect(preloadGoogle, []);

  async function handleConnect() {
    setConnecting(true);
    setFailed(false);
    try {
      await connect(data?.user.email);
      const account = await getCalendarExporter(timeZone).ensureCalendar();
      onConnected(account.accountEmail);
    } catch {
      setFailed(true);
    } finally {
      setConnecting(false);
    }
  }

  return <>
    <button className={primary} disabled={isPending || connecting} onClick={handleConnect}>
      {connecting ? "接続中…" : "Googleカレンダーに接続"}
    </button>
    {failed && <p role="alert" className="text-red-800">接続できませんでした。もう一度接続してください。</p>}
  </>;
}

function Download({ events, month }: { events: ReturnType<typeof buildEvents>; month: string }) {
  const [notes, setNotes] = useState<string[]>([]);
  function download() {
    try {
      const { ics, skipped } = buildIcsWithReport(events, { calendarName: "シフト" });
      setNotes(skipped.map(skip => {
        const event = events.find(e => e.id === skip.id)!;
        return (event.startDate ?? event.startDateTime!.slice(0, 10)) + " は除外しました。" + skip.reason;
      }));
      const link = document.createElement("a");
      link.href = URL.createObjectURL(new Blob([ics], { type: "text/calendar" }));
      link.download = "shift-" + month + ".ics";
      document.body.append(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(link.href), 1000);
    } catch {
      setNotes(["ICSを作成できませんでした。"]);
    }
  }
  return <section className={panel}>
    <button className={button} onClick={download}>ICSをダウンロード（iPhone・TimeTree用）</button>
    {notes.map(note => <p role="alert" key={note} className="text-amber-900">{note}</p>)}
  </section>;
}
