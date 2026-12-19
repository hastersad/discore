export type Msg = { id: string; from: string; text: string; at: number };
export type Session = { token: string; user: string };

export async function auth(
  kind: "login" | "register",
  username: string,
  password: string
): Promise<Session> {
  const res = await fetch(`/api/${kind}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ username, password }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error ?? "Не удалось связаться с сервером");
  return data as Session;
}
