import type { LegendChange } from "@/lib/review";

interface Props {
  changes: LegendChange[];
  onApply(selected: LegendChange[]): void;
  onDismiss(): void;
}

export default function LegendChanges({ changes, onApply, onDismiss }: Props) {
  if (!changes.length) return null;
  return (
    <form className="grid gap-3 rounded-xl border border-teal-300 bg-teal-50 p-4" onSubmit={e => {
      e.preventDefault();
      const data = new FormData(e.currentTarget);
      const selected = changes.filter((_, i) => data.has(String(i)));
      if (selected.length) onApply(selected);
    }}>
      <h3 className="font-bold">表の凡例が保存済みと違います</h3>
      {changes.map(({ label, before, after }, i) => (
        <label key={JSON.stringify([label, before, after, i])} className="text-sm">
          <input type="checkbox" name={String(i)} defaultChecked /> <strong>{label}</strong>{" "}
          {before ? `${before.start ?? "未設定"}-${before.end ?? "未設定"}` : "新しい記号"}
          {" → "}{after.start}-{after.end}
        </label>
      ))}
      <div className="flex flex-wrap gap-2">
        <button className="cursor-pointer rounded-xl bg-teal-700 px-4 py-3 font-bold text-white hover:bg-teal-800">更新する</button>
        <button type="button" className="cursor-pointer rounded-xl border border-slate-300 px-4 py-3 hover:bg-slate-50"
          onClick={onDismiss}>今回は使わない</button>
      </div>
    </form>
  );
}
