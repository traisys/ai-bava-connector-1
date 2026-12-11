# Справочник провайдеров, адресации и моделей — AI Bava Connector

> Справочный документ для разработки и настройки подключений в **AI Bava Connector**.

---

## 1. Схема идентификации моделей в Коннекторе

Для исключения коллизий имён между разными поставщиками в `ConnectorCore` и `GET /v1/models` используется прозрачная двухуровневая адресация:

1. **Прямой идентификатор модели провайдера:** `<providerId>:<apiModel>`
   - Примеры:
     - `openrouter:qwen/qwen3-coder:free`
     - `nvidia:nvidia/nemotron-3.5-super-vl-120b-a12b`
     - `ollama:qwen2.5-coder:14b`
     - `lmstudio:deepseek-r1-distill-qwen-7b`
   - При отправке запроса внешнему провайдеру префикс `<providerId>:` снимается, и в поле `model` передаётся точное имя `apiModel`, ожидаемое данным сервером.
2. **Логический псевдоним (`Model Alias`):** `bava/<alias>`
   - Примеры: `bava/coder`, `bava/fast`, `bava/local`, `bava/vision`, `bava/embed`.
   - Разрешается на стороне `ConnectorCore` в назначенный пользователем `<providerId>:<apiModel>` без необходимости менять настройки в подключённых клиентских приложениях.

---

## 2. Предустановленные провайдеры и движки

### 2.1. Локальные и сетевые inference-серверы (ключ опционален)

| ID пресета | Название | Base URL по умолчанию | Особенности |
|---|---|---|---|
| `ollama` | **Ollama** | `http://localhost:11434/v1` | Поддержка `/v1/*` + нативное обогащение через `GET /api/tags` и `GET /api/ps` (размер параметров, квантование, статус загрузки в VRAM) |
| `lmstudio` | **LM Studio** | `http://localhost:1234/v1` | Локальный OpenAI-совместимый сервер LM Studio (Chat, Streaming, Tools, Embeddings) |
| `llamacpp` | **llama.cpp Server** | `http://localhost:8080/v1` | `llama-server` с поддержкой OpenAI API и опционального `--api-key` |
| `vllm` | **vLLM** | `http://localhost:8000/v1` | Высокопроизводительный локальный/серверный инференс |
| `jan` | **Jan** | `http://localhost:1337/v1` | Локальный API-сервер приложения Jan |
| `koboldcpp` | **KoboldCpp** | `http://localhost:5001/v1` | Совместимый `/v1` интерфейс для GGUF-моделей |
| `localai` | **LocalAI** | `http://localhost:8080/v1` | Локальный мультимодальный OpenAI-compatible сервер |
| `lan-custom` | **Custom LAN / BavaNET Node** | `http://<IP>:<PORT>/v1` | Подключение к моделям на другом ПК локальной сети |

### 2.2. Облачные провайдеры (HTTPS + DPAPI-ключ)

| ID пресета | Название | Base URL | Особенности |
|---|---|---|---|
| `openrouter` | **OpenRouter** | `https://openrouter.ai/api/v1` | Богатые метаданные цен (`:free`), `supported_parameters`, проверка лимитов через `/api/v1/key` |
| `nvidia` | **NVIDIA NIM** | `https://integrate.api.nvidia.com/v1` | Модели линейки Nemotron и открытые MoE/VLM модели |
| `gemini` | **Google Gemini** | `https://generativelanguage.googleapis.com/v1beta/openai` | Особенность стриминга: может завершать `tool_calls` со статусом `finish_reason: "stop"` и полем `extra_content` (`thought_signature`) |
| `openai` | **OpenAI** | `https://api.openai.com/v1` | Использует `max_completion_tokens` вместо `max_tokens` для новых серий моделей |
| `groq` | **Groq** | `https://api.groq.com/openai/v1` | Сверхбыстрый инференс открытых моделей (`gsk_...`) |
| `mistral` | **Mistral AI** | `https://api.mistral.ai/v1` | Модели Codestral / Mistral / Pixtral |
| `cerebras` | **Cerebras** | `https://api.cerebras.ai/v1` | Высокоскоростной облачный инференс (`csk-...`) |
| `deepseek` | **DeepSeek** | `https://api.deepseek.com/v1` | `deepseek-chat`, `deepseek-reasoner` (`reasoning_content`) |
| `together` | **Together AI** | `https://api.together.xyz/v1` | Каталог открытых моделей и эмбеддингов |
| `fireworks` | **Fireworks AI** | `https://api.fireworks.ai/inference/v1` | Быстрый серверный инференс и function calling |
| `xai` | **xAI (Grok)** | `https://api.x.ai/v1` | OpenAI-совместимый API моделей Grok |
| `anthropic` | **Anthropic** | `https://api.anthropic.com/v1` | OpenAI-совместимый слой Claude API |

---

## 3. Практические особенности совместимости протокола

При проксировании запросов через `ConnectorCore` учитываются известные нюансы реальных серверов:

- **`max_tokens` vs `max_completion_tokens`:** OpenAI и ряд новых моделей отклоняют устаревший `max_tokens`; адаптер учитывает `supported_parameters` каталога и семейство провайдера.
- **Потоковый `usage` (`stream_options.include_usage`):** передаётся только тем провайдерам, которые гарантированно поддерживают его без ошибки `400 Bad Request` (либо корректно повторяется/опускается для строгих локальных серверов).
- **Завершение `tool_calls` в стриминге:** часть провайдеров (например, Google Gemini OpenAI endpoint и некоторые сборки локальных движков) присылает валидный массив `tool_calls` с `finish_reason: "stop"` или пустыми `tool_call.id` — парсер чанков нормализует идентификаторы (`call_<N>`) и сохраняет дополнительные поля вроде `extra_content` и `reasoning_content`.
- **Проверка реальных возможностей (`Probe`):** поскольку статический ответ `GET /v1/models` у многих локальных и облачных серверов не сообщает о поддержке `tools`, встроенный инструмент **Probe** позволяет верифицировать фактическую поддержку вызова функций коротким тестовым запросом и сохранить подтверждённый флаг в локальном каталоге.
