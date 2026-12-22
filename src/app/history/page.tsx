"use client";

// 過去の記録: ホームに出している最新の月より前の、登録済みの記録。
import Link from "next/link";
import { useEffect, useState } from "react";
import RegisteredRow from "@/components/RegisteredRow";
import { splitRecords } from "@/lib/records";
import { getRepository } from "@/lib/services";
import type { ScheduleRecord } from "@/ports/repository";

export default function HistoryPage() {
  const [records, setRecords] = useState<ScheduleRecord[] | null>();
  useEffect(() => {
    let active = true;
    async function load() {
      const list = await getRepository().listSchedules();
      if (active) setRecords(splitRecords(list).older);
    }
    load().catch(() => { if (active) setRecords(null); });
    return () => { active = false; };
  }, []);

  return <main className="page grid max-w-3xl gap-5">
    <div>
      <Link href="/" className="back">ホームに戻る</Link>
      <h1 className="page-title mt-1">過去の記録</h1>
    </div>
    <section className="sheet">
      <h2 className="sheet-head">登録済み</h2>
      {records === undefined ? <p role="status">読み込み中…</p> :
        records === null ? <p role="alert" className="text-danger">読み込めません。ブラウザの保存設定を確認してください。</p> :
        !records.length ? <p>過去の記録はありません。</p> :
        records.map(s => <RegisteredRow key={s.id} record={s} />)}
    </section>
  </main>;
}
