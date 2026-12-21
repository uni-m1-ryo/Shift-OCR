"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import LegendEditor from "@/components/settings/LegendEditor";
import { DEFAULT_SUB_LABEL_RULES } from "@/domain/defaultLegend";
import type { Settings } from "@/domain/types";
import { LAST_CROP_KEY } from "@/lib/scan";
import { authClient } from "@/lib/auth-client";
import { signOutAndClear } from "@/lib/account";
import { clearLocalData, ensureInitialLegend, getCalendarExporter, getRepository, isMockCalendar, isServerBackend } from "@/lib/services";
import { TIMEZONE_CHOICES, validateSettings } from "@/lib/settings-form";

const panel = "grid min-w-0 gap-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm";
const input = "min-w-0 rounded-lg border border-slate-300 bg-white p-3";
const loading = <p role="status">読み込み中…</p>;
const descriptions = {
  full_leave: "1日有給。勤務を取り消し、設定に応じて終日の「有給」を登録します。",
  half_leave: "半日有給。開始は凡例どおり、終了は基本設定の時刻です。午前休か午後休かを必ず確認してください。",
  holiday_pay: "休日給。勤務名に「（休日給）」を付けます。上段が休みなら要確認です。",
  display_only: "表示のみ。付記として残します。",
};

export default function SettingsPage() {
  return <main className="mx-auto grid max-w-3xl gap-5 px-4 py-8 text-slate-900 tabular-nums [overflow-wrap:anywhere] [&_input]:accent-teal-700">
    <Link href="/" className="text-sm font-bold text-teal-700">ホームに戻る</Link>
    <h1 className="text-2xl font-bold">設定</h1>
    <Suspense fallback={loading}><Contents /></Suspense>
  </main>;
}

async function load() {
  await ensureInitialLegend();
  const repo = getRepository();
  const [settings, legend, history] = await Promise.all([repo.getSettings(), repo.getLegend(), repo.listLegendHistory()]);
  return { settings, legend, history };
}

function Contents() {
  const add = useSearchParams().get("add");
  const [data, setData] = useState<Awaited<ReturnType<typeof load>> | null>();
  useEffect(() => {
    let active = true;
    load().then(result => { if (active) setData(result); })
      .catch(() => { if (active) setData(null); });
    return () => { active = false; };
  }, []);
  if (data === undefined) return loading;
  if (!data) return <p role="alert" className="text-red-800">設定を読み込めません。ブラウザの保存設定を確認してください。</p>;

  return <>
    <BasicSettings initial={data.settings} />
    <LegendEditor key={add} initial={data.legend} history={data.history} add={add} />
    <section className={panel}>
      <h2 className="text-xl font-bold">下段の記号の扱い</h2>
      <dl className="grid gap-3">
        {Object.entries(DEFAULT_SUB_LABEL_RULES).map(([label, effect]) =>
          <div className="grid grid-cols-[3rem_1fr]" key={label}>
            <dt className="font-bold">{label}</dt><dd>{descriptions[effect]}</dd>
          </div>)}
      </dl>
    </section>
    <DeleteData />
  </>;
}

function BasicSettings({ initial }: { initial: Settings }) {
  const [settings, setSettings] = useState(initial);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  return <form noValidate onChange={() => setMessage("")} onSubmit={async event => {
    event.preventDefault();
    const errors = validateSettings(settings);
    if (errors.length) return setMessage(errors.join(" "));
    setBusy(true);
    try {
      const repo = getRepository();
      // 画面を開いた後に別タブで接続したカレンダーも引き継ぐ。
      await repo.saveSettings(isMockCalendar() ? settings : {
        ...settings, google_calendar: (await repo.getSettings()).google_calendar,
      });
      setMessage("保存しました");
    } catch {
      setMessage("保存できません。ブラウザの保存設定を確認してください。");
    } finally {
      setBusy(false);
    }
  }}>
    <fieldset className={panel} disabled={busy}>
      <h2 className="text-xl font-bold">基本設定</h2>
      <label className="grid gap-1">タイムゾーン
        <select className={input} value={settings.timezone}
          onChange={e => setSettings({ ...settings, timezone: e.target.value })}>
          {[...new Set([...TIMEZONE_CHOICES, initial.timezone])].map(zone => <option key={zone}>{zone}</option>)}
        </select>
      </label>
      <label className="grid gap-1">半日有給の終了時刻
        <input type="time" className={input} value={settings.half_day_end}
          onChange={e => setSettings({ ...settings, half_day_end: e.target.value })} />
      </label>
      <label><input type="checkbox" checked={settings.register_full_leave}
        onChange={e => setSettings({ ...settings, register_full_leave: e.target.checked })} /> ◎（1日有給）を終日の『有給』予定として登録する</label>
      <button className="cursor-pointer rounded-xl bg-teal-700 px-4 py-3 font-bold text-white hover:bg-teal-800">保存</button>
      {message && <p role="status">{message}</p>}
    </fieldset>
  </form>;
}

function DeleteData() {
  const server = isServerBackend();
  const accountLabel = "アカウントとすべてのデータを削除";
  const [mock, setMock] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  async function remove() {
    const targets = "下書き、切り出し画像と位置、設定、凡例と履歴、登録の記録" + (mock ? "、モックの予定" : "");
    const action = server ? accountLabel : targets + "をこの端末から削除";
    if (!window.confirm(action + "しますか？ 元に戻せません。")) return;
    setBusy(true);
    try {
      if (server) {
        const response = await fetch("/api/me", {
          method: "DELETE", cache: "no-store", credentials: "same-origin",
        });
        if (!response.ok) throw new Error("アカウントを削除できませんでした");
        const result = await signOutAndClear({
          signOut: () => authClient.signOut(), clearLocalData, accountDeleted: true,
        });
        window.location.assign(result === "cleanup_failed" ? "/login?cleanup=failed" : "/login");
        return;
      }
      await clearLocalData();
      localStorage.removeItem(LAST_CROP_KEY);
      if (mock && isMockCalendar()) getCalendarExporter().clear?.();
      window.location.replace("/settings");
    } catch {
      setError(true);
      setBusy(false);
    }
  }
  return <fieldset className={panel} disabled={busy}>
    <h2 className="text-xl font-bold">データの削除</h2>
    <p>Googleカレンダーや共有相手のカレンダーに入った予定は消えません。</p>
    {!server && isMockCalendar() && <label><input type="checkbox" checked={mock}
      onChange={e => setMock(e.target.checked)} /> モックのカレンダーも消す</label>}
    <button className="cursor-pointer rounded-xl border border-red-300 px-4 py-3 font-medium text-red-800 hover:bg-red-50"
      onClick={remove}>{server ? accountLabel : "この端末のデータをすべて削除"}</button>
    {error && <p role="alert" className="text-red-800">一部のデータを削除できませんでした。再読み込みして確認してください。</p>}
  </fieldset>;
}
