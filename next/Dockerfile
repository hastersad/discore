FROM node:20-alpine AS web
WORKDIR /app
COPY client/package.json ./
RUN npm install
COPY client/ ./
RUN npm run build

FROM elixir:1.17-alpine
RUN apk add --no-cache git build-base
WORKDIR /app
ENV MIX_ENV=prod
COPY server/mix.exs ./
RUN mix local.hex --force && mix local.rebar --force && mix deps.get --only prod
COPY server/ ./
COPY --from=web /app/dist ./priv/static
RUN mix compile
CMD ["mix", "run", "--no-halt"]
