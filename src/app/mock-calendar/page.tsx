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
    <main className="page grid max-w-3xl gap-5">
      <h1 className="page-title">モックのカレンダー</h1>
      <div className="flex items-center justify-between gap-3">
        <p role="status">{message || "全" + events.length + "件"}</p>
        <button disabled={!events.length} onClick={clear}
          className="btn btn-danger">
          全部消す
        </button>
      </div>
      {[...groups].map(([month, list]) => (
        <section key={month} className="sheet gap-0 pb-0">
          <h2 className="sheet-head">{month}（{list.length}件）</h2>
          <ul className="-mx-4 divide-y divide-line">
            {list.map(event => <li key={event.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
              <time>{(event.startDate ?? event.startDateTime!).slice(0, 10)}</time>
              <span>{period(event)}</span>
              <strong className="text-accent">{event.summary}</strong>
            </li>)}
          </ul>
        </section>
      ))}
    </main>
  );
}
