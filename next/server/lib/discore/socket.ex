defmodule Discore.Socket do
  @behaviour WebSock
  alias Discore.{Bus, Store}

  @impl true
  def init(%{user: user}) do
    Registry.register(Discore.Registry, {:user, user}, nil)
    Bus.presence()

    hello = %{type: "hello", user: user, friends: Store.friends(user), online: Bus.online()}
    {:push, {:text, Jason.encode!(hello)}, %{user: user}}
  end

  @impl true
  def handle_in({text, [opcode: :text]}, state) do
    case Jason.decode(text) do
      {:ok, msg} -> handle_msg(msg, state)
      _ -> {:ok, state}
    end
  end

  def handle_in(_, state), do: {:ok, state}

  @impl true
  def handle_info({:push, payload}, state),
    do: {:push, {:text, Jason.encode!(payload)}, state}

  def handle_info(_, state), do: {:ok, state}

  @impl true
  def terminate(_reason, %{user: user}) do
    Registry.unregister(Discore.Registry, {:user, user})
    Bus.presence()
    :ok
  end

  defp handle_msg(%{"type" => "ping"}, state),
    do: reply(%{type: "pong"}, state)

  defp handle_msg(%{"type" => "history", "channel" => ch}, %{user: me} = state) do
    case resolve(me, ch) do
      {:ok, key, _kind} ->
        reply(%{type: "history", channel: ch, messages: Store.history(key)}, state)

      :error ->
        {:ok, state}
    end
  end

  defp handle_msg(%{"type" => "send", "channel" => ch, "text" => text}, %{user: me} = state)
       when is_binary(text) do
    text = text |> String.trim() |> String.slice(0, 2000)

    with true <- text != "",
         {:ok, key, kind} <- resolve(me, ch) do
      msg = %{id: new_id(), from: me, text: text, at: System.system_time(:millisecond)}
      Store.add_message(key, msg)

      case kind do
        :general ->
          Bus.push_all(%{type: "message", channel: "general", message: msg})

        {:dm, other} ->
          Bus.push(me, %{type: "message", channel: "dm:" <> other, message: msg})
          Bus.push(other, %{type: "message", channel: "dm:" <> me, message: msg})
      end

      {:ok, state}
    else
      _ -> {:ok, state}
    end
  end

  defp handle_msg(%{"type" => "friend_add", "name" => name}, %{user: me} = state) do
    name = name |> to_string() |> String.trim() |> String.downcase()

    cond do
      name == me ->
        reply(%{type: "error", error: "Нельзя добавить самого себя"}, state)

      not Store.user_exists?(name) ->
        reply(%{type: "error", error: "Пользователь не найден"}, state)

      true ->
        Store.add_friend(me, name)
        Bus.push(me, %{type: "friends", friends: Store.friends(me)})
        Bus.push(name, %{type: "friends", friends: Store.friends(name)})
        {:ok, state}
    end
  end

  defp handle_msg(_other, state), do: {:ok, state}

  defp resolve(_me, "general"), do: {:ok, "general", :general}

  defp resolve(me, "dm:" <> other) do
    if other != me and Store.user_exists?(other) do
      {:ok, "dm:" <> Enum.join(Enum.sort([me, other]), ":"), {:dm, other}}
    else
      :error
    end
  end

  defp resolve(_me, _other), do: :error

  defp reply(map, state), do: {:push, {:text, Jason.encode!(map)}, state}
  defp new_id, do: :crypto.strong_rand_bytes(8) |> Base.url_encode64(padding: false)
end
