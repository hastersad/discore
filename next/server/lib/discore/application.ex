defmodule Discore.Application do
  use Application

  @impl true
  def start(_type, _args) do
    port = String.to_integer(System.get_env("PORT") || "4000")

    children = [
      {Registry, keys: :duplicate, name: Discore.Registry},
      Discore.Store,
      {Bandit, plug: Discore.Router, scheme: :http, ip: :any, port: port}
    ]

    Supervisor.start_link(children, strategy: :one_for_one, name: Discore.Supervisor)
  end
end
