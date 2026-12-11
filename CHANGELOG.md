# История изменений — AI Bava Connector

Все значимые изменения проекта **AI Bava Connector** фиксируются в этом файле по контрольным точкам разработки.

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
