# История изменений — AI Bava Connector

Все значимые изменения проекта **AI Bava Connector** фиксируются в этом файле по контрольным точкам разработки.

---

## 0.1.4 — Новая фирменная иконка и бейджи провайдеров в таблице моделей

### Реализовано

- **Фирменная иконка приложения (`build/icon.ico`):**
  - Старая иконка с буквой `A` заменена на новую круглую бирюзовую иконку сетевого узла (`Hub`) в 7 разрешениях (от 16×16 до 256×256) — для заголовка окна, панели задач, системного трея Windows и исполняемых файлов `Setup` / `Portable`.
- **Отображение провайдера в `Models & Aliases` (`ModelsView.tsx`):**
  - В таблицу моделей добавлен явный бейдж подключённого провайдера (`NVIDIA NIM`, `OpenRouter` и др.) и отображение полного префиксованного ID (`nvidia:...`, `openrouter:...`).
- **Дистрибуция (`release/0.1.4/`):**
  - Собраны `AI-Bava-Connector-Setup-0.1.4.exe` и `AI-Bava-Connector-Portable-0.1.4.exe`.

---

## 0.1.3 — Единая маркировка провайдера в `/v1/models`

### Реализовано

- **Унификация префиксов провайдера (`provider-discovery.cts`, `connector-core.cts`):**
  - Все модели в каталоге и в ответе `GET /v1/models` (включая **NVIDIA NIM**) теперь всегда имеют явный префикс `<providerId>:` (например, `nvidia:nvidia/nemotron-3.5-super-vl-120b-a12b`, `nvidia:minimaxai/minimax-m3.1-flash`, `openrouter:nvidia/nemotron-3.5-super-vl:free`).
  - В объекты `GET /v1/models` добавлены поля `display_name` (вида `NVIDIA NIM / minimaxai/minimax-m3.1-flash` и `bava/coder → NVIDIA NIM / ...`) и `provider_name`, чтобы в AI Bava Coder и внешних клиентах провайдер модели был виден сразу.
  - В `ProviderCatalogStore.resolve` сохранена полная обратная совместимость со старыми кэшированными записями NVIDIA без префикса.
- **Дистрибуция (`release/0.1.3/`):**
  - Собраны `AI-Bava-Connector-Setup-0.1.3.exe` и `AI-Bava-Connector-Portable-0.1.3.exe`.

---

## 0.1.2 — Integration & Windows x64 Release

### Реализовано

- **Интеграционные и регрессионные проверки (`test/integration-012.test.cjs`):**
  - Подтверждено сквозное проксирование потокового **Tool Calling** (`SSE`) через логический псевдоним `bava/coder` с авторизацией по профилю клиента **`AI Bava Coder`**.
  - Подтверждён принудительный обрыв активного стрима (`ConnectionMonitor.abort`) с немедленной отменой upstream-запроса и фиксацией статуса `aborted`.
  - Подтверждено полное сохранение и восстановление всех настроек, ключей (DPAPI), алиасов `bava/*`, профилей клиентов и статистики `Resource Usage` после перезапуска.
- **Оптимизация упаковки Windows x64:**
  - Фронтенд-зависимости (`react`, `@mui/*`, `@emotion/*`) перенесены в `devDependencies`, так как полностью бандлятся Vite в `dist/frontend/` с разбиением чанков (`manualChunks`), что исключило попадание лишних файлов `node_modules` в `app.asar`.
- **Дистрибуция (`release/0.1.2/`):**
  - Собраны установочный дистрибутив `AI-Bava-Connector-Setup-0.1.2.exe` (NSIS x64) и переносимая сборка `AI-Bava-Connector-Portable-0.1.2.exe`.

---

## 0.1.1 — Desktop Interface (React + Vite + Material UI) & System Tray

### Реализовано

- **Фронтенд на React + Vite + Material UI (`src/frontend/`):**
  - Настроен сборочный пайплайн `tsc && vite build` (`tsconfig.frontend.json`, `vite.config.mjs`) с отдачей бандла через защищённый протокол `app://` в Electron.
  - Создана фирменная тёмная и светлая тема шлюза (`gateway-theme.ts`, бирюзово-циановый акцент, моноширинная типографика для URL, ID моделей, задержек и токенов) для визуального отличия от AI Bava Coder.
  - **Gateway Top Bar и левая панель навигации (`GatewayLayout.tsx`):** статус локального API (`127.0.0.1:11435`), Start/Stop, быстрое копирование Base URL, быстрый тумблер `Paid Lock`, переключатель темы и живой список провайдеров со светофором статуса.
  - **Правая панель `Live Connections Monitor` (`LiveConnectionsPanel.tsx`):** «мини-Wireshark» уровня соединений — активные потоки с таймером, фазой и кнопкой принудительного обрыва **`Abort`**, плюс фильтруемый журнал последних соединений (`All / Active / Errors`, `TTFT`, длительность, токены) без записи текстов промптов.
  - **Разделы пульта:**
    - `DashboardView.tsx` — сводка KPI, карточка **`Quick Connect`** (готовые параметры для AI Bava Coder, PowerShell `curl`, OpenAI SDK) и таблица **`Resource Usage`** по провайдерам и клиентам.
    - `ProvidersView.tsx` — управление облачными провайдерами (добавление из пресетов/HTTPS, редактирование, шифрованный ввод ключей DPAPI, тест и загрузка моделей, проверка лимитов).
    - `ModelsView.tsx` — каталог и витрина моделей (`All / Free-Only / Selected`), `Paid Lock`, кнопка экспресс-проверки **`Probe`** (`TTFT`, `tok/s`, `Tools`) и редактор логических псевдонимов **`bava/*`**.
    - `ClientsView.tsx` — управление именованными профилями клиентских приложений (Bearer-токены, включение/отключение, ротация).
    - `TestChatView.tsx` — вспомогательный диагностический чат с потоковым выводом, остановкой и отображением метрик.
    - `SettingsView.tsx` — настройка адреса/порта API, авторизации клиентов, темы и поведения системного трея.
- **Системный трей Windows (`src/backend/app/bootstrap/tray.cts`):**
  - Сворачивание окна в трей без остановки локального API-сервера (настраивается в `Settings`), контекстное меню трея (статус, копирование Base URL, старт/стоп API, полный выход с корректным завершением активных потоков).

---

## 0.1.0 — Connector Core & Unified API

### Реализовано

- **Изоляция продукта и очистка шаблона:**
  - Идентификаторы проекта переведены на `ai-bava-connector` / `AI-Bava-Connector` / `com.bavastudio.aibavaconnector` (`%APPDATA%\AI-Bava-Connector`), версия установлена в `0.1.0`.
  - Удалены модули и зависимости кодера (`agent/`, `workspace/`, `approval/`, парсеры PDF/DOCX `mammoth`, `pdfjs-dist`, `koffi`).
- **Модернизация подсистемы провайдеров (`src/backend/providers/`):**
  - Добавлены облачные пресеты: `Google Gemini`, `OpenAI`, `Groq`, `Mistral AI`, `Cerebras`, `DeepSeek`, `Together AI`, `Fireworks AI`, `xAI (Grok)`, `Anthropic (OpenAI Compat)` наряду со встроенными `NVIDIA NIM` и `OpenRouter`.
  - В `ProviderRegistryStore` добавлено редактирование провайдеров (`update`), поддержка пользовательских HTTP-заголовков, включения/отключения провайдеров и архитектурный задел под будущие локальные `http://` провайдеры без обязательного API-ключа (`v0.2.0`).
  - Реализован экспресс-тест моделей `probeProviderModel` (`TTFT`, `tok/s`, проверка streaming и `Tool Calling`) с сохранением результатов в `ProviderCatalogStore`.
  - Реализован универсальный проксирующий адаптер `openai-proxy.cts` для `chat/completions` (`stream: true` SSE и `stream: false` JSON, автоматический retry backoff) и `embeddings`.
- **Независимое от Electron ядро и локальный API (`src/backend/connector/`, `src/backend/storage/`, `src/backend/chat/`):**
  - Хранилища с атомарной записью: `ConnectorSettingsStore`, `ModelAliasStore` (`bava/*`), `ClientProfileStore` (именные Bearer-токены с преднастроенным профилем `AI Bava Coder`), `ResourceUsageStore`.
  - `ConnectionMonitor` — отслеживание активных и последних соединений (только метаданные, без текстов промптов/ответов) с принудительной отменой (`abort`).
  - `ConnectorCore` — разрешение алиасов `bava/*`, фильтрация витрины моделей (`all` / `free-only` / `selected`), жёсткий замок `Paid Lock`, проксирование `chat/completions`, `embeddings` и `probeModel`.
  - `UnifiedApiServer` (`node:http`, `127.0.0.1:11435` по умолчанию): `GET /health`, `GET /v1/models`, `POST /v1/chat/completions`, `POST /v1/embeddings`, авторизация по профилям клиентов и корректное завершение активных потоков.
  - Лёгкий `TestChatService` поверх `ConnectorCore` и обновлённая Electron-оболочка (`preload`, валидированный IPC `window.connector`, стартовая диагностическая заглушка UI до `v0.1.1`).
- **Проверки:** добавлены и пройдены целевые тесты `test/architecture.test.cjs`, `test/connector-core.test.cjs`, `test/unified-api-server.test.cjs`.
