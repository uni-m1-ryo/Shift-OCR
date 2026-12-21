"use client";

import { useEffect, useState } from "react";
import { getCalendarExporter, isMockCalendar } from "@/lib/services";
import type { CalendarEventInput } from "@/ports/calendar";

function period(event: CalendarEventInput) {
  if (event.allDay) return "終日";
  const start = event.startDateTime!;
  const end = event.endDateTime!;
  const next = start.slice(0, 10) !== end.slice(0, 10);
  return start.slice(11, 16) + " 〜 " + (next ? "翌日 " : "") + end.slice(11, 16);
}

export default function MockCalendarPage() {
  const [events, setEvents] = useState<CalendarEventInput[]>([]);
  const [message, setMessage] = useState("読み込み中…");

  useEffect(() => {
    if (!isMockCalendar()) return;
    function refresh() {
      try {
        setEvents(getCalendarExporter().listEvents!());
        setMessage("");
      } catch {
        setMessage("予定を読み込めませんでした。");
      }
    }
    refresh();
    window.addEventListener("storage", refresh);
    return () => window.removeEventListener("storage", refresh);
  }, []);

  if (!isMockCalendar()) return <p>モックではありません</p>;

  function clear() {
    if (!window.confirm("モックの予定をすべて削除しますか？ 下書きの登録状況は残ります。")) return;
    try {
      getCalendarExporter().clear!();
      setEvents([]);
      setMessage("");
    } catch {
      setMessage("予定を削除できませんでした。");
    }
  }

  const groups = new Map<string, CalendarEventInput[]>();
  for (const event of events) {
    const month = (event.startDate ?? event.startDateTime!).slice(0, 7);
    if (!groups.has(month)) groups.set(month, []);
    groups.get(month)!.push(event);
  }

  return (
    <main className="mx-auto grid max-w-3xl gap-5 px-4 py-8 text-slate-900 tabular-nums [overflow-wrap:anywhere]">
      <h1 className="text-2xl font-bold">モックのカレンダー</h1>
      <div className="flex items-center justify-between gap-3">
        <p role="status">{message || "全" + events.length + "件"}</p>
        <button disabled={!events.length} onClick={clear}
          className="cursor-pointer rounded-xl border border-slate-300 px-4 py-3 font-medium text-red-800 hover:bg-slate-50 disabled:opacity-50">
          全部消す
        </button>
      </div>
      {[...groups].map(([month, list]) => (
        <section key={month} className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <h2 className="mb-3 text-xl font-bold">{month}（{list.length}件）</h2>
          <ul className="divide-y divide-slate-200">
            {list.map(event => <li key={event.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
              <time>{(event.startDate ?? event.startDateTime!).slice(0, 10)}</time>
              <span>{period(event)}</span>
              <strong className="text-teal-800">{event.summary}</strong>
            </li>)}
          </ul>
        </section>
      ))}
    </main>
  );
}
