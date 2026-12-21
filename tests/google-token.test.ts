import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createGoogleToken } from "@/lib/google-token";

type OAuth = Awaited<ReturnType<NonNullable<Parameters<typeof createGoogleToken>[0]>>>;
const response = { access_token: "mock", expires_in: 120 };

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubEnv("NEXT_PUBLIC_GOOGLE_CLIENT_ID", "client");
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

function setup(granted = true) {
  const requestAccessToken = vi.fn();
  const initTokenClient = vi.fn<OAuth["initTokenClient"]>(() => ({ requestAccessToken }));
  const hasGrantedAllScopes = vi.fn(() => granted);
  const api = createGoogleToken(async () => ({ initTokenClient, hasGrantedAllScopes }));
  const pending = api.connect("a@example.com");
  return { api, pending, initTokenClient, requestAccessToken, hasGrantedAllScopes };
}

it("カレンダーの権限を確認し期限の60秒前に失効する", async () => {
  const t = setup();
  await Promise.resolve();
  const config = t.initTokenClient.mock.calls[0]![0];
  expect(config).toMatchObject({
    client_id: "client", login_hint: "a@example.com",
    scope: "https://www.googleapis.com/auth/calendar.app.created openid email",
  });
  expect(t.requestAccessToken).toHaveBeenCalledOnce();
  config.callback(response);
  await t.pending;
  expect(config.scope.split(" ")).toEqual(["https://www.googleapis.com/auth/calendar.app.created", "openid", "email"]);
  expect(t.hasGrantedAllScopes).toHaveBeenCalledWith(response, "https://www.googleapis.com/auth/calendar.app.created");
  vi.advanceTimersByTime(59999);
  expect(t.api.getToken()).toBe("mock");
  vi.advanceTimersByTime(1);
  expect(t.api.isConnected()).toBe(false);
  expect(t.api.getToken).toThrow(expect.objectContaining({ name: "HttpError", status: 401 }));
});

it.each(["権限不足", "error_callback", "時間切れ", "切断"])("%s 後の応答を無視する", async reason => {
  const t = setup(reason !== "権限不足");
  await Promise.resolve();
  const config = t.initTokenClient.mock.calls[0]![0];
  if (reason === "権限不足") config.callback(response);
  if (reason === "error_callback") config.error_callback();
  if (reason === "時間切れ") vi.advanceTimersByTime(120000);
  if (reason === "切断") t.api.disconnect();
  await expect(t.pending).rejects.toThrow(/Google/);
  config.callback(response);
  expect(t.api.isConnected()).toBe(false);
  expect(vi.getTimerCount()).toBe(0);
});

it("GISを一度だけ読み込み、切断時にメモリから消す", async () => {
  const script = { src: "", onload: () => {} };
  const appendChild = vi.fn();
  vi.stubGlobal("document", { createElement: () => script, head: { appendChild } });
  vi.stubGlobal("window", {});
  const api = createGoogleToken();
  const pending = api.connect();
  expect(script.src).toBe("https://accounts.google.com/gsi/client");
  const oauth2: OAuth = {
    initTokenClient: config => ({ requestAccessToken: () => config.callback(response) }),
    hasGrantedAllScopes: () => true,
  };
  Object.assign(window, { google: { accounts: { oauth2 } } });
  script.onload();
  await pending;
  expect(api.isConnected()).toBe(true);
  api.disconnect();
  expect(api.isConnected()).toBe(false);
  await api.connect();
  expect(appendChild).toHaveBeenCalledOnce();
});
