defmodule Discore.Bus do
  @moduledoc "Рассылка сообщений подключённым пользователям."

  def online do
    Registry.select(Discore.Registry, [{{{:user, :"$1"}, :_, :_}, [], [:"$1"]}])
    |> Enum.uniq()
    |> Enum.sort()
  end

  def push(user, payload) do
    Registry.dispatch(Discore.Registry, {:user, user}, fn entries ->
      for {pid, _} <- entries, do: send(pid, {:push, payload})
    end)
  end

  def push_all(payload), do: Enum.each(online(), &push(&1, payload))

  def presence, do: push_all(%{type: "presence", online: online()})
end
