"use client";

import Link from "next/link";
import { useState, useSyncExternalStore, type ChangeEvent } from "react";
import { useRouter } from "next/navigation";
import CropEditor, { CanvasView } from "@/components/CropEditor";
import { canvasToJpeg, drawScaled, loadImage, renderStack, rotateCanvas, toGray } from "@/lib/image/browser";
import { encodeUnderLimit, isJpeg } from "@/lib/image/compress";
import { checkResolution, isRectUsable, planStack } from "@/lib/image/geometry";
import { suggestCrop } from "@/lib/image/grid";
import { estimateSkewDegrees } from "@/lib/image/skew";
import { buildDraft } from "@/lib/review";
import { defaultRects, defaultYearMonth, fromRelative, LAST_CROP_KEY, ocrErrorMessage,
  parseLastCrop, toRelative, type Crop } from "@/lib/scan";
import { getDraftStore, loadReviewContext, newId } from "@/lib/services";

type Source = { full: HTMLCanvasElement; work: HTMLCanvasElement };
function correct(source: Source, angle: number) {
  return {
    source, angle, image: rotateCanvas(source.full, angle),
    gray: toGray(rotateCanvas(source.work, angle)),
  };
}

function stack(image: HTMLCanvasElement, crop: Crop, maxWidth?: number) {
  const plan = planStack(crop.header, crop.row, { maxWidth, minWidth: maxWidth });
  return renderStack(image, plan, crop);
}

// カメラを直接開く指定（capture）は、スマホ・タブレットでだけ効く。パソコンではファイル選択と同じになるので出さない。
const touchQuery = "(pointer: coarse)";
function useTouchDevice() {
  return useSyncExternalStore(onChange => {
    const query = window.matchMedia(touchQuery);
    query.addEventListener("change", onChange);
    return () => query.removeEventListener("change", onChange);
  }, () => window.matchMedia(touchQuery).matches, () => false);
}

const button = "cursor-pointer rounded-xl border border-slate-300 px-4 py-3 font-medium hover:bg-slate-50 disabled:cursor-default disabled:opacity-50";
const primary = "cursor-pointer rounded-xl bg-teal-700 px-4 py-3 font-bold text-white hover:bg-teal-800 disabled:cursor-default disabled:opacity-50";
const panel = "grid min-w-0 content-start gap-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm";

export default function ScanPage() {
  const router = useRouter();
  const touch = useTouchDevice();
  const [pending, setPending] = useState<Source | null>(null);
  const [warning, setWarning] = useState("");
  const [scan, setScan] = useState<ReturnType<typeof correct> | null>(null);
  const [last, setLast] = useState<Crop | null>(null);
  const [crop, setCrop] = useState<Crop | null>(null);
  const [manual, setManual] = useState(false);
  const [preview, setPreview] = useState<HTMLCanvasElement | null>(null);
  const [month, setMonth] = useState("");
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");

  function reset() {
    setPending(null);
    setScan(null);
    setPreview(null);
    setCrop(null);
    setManual(false);
    setWarning("");
    setError("");
  }

  function prepare(source: Source, angle?: number) {
    try {
      setScan(correct(source, angle ?? estimateSkewDegrees(toGray(source.work)).angle));
      setPending(null);
      setManual(false);
      setCrop(null);
      setError("");
    } catch {
      setError("傾きを補正できません。画像を小さくしてお試しください。");
    }
  }

  async function choose(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file || busy) return;
    reset();
    setBusy("画像を準備中…");
    const bitmap = await loadImage(file).catch((err: Error) => {
      setError(err.message);
      return null;
    });
    try {
      if (!bitmap) return;
      const { width, height } = bitmap;
      const full = drawScaled(bitmap, width, height, 3000);
      const work = drawScaled(full, full.width, full.height, 1200);
      setMonth(defaultYearMonth(new Date()));
      try {
        setLast(parseLastCrop(localStorage.getItem(LAST_CROP_KEY)));
      } catch {
        setLast(null);
      }
      const resolution = checkResolution(width, height);
      if (resolution.level !== "ok") {
        setWarning(resolution.message);
        setPending({ full, work });
      } else prepare({ full, work });
    } catch {
      setError("画像を準備できません。別の画像を選んでください。");
    } finally {
      bitmap?.close();
      setBusy("");
    }
  }

  function edit(value: Crop | null, message = "") {
    if (!scan) return;
    setCrop(value ?? defaultRects(scan.image.width, scan.image.height));
    setManual(true);
    setError(message);
  }

  function tap(p: { x: number; y: number }) {
    if (!scan) return;
    const { image, gray } = scan;
    const found = suggestCrop(gray, { x: p.x * gray.width / image.width, y: p.y * gray.height / image.height });
    if (!found) {
      edit(null, "自動で見つけられませんでした。枠を手で合わせてください");
      return;
    }
    setError("");
    setCrop({
      header: fromRelative(toRelative(found.header, gray), image),
      row: fromRelative(toRelative(found.row, gray), image),
    });
  }

  function confirmRange() {
    if (!scan || !crop) return;
    if (!isRectUsable(crop.header) || !isRectUsable(crop.row)) {
      setError("枠が小さすぎます。「手で直す」で枠を広げてください。");
      return;
    }
    try {
      setPreview(stack(scan.image, crop));
      setError("");
    } catch {
      setError("画像を切り出せません。範囲を調整してください。");
    }
  }

  async function submit() {
    if (busy || !preview || !scan || !crop) return;
    setError("");
    setBusy("読み取り中…（数秒〜数十秒）");
    let failure = "画像を圧縮できません。範囲を狭めてください。";
    try {
      for (let attempt = 0; attempt < 2; attempt++) {
        const canvas = attempt === 0 ? preview : stack(scan.image, crop, Math.floor(preview.width * .7));
        const { bytes } = await encodeUnderLimit(q => canvasToJpeg(canvas, q));
        if (!isJpeg(bytes)) {
          setError(ocrErrorMessage(415));
          return;
        }
        const blob = new Blob([new Uint8Array(bytes)], { type: "image/jpeg" });
        const body = new FormData();
        body.set("image", blob, "shift.jpg");
        body.set("yearMonth", month);
        const response = await fetch("/api/ocr", { method: "POST", body }).catch(() => null);
        if (response?.status === 413 && attempt === 0) {
          setBusy("画像が大きすぎるため、自動で縮小して再送します…");
          continue;
        }
        if (!response?.ok) {
          setError(ocrErrorMessage(response?.status ?? "network"));
          return;
        }
        failure = ocrErrorMessage(502);
        const json = await response.json();
        failure = "下書きを保存できません。端末の空き容量とブラウザの保存設定を確認してください。";
        const ctx = await loadReviewContext();
        const id = newId();
        const draft = buildDraft(json, ctx, { id, now: new Date(), imageKey: id });
        const store = getDraftStore();
        await store.saveImage(id, blob);
        await store.saveDraft(draft);
        try {
          localStorage.setItem(LAST_CROP_KEY, JSON.stringify({
            header: toRelative(crop.header, scan.image), row: toRelative(crop.row, scan.image),
          }));
        } catch { /* 位置を記憶できなくても下書きは利用できる。 */ }
        router.push("/review/" + id);
        return;
      }
    } catch {
      setError(failure);
    } finally {
      setBusy("");
    }
  }

  const alert = error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-800">{error}</p>;
  const image = scan?.image;
  return (
    <main className="mx-auto max-w-6xl px-5 py-8 text-slate-900">
      {!busy && <Link href="/" className="mb-4 inline-block text-sm font-bold text-teal-700">ホームに戻る</Link>}
      <p className="mb-2 text-sm font-bold text-teal-700">シフト表の読み取り　{preview ? "3" : scan ? "2" : "1"} / 3</p>
      <h1 className="mb-6 text-2xl font-bold">{preview ? "送る画像を確認" : scan ? "範囲を選ぶ" : "画像を選ぶ"}</h1>
      {!scan || !image ? (
        <fieldset disabled={!!busy} className={panel + " max-w-lg"}>
          {pending ? <>
            <p role="alert" className="text-amber-800">{warning}</p>
            <button aria-label="このまま続ける" className={primary} onClick={() => prepare(pending)}>このまま続ける</button>
            <button aria-label="画像を選び直す" className={button} onClick={reset}>画像を選び直す</button>
          </> : <>
            <p>明るい場所で真上から、表全体が入るように撮影してください。</p>
            <label className={primary + " text-center has-focus-visible:ring-2"}>
              写真・ファイルを選ぶ
              <input aria-label="写真・ファイルを選ぶ" className="sr-only" type="file" accept="image/*" onChange={choose} />
            </label>
            {touch && <label className={button + " text-center has-focus-visible:ring-2"}>
              カメラで撮る
              <input aria-label="カメラで撮る" className="sr-only" type="file" accept="image/*" capture="environment" onChange={choose} />
            </label>}
            <p className="text-sm text-slate-600">画像は端末で切り出します。送信前に範囲を確認できます。</p>
          </>}
          {busy && <p role="status">{busy}</p>}
          {alert}
        </fieldset>
      ) : (
        <div className="grid items-start gap-6 md:grid-cols-[minmax(0,1fr)_20rem]">
          <div className="min-w-0 rounded-lg bg-slate-100 py-6 ring-1 ring-slate-200">
            {preview ? <CanvasView image={preview} label="送る画像のプレビュー" /> :
              <CropEditor image={image} header={crop?.header ?? null} row={crop?.row ?? null}
                mode={manual ? "manual" : "tap"} onTap={tap}
                onChange={(header, row) => edit({ header, row })} />}
          </div>
          <fieldset disabled={!!busy} className={panel}>
            {preview ? <>
              <p>この画像だけが送られます。<strong>同僚の名前が入っていないか確認してください</strong>。</p>
              <label className="grid gap-2 text-sm font-semibold">対象月の手がかり
                <input type="month" className="min-w-0 rounded-lg border border-slate-300 p-3 text-base"
                  value={month} onChange={e => setMonth(e.target.value)} />
              </label>
              <button aria-label="読み取る" className={primary} disabled={!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)}
                onClick={submit}>読み取る</button>
              {busy && <p role="status">{busy}</p>}
              <button aria-label="範囲を選び直す" className={button} onClick={() => { setPreview(null); setError(""); }}>範囲を選び直す</button>
            </> : <>
              {manual ? <p>日付と曜日、自分の行の上下2段を囲んでください。枠の内側を動かし、四隅で大きさを調整できます。</p>
                : crop ? <p>この範囲でよければ送る画像を確認して「読み取る」。違えば「手で直す」。</p>
                : <p>表の中の<strong className="text-teal-800">自分の名前</strong>をタップしてください。</p>}
              {crop && <button aria-label="送る画像を確認" className={primary} onClick={confirmRange}>送る画像を確認</button>}
              <button className={button} aria-label={manual ? "タップで選び直す" : "手で直す"}
                onClick={() => {
                  if (!manual) return edit(crop);
                  setManual(false);
                  setCrop(null);
                  setError("");
                }}>{manual ? "タップで選び直す" : "手で直す"}</button>
              {last && <button className={button} aria-label="前回の位置を使う" onClick={() => edit({
                header: fromRelative(last.header, image), row: fromRelative(last.row, image),
              })}>前回の位置を使う</button>}
              <div className="flex items-center justify-between gap-1 border-t border-slate-200 pt-4 text-sm">
                <button aria-label="左に0.5度回転" className={button} onClick={() => prepare(scan.source, scan.angle - .5)}>−0.5°</button>
                <span>補正 {scan.angle.toFixed(2)}°</span>
                <button aria-label="右に0.5度回転" className={button} onClick={() => prepare(scan.source, scan.angle + .5)}>＋0.5°</button>
              </div>
              {crop && <p className="text-xs text-slate-600">角度を変えると枠はリセットされます。</p>}
            </>}
            {alert}
            <button aria-label="画像を選び直す" className="cursor-pointer py-2 text-sm text-teal-800 underline" onClick={reset}>画像を選び直す</button>
          </fieldset>
        </div>
      )}
    </main>
  );
}
