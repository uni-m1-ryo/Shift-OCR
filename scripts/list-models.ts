// 使えるGeminiモデルIDを一覧する（キーは表示しない）。実行: node --env-file=.env.local --import tsx scripts/list-models.ts
import { GoogleGenAI } from "@google/genai";

const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
const pager = await ai.models.list({ config: { pageSize: 100 } });
for await (const m of pager) {
  if (m.supportedActions?.includes("generateContent")) console.log(m.name, "|", m.displayName);
}
