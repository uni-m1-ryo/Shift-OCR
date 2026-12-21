"use client";

import { useLayoutEffect, useRef, type PointerEvent } from "react";
import { clampRect, normalizeRect, type Rect } from "@/lib/image/geometry";

type Point = { x: number; y: number };
type Key = "header" | "row";
type Corner = "nw" | "ne" | "sw" | "se";
interface Props {
  image: HTMLCanvasElement;
  header: Rect | null;
  row: Rect | null;
  mode: "tap" | "manual";
  onTap(p: Point): void;
  onChange(header: Rect, row: Rect): void;
}

export function CanvasView({ image, label }: { image: HTMLCanvasElement; label: string }) {
  const host = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    host.current!.replaceChildren(image);
    return () => image.remove();
  }, [image]);
  return <div ref={host} role="img" aria-label={label} className="[&>canvas]:block [&>canvas]:w-full" />;
}

export default function CropEditor({ image, header, row, mode, onTap, onChange }: Props) {
  const root = useRef<HTMLDivElement>(null);
  const drag = useRef<{ id: number; key: Key; start: Point; rect: Rect; corner?: Corner } | null>(null);
  const manual = mode === "manual";
  const { width, height } = image;

  function point(e: { clientX: number; clientY: number }) {
    const box = root.current!.getBoundingClientRect();
    return { x: (e.clientX - box.left) * width / box.width, y: (e.clientY - box.top) * height / box.height };
  }

  function begin(e: PointerEvent, key: Key, rect: Rect, corner?: Corner) {
    if (!manual || !e.isPrimary || e.button !== 0 || drag.current) return;
    e.stopPropagation();
    root.current!.setPointerCapture(e.pointerId);
    drag.current = { id: e.pointerId, key, start: point(e), rect, corner };
  }

  function move(e: PointerEvent) {
    const d = drag.current;
    if (!manual || !header || !row || !d || d.id !== e.pointerId) return;
    const { x, y, w, h } = d.rect;
    const p = point(e);
    const dx = p.x - d.start.x, dy = p.y - d.start.y;
    let next: Rect;
    if (d.corner) {
      const left = d.corner.endsWith("w"), top = d.corner.startsWith("n");
      next = normalizeRect({
        x: left ? x + dx : x, y: top ? y + dy : y,
        w: left ? w - dx : w + dx, h: top ? h - dy : h + dy,
      });
    } else {
      next = { x: Math.max(0, Math.min(width - w, x + dx)), y: Math.max(0, Math.min(height - h, y + dy)), w, h };
    }
    const rect = clampRect(next, image);
    if (d.key === "header") onChange(rect, row);
    else onChange(header, rect);
  }

  function frame(key: Key, rect: Rect | null) {
    if (!rect) return null;
    const blue = key === "header";
    const color = blue ? "bg-blue-700" : "bg-orange-700";
    return (
      <div style={{ left: rect.x / width * 100 + "%", top: rect.y / height * 100 + "%",
        width: rect.w / width * 100 + "%", height: rect.h / height * 100 + "%" }}
        className={`absolute ${blue ? "bg-blue-500/20 text-blue-700" : "bg-orange-500/20 text-orange-700"} ${manual ? "cursor-move touch-none" : "pointer-events-none"}`}
        onPointerDown={e => begin(e, key, rect)}>
        <div className="absolute inset-0 border-[3px]" />
        <span className={`absolute left-1/2 -translate-x-1/2 whitespace-nowrap rounded px-2 text-xs font-bold leading-5 text-white ${color} ${rect.y / height < .1 || (!blue && (rect.y + rect.h) / height < .9) ? "top-full" : "bottom-full"}`}>
          {blue ? "日付" : "自分の行"}
        </span>
        {manual && (["nw", "ne", "sw", "se"] as const).map(corner => (
          <span key={corner} onPointerDown={e => begin(e, key, rect, corner)}
            className={`absolute grid size-8 touch-none place-items-center ${corner.startsWith("n") ? "bottom-full translate-y-2" : "top-full -translate-y-2"} ${corner.endsWith("w") ? "left-0 -translate-x-1/2" : "right-0 translate-x-1/2"} ${corner === "nw" || corner === "se" ? "cursor-nwse-resize" : "cursor-nesw-resize"}`}>
            <span className={`size-4 rounded-full border-2 border-white shadow ${color}`} />
          </span>
        ))}
      </div>
    );
  }

  return (
    <div ref={root} className={`relative select-none ${manual ? "" : "cursor-crosshair"}`}
      onClick={e => { if (!manual) onTap(point(e)); }}
      onPointerMove={move}
      onLostPointerCapture={e => { if (drag.current?.id === e.pointerId) drag.current = null; }}>
      <CanvasView image={image} label="傾きを補正したシフト表" />
      {frame("header", header)}
      {frame("row", row)}
    </div>
  );
}
