defmodule Discore.Store do
  @moduledoc """
  Аккаунты, друзья и история сообщений.
  Пока всё хранится в памяти: после перезапуска сервера данные сбрасываются.
  На следующем этапе заменим на PostgreSQL.
  """
  use GenServer

  @max_history 200

  def start_link(_), do: GenServer.start_link(__MODULE__, nil, name: __MODULE__)

  def register(user, pass), do: GenServer.call(__MODULE__, {:register, user, pass})
  def login(user, pass), do: GenServer.call(__MODULE__, {:login, user, pass})
  def user_for_token(token), do: GenServer.call(__MODULE__, {:user_for_token, token})
  def user_exists?(user), do: GenServer.call(__MODULE__, {:exists, user})
  def friends(user), do: GenServer.call(__MODULE__, {:friends, user})
  def add_friend(user, friend), do: GenServer.call(__MODULE__, {:add_friend, user, friend})
  def add_message(key, msg), do: GenServer.call(__MODULE__, {:add_message, key, msg})
  def history(key), do: GenServer.call(__MODULE__, {:history, key})

  @impl true
  def init(_), do: {:ok, %{users: %{}, tokens: %{}, friends: %{}, messages: %{}}}

  @impl true
  def handle_call({:register, name, pass}, _from, s) do
    name = normalize(name)

    cond do
      not Regex.match?(~r/^[a-z0-9_]{3,20}$/, name) ->
        {:reply, {:error, "Имя: 3–20 символов, латиница, цифры и _"}, s}

      not is_binary(pass) or String.length(pass) < 6 ->
        {:reply, {:error, "Пароль: минимум 6 символов"}, s}

      Map.has_key?(s.users, name) ->
        {:reply, {:error, "Такое имя уже занято"}, s}

      true ->
        salt = :crypto.strong_rand_bytes(16)
        token = new_token()
        users = Map.put(s.users, name, %{salt: salt, hash: hash(pass, salt)})
        tokens = Map.put(s.tokens, token, name)
        {:reply, {:ok, token, name}, %{s | users: users, tokens: tokens}}
    end
  end

  def handle_call({:login, name, pass}, _from, s) do
    name = normalize(name)
    user = Map.get(s.users, name)

    if user && is_binary(pass) && Plug.Crypto.secure_compare(hash(pass, user.salt), user.hash) do
      token = new_token()
      {:reply, {:ok, token, name}, %{s | tokens: Map.put(s.tokens, token, name)}}
    else
      {:reply, {:error, "Неверное имя или пароль"}, s}
    end
  end

  def handle_call({:user_for_token, token}, _from, s),
    do: {:reply, Map.get(s.tokens, token), s}

  def handle_call({:exists, name}, _from, s),
    do: {:reply, Map.has_key?(s.users, name), s}

  def handle_call({:friends, name}, _from, s),
    do: {:reply, s.friends |> Map.get(name, MapSet.new()) |> Enum.sort(), s}

  def handle_call({:add_friend, a, b}, _from, s) do
    friends =
      s.friends
      |> Map.update(a, MapSet.new([b]), &MapSet.put(&1, b))
      |> Map.update(b, MapSet.new([a]), &MapSet.put(&1, a))

    {:reply, :ok, %{s | friends: friends}}
  end

  def handle_call({:add_message, key, msg}, _from, s) do
    list = [msg | Map.get(s.messages, key, [])] |> Enum.take(@max_history)
    {:reply, :ok, %{s | messages: Map.put(s.messages, key, list)}}
  end

  def handle_call({:history, key}, _from, s),
    do: {:reply, s.messages |> Map.get(key, []) |> Enum.reverse(), s}

  defp normalize(name), do: name |> to_string() |> String.trim() |> String.downcase()
  defp hash(pass, salt), do: :crypto.pbkdf2_hmac(:sha256, pass, salt, 100_000, 32)
  defp new_token, do: :crypto.strong_rand_bytes(24) |> Base.url_encode64(padding: false)
end
