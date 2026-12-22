// プライバシーの説明（ログイン不要。proxy の対象外で、AccountGuard も通さない）。
// 中身は docs/requirements.md の「データの置き場所と削除」と合わせる。
import Link from "next/link";
import type { ReactNode } from "react";

export const metadata = { title: "プライバシーについて | シフトOCR" };

function Section({ title, children }: { title: string; children: ReactNode }) {
  return <section className="grid gap-2">
    <h2 className="text-lg font-bold">{title}</h2>
    {children}
  </section>;
}

const rows: [string, string, string, string][] = [
  ["あなたの端末", "確認中の下書き、切り出した画像", "最長7日", "登録が終わったとき、ログアウトしたとき"],
  ["あなたの端末（ブラウザのメモリ）", "Googleカレンダーへ書き込むための一時的な許可", "ページを閉じるまで", "ページを閉じたとき"],
  ["Neon（データベース、シンガポール）", "メールアドレス・名前・プロフィール画像のURL、ログイン中の端末（IPアドレス・ブラウザの種類）、設定、凡例、読み取ったシフト、カレンダーへの登録の記録、1日の読み取り回数、共有リンク（鍵はハッシュだけ。期限と無効にした日時）", "アカウントがある間", "設定画面の「アカウントとすべてのデータを削除」"],
  ["Neon（共有ページの回数制限）", "共有ページを開いた送信元の IP アドレスを、秘密の値と合わせて変換した値（元の IP アドレスには戻せません）と回数", "1日（1日を過ぎたものは、次に共有ページが使われたときに消えます）", "自動で消えます"],
  ["Vercel（アプリの置き場所、シンガポール）", "プログラムと設定だけ。あなたのデータは保存しません", "—", "—"],
  ["Google（Gemini API）", "切り出した画像と、その読み取り結果", "Googleの規約によります（不正利用の検知のため一定期間保持されます）", "このアプリからは消せません"],
  ["あなたのGoogleカレンダー", "このアプリが作った「シフト」カレンダーと、その中の予定", "あなたが消すまで", "Googleカレンダーで「シフト」カレンダーを削除"],
];

export default function PrivacyPage() {
  return <main className="mx-auto grid max-w-2xl gap-6 px-4 py-10 text-slate-900">
    <h1 className="text-2xl font-bold">プライバシーについて</h1>
    <p>シフトOCRは、シフト表の写真から自分の勤務を読み取り、カレンダーに登録するためのアプリです。登録した人だけが使えます。何をどこに保存し、どこへ送るかを説明します。</p>

    <Section title="写真の扱い">
      <p>写真は、あなたの端末の中で自分の行だけを切り出し、ほかの人の名前を塗りつぶしてから送ります。写真そのものはサーバーに保存しません。</p>
      <p>シフト表を撮影して外部に送ってよいかは、勤務先の規則を確認してください。</p>
    </Section>

    <Section title="保存する場所と消し方">
      <div className="overflow-x-auto">
        <table className="w-full min-w-[36rem] border-collapse text-sm">
          <thead>
            <tr className="border-b border-slate-300 text-left">
              <th className="p-2">場所</th><th className="p-2">中身</th><th className="p-2">保存期間</th><th className="p-2">消し方</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(([place, what, keep, remove]) => <tr key={place} className="border-b border-slate-200 align-top">
              <td className="p-2 font-medium">{place}</td><td className="p-2">{what}</td><td className="p-2">{keep}</td><td className="p-2">{remove}</td>
            </tr>)}
          </tbody>
        </table>
      </div>
      <p>アカウントを削除すると、Neonに保存したデータはすべて消えます。Googleカレンダーに入った予定と、共有した相手のカレンダーに入った予定は消えません。</p>
    </Section>

    <Section title="共有リンク">
      <p>共有リンクを開いた人には、その月の勤務の日付・時刻と「勤務 D」のような記号つきのタイトルだけを見せます。あなたの名前、メールアドレス、職場名、休みや有給は見せません。</p>
      <p>リンクは作ってから7日で使えなくなります。設定画面から、いつでも無効にできます。相手がすでに取り込んだ予定は、無効にしても消えません。</p>
    </Section>

    <Section title="Googleアカウントの権限">
      <p>ログインでは、メールアドレス、名前、プロフィール画像のURLだけを受け取ります。</p>
      <p>カレンダーへの登録では、このアプリが作ったカレンダーとその中の予定だけを扱える権限を、登録のたびに求めます。あなたのほかのカレンダーや予定は読めません。この権限はブラウザのメモリにだけ置き、保存しません。</p>
      <p>許可を取り消したいときは、Googleアカウントの「サードパーティ製のアプリとサービス」から、このアプリへのアクセスを削除してください。</p>
    </Section>

    <Section title="そのほか">
      <p>写真、読み取り結果の全文、Googleの許可（トークン）、名前をログに書き出しません。広告や分析のための追跡はしていません。</p>
    </Section>

    <p><Link href="/" className="text-teal-800 underline">ホームに戻る</Link></p>
  </main>;
}
