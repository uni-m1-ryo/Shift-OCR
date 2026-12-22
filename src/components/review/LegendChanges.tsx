import type { LegendChange } from "@/lib/review";

interface Props {
  changes: LegendChange[];
  onApply(selected: LegendChange[]): void;
  onDismiss(): void;
}

export default function LegendChanges({ changes, onApply, onDismiss }: Props) {
  if (!changes.length) return null;
  return (
    <form className="notice notice-info" onSubmit={e => {
      e.preventDefault();
      const data = new FormData(e.currentTarget);
      const selected = changes.filter((_, i) => data.has(String(i)));
      if (selected.length) onApply(selected);
    }}>
      <h3 className="font-bold">表の凡例が保存済みと違います</h3>
      {changes.map(({ label, before, after }, i) => (
        <label key={JSON.stringify([label, before, after, i])} className="check text-sm">
          <input type="checkbox" name={String(i)} defaultChecked /> <span><strong>{label}</strong>{" "}
          {before ? `${before.start ?? "未設定"}-${before.end ?? "未設定"}` : "新しい記号"}
          {" → "}{after.start}-{after.end}</span>
        </label>
      ))}
      <div className="flex flex-wrap gap-2">
        <button className="btn">更新する</button>
        <button type="button" className="btn"
          onClick={onDismiss}>今回は使わない</button>
      </div>
    </form>
  );
}
