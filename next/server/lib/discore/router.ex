defmodule Discore.Router do
  use Plug.Router

  plug Plug.Static, at: "/", from: {:discore, "priv/static"}, only: ~w(assets favicon.svg)
  plug :match
  plug Plug.Parsers, parsers: [:json], pass: ["*/*"], json_decoder: Jason
  plug :dispatch

  get "/health" do
    send_resp(conn, 200, "ok")
  end

  post "/api/register" do
    result =
      Discore.Store.register(conn.body_params["username"], conn.body_params["password"])

    auth_reply(conn, result)
  end

  post "/api/login" do
    result = Discore.Store.login(conn.body_params["username"], conn.body_params["password"])
    auth_reply(conn, result)
  end

  get "/ws" do
    conn = fetch_query_params(conn)

    case Discore.Store.user_for_token(conn.query_params["token"]) do
      nil ->
        send_resp(conn, 401, "unauthorized")

      user ->
        conn
        |> WebSockAdapter.upgrade(Discore.Socket, %{user: user}, timeout: 120_000)
        |> halt()
    end
  end

  get _ do
    path = Path.join(:code.priv_dir(:discore), "static/index.html")

    conn
    |> put_resp_content_type("text/html")
    |> send_file(200, path)
  end

  match _ do
    send_resp(conn, 404, "not found")
  end

  defp auth_reply(conn, {:ok, token, user}),
    do: json(conn, 200, %{token: token, user: user})

  defp auth_reply(conn, {:error, message}),
    do: json(conn, 400, %{error: message})

  defp json(conn, status, data) do
    conn
    |> put_resp_content_type("application/json")
    |> send_resp(status, Jason.encode!(data))
  end
end
