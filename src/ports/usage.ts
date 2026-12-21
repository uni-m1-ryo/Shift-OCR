export interface UsageCounter {
  /** Gemini呼び出し前に本人・全体の両上限を確認し、両方を原子的に+1。超過時は加算せず false。 */
  tryConsume(
    userId: string,
    day: string, // YYYY-MM-DD (UTC)
    limits: { perUser: number; global: number },
  ): Promise<boolean>;
}
