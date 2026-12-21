"use client";

const calendarScope = "https://www.googleapis.com/auth/calendar.app.created";
const scopes = [calendarScope, "openid", "email"];

type TokenResponse = { access_token?: string; expires_in?: number | string; error?: string };
type OAuth = {
  initTokenClient(options: {
    client_id: string;
    scope: string;
    login_hint?: string;
    callback(response: TokenResponse): void;
    error_callback(): void;
  }): { requestAccessToken(): void };
  hasGrantedAllScopes(response: TokenResponse, ...scopes: string[]): boolean;
};

function browserOAuth() {
  return (window as Window & { google?: { accounts: { oauth2: OAuth } } }).google?.accounts.oauth2;
}

let loading: Promise<OAuth> | undefined;

function loadOAuth(): Promise<OAuth> {
  const ready = browserOAuth();
  if (ready) return Promise.resolve(ready);
  return loading ??= new Promise<OAuth>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = "https://accounts.google.com/gsi/client";
    script.async = true;
    const fail = () => {
      loading = undefined;
      script.remove();
      reject(new Error("Google認証を読み込めませんでした"));
    };
    script.onerror = fail;
    script.onload = () => {
      const oauth = browserOAuth();
      if (oauth) resolve(oauth);
      else fail();
    };
    document.head.appendChild(script);
  });
}

export function createGoogleToken(load = loadOAuth) {
  let session: { token: string; expires: number } | undefined;
  let cancel: (() => void) | undefined;

  function disconnect() {
    cancel?.();
    session = undefined;
  }

  function connect(loginHint?: string): Promise<void> {
    disconnect();
    const clientId = process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID;
    if (!clientId) return Promise.reject(new Error("GoogleのクライアントIDが未設定です"));

    return new Promise<void>((resolve, reject) => {
      // 切断や時間切れの後に届いた応答で再接続しない。
      function finish(message?: string) {
        if (cancel !== fail) return;
        cancel = undefined;
        clearTimeout(timer);
        if (message) reject(new Error(message));
        else resolve();
      }
      const fail = () => finish("Googleへの接続に失敗しました");
      cancel = fail;
      const timer = setTimeout(() => finish("Googleへの接続が時間切れになりました"), 120_000);

      load().then(oauth => {
        if (cancel !== fail) return;
        oauth.initTokenClient({
          client_id: clientId,
          scope: scopes.join(" "),
          login_hint: loginHint,
          error_callback: fail,
          callback(response) {
            if (cancel !== fail) return;
            try {
              const seconds = Number(response.expires_in);
              if (response.error || !response.access_token || !Number.isFinite(seconds) || seconds <= 60) {
                return fail();
              }
              // 確かめるのはカレンダーの権限だけ。email は "…/auth/userinfo.email" の形で返るため、名前の一致では判定できない。
              if (!oauth.hasGrantedAllScopes(response, calendarScope)) {
                return finish("Googleへのアクセス権限が不足しています");
              }
              session = { token: response.access_token, expires: Date.now() + (seconds - 60) * 1000 };
              finish();
            } catch {
              fail();
            }
          },
        }).requestAccessToken();
      }).catch(fail);
    });
  }

  function isConnected() {
    if (session && Date.now() >= session.expires) session = undefined;
    return !!session;
  }

  function getToken(): string {
    if (!isConnected() || !session) throw Object.assign(new Error(), { name: "HttpError", status: 401 });
    return session.token;
  }

  return { connect, isConnected, getToken, disconnect };
}

export const { connect, isConnected, getToken, disconnect } = createGoogleToken();

/**
 * 接続ボタンを出すときに GIS を先に読み込んでおく。押してから読み込むと、
 * ブラウザが「利用者の操作による」とみなす時間を過ぎ、ポップアップが止められることがある。
 */
export function preloadGoogle(): void {
  loadOAuth().catch(() => undefined); // 失敗しても、押したときに読み込み直す
}
