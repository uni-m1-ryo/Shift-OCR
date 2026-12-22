"use client";

import { useEffect, useState } from "react";
import { buildIcs } from "@/domain/ics";
import { googleAddUrl } from "@/domain/share";
import { resolveShare, type SharedMonth } from "@/lib/share-client";

function download(month: SharedMonth) {
  const ics = buildIcs(month.events, { calendarName: "シフト" });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([ics], { type: "text/calendar;charset=utf-8" }));
  link.download = "shift-" + month.year_month + ".ics";
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

export default function SharePage() {
  const [result, setResult] = useState<SharedMonth | string>();
  useEffect(() => {
    let request: AbortController;
    function load() {
      request?.abort();
      request = new AbortController();
      const { signal } = request;
      setResult(undefined);
      resolveShare(location.hash.slice(1), signal).then(value => {
        if (!signal.aborted) setResult(value);
      }).catch(() => {
        if (!signal.aborted) setResult("シフトを読み込めませんでした。");
      });
    }
    load();
    window.addEventListener("hashchange", load);
    return () => {
      request.abort();
      window.removeEventListener("hashchange", load);
    };
  }, []);

  return <main className="mx-auto grid max-w-2xl gap-5 px-4 py-8 text-slate-900 tabular-nums">
    {result === undefined ? <p role="status">読み込み中…</p> :
      typeof result === "string" ? <p role="alert">{result}</p> : <>
        <h1 className="text-2xl font-bold">シフトの共有</h1>
        <h2 className="text-xl font-bold">{result.year_month}</h2>
        <button className="rounded-xl bg-teal-700 px-4 py-3 font-bold text-white hover:bg-teal-800"
          onClick={() => download(result)}>ICSをダウンロード</button>
        <p>取り込んだ予定は、共有が無効になっても消えません。シフトが変わったら、もう一度取り込んでください。</p>
        {!result.events.length && <p>予定はありません。</p>}
        <ul className="divide-y divide-slate-200">
          {result.events.map(event => {
            const start = event.startDateTime!;
            const end = event.endDateTime!;
            const date = start.slice(0, 10);
            const weekday = "日月火水木金土"[new Date(date).getUTCDay()];
            return <li key={event.id} className="flex flex-wrap items-center justify-between gap-3 py-4">
              <div>
                <strong>{date}（{weekday}）</strong>
                <p>{start.slice(11, 16)}〜{date !== end.slice(0, 10) && "翌日"}{end.slice(11, 16)}　{event.summary}</p>
              </div>
              <a className="font-bold text-teal-700 underline" href={googleAddUrl(event)}
                target="_blank" rel="noopener noreferrer">Googleカレンダーに追加</a>
            </li>;
          })}
        </ul>
      </>}
  </main>;
}
