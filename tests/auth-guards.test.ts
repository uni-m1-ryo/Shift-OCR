import { afterEach, expect, it, vi } from "vitest";
import { isAllowedEmail, parseAllowedEmails } from "@/lib/server/allowlist";
import { isSameOrigin } from "@/lib/server/request";

afterEach(() => vi.unstubAllEnvs());

it("許可リストは空白・大文字小文字・空の項目を吸収する", () => {
  expect([...parseAllowedEmails(" Me@Gmail.com, ,friend@gmail.com,notanemail ")]).toEqual(["me@gmail.com", "friend@gmail.com"]);
  expect(parseAllowedEmails(undefined).size).toBe(0);
});

it("確認済みで、リストに載っているメールだけ通す", () => {
  const list = parseAllowedEmails("me@gmail.com");
  expect(isAllowedEmail("ME@gmail.com", true, list)).toBe(true);
  expect(isAllowedEmail("me@gmail.com", false, list)).toBe(false);
  expect(isAllowedEmail("me@gmail.com", undefined, list)).toBe(false);
  expect(isAllowedEmail("other@gmail.com", true, list)).toBe(false);
  expect(isAllowedEmail(null, true, list)).toBe(false);
  expect(isAllowedEmail("me@gmail.com", true, new Set())).toBe(false);
});

const post = (origin?: string) => new Request("http://localhost:3000/api/x", { method: "POST", headers: origin ? { origin } : {} });

it("送信元は BETTER_AUTH_URL と一致するときだけ通す", () => {
  vi.stubEnv("BETTER_AUTH_URL", "https://shift.example.app");
  expect(isSameOrigin(post("https://shift.example.app"))).toBe(true);
  expect(isSameOrigin(post("http://localhost:3000"))).toBe(false);
  expect(isSameOrigin(post("https://shift.example.app.evil.com"))).toBe(false);
  expect(isSameOrigin(post())).toBe(false);
});

it("BETTER_AUTH_URL が無ければ要求先と比べる", () => {
  vi.stubEnv("BETTER_AUTH_URL", "");
  expect(isSameOrigin(post("http://localhost:3000"))).toBe(true);
  expect(isSameOrigin(post("http://localhost:3001"))).toBe(false);
});
