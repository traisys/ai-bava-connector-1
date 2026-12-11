# Architecture Rules — AI Bava Connector

Этот документ фиксирует целевую модульную архитектуру и правила зависимостей проекта **AI Bava Connector**.

> **Текущий статус репозитория:** документация подготовлена под целевую архитектуру **AI Bava Connector (v0.1.0–0.1.2)**. Исходный код находится на этапе очистки от наследия шаблона кодера и миграции фронтенда на React + Vite + Material UI.

---

## 1. Корневое разделение слоёв (`src/`)

В корне `src/` располагаются только три изолированных слоя:

```text
src/
├── shared/                  # Общие контракты IPC, схемы Unified API, типы данных и чистые утилиты
│   ├── contracts/           # Типизированные контракты preload <-> main (window.connector)
│   ├── types/               # Модели данных: провайдеры, модели, алиасы, профили клиентов, соединения, настройки
│   └── utils/               # Чистые функции (ошибки, валидаторы, агрегация метрик) без Node, Electron и DOM
│
├── backend/                 # Серверная и системная логика (Node.js + оболочка Electron)
│   ├── providers/           # Реестр провайдеров, каталог и витрина моделей, discovery (в т.ч. Ollama), probe, лимиты, ключи, адаптеры
│   ├── connector/           # Ядро коннектора (ConnectorCore, Model Aliases, Paid Lock, ConnectionMonitor) и HTTP-сервер (UnifiedApiServer)
│   ├── chat/                # Лёгкий диагностический сервис Test Chat поверх ConnectorCore
│   ├── storage/             # Атомарное JSON-хранение настроек, алиасов, профилей клиентов и статистики Resource Usage
│   └── app/                 # Оболочка Electron: main, окно, System Tray, app:// / Vite dev, preload, DPAPI safeStorage, IPC-роутеры
│
└── frontend/                # Графический пульт управления (React + TypeScript + Vite + Material UI)
    ├── api/                 # Типизированный клиент к window.connector и подписки на live-события
    ├── theme/               # Светлая и тёмная темы MUI с визуальной идентичностью Коннектора
    ├── layout/              # Каркас окна: Gateway Top Bar, Left Navigation Rail, Center Workspace, Right Live Monitor
    ├── features/            # Функциональные разделы:
    │   ├── dashboard/       # Состояние API-сервера, Quick Connect, сводка провайдеров и Resource Usage
    │   ├── providers/       # Добавление, редактирование, проверка облачных и локальных провайдеров, управление ключами
    │   ├── models/          # Каталог моделей, фильтрация, витрина (Curation), Paid Lock, Model Aliases (bava/*), экспресс-Probe
    │   ├── connections/     # Правая панель Live Connections Monitor («мини-Wireshark» уровня соединений + Abort)
    │   ├── test-chat/       # Вспомогательный диагностический чат с выбором модели и потоковым выводом
    │   ├── clients/         # Именованные профили клиентских приложений (Client Tokens)
    │   └── settings/        # Настройки локального API-сервера, System Tray, интерфейса и резервного копирования конфигурации
    └── components/          # Переиспользуемые компактные UI-элементы (статус-точки, бейджи, моноширинные поля копирования)
```

---

## 2. Строгое направление зависимостей

1. **`shared/`** не импортирует ничего из `backend/`, `frontend/`, `electron`, `react`, `@mui/*` или модулей `node:*`.
2. **`backend/app/`** — **единственный** слой backend, которому разрешено импортировать `electron` (`BrowserWindow`, `ipcMain`, `Tray`, `Menu`, `safeStorage`, `protocol`).
3. **Независимость ядра под AI Bava Gateway:** доменные слои `backend/providers/`, `backend/connector/`, `backend/storage/` и `backend/chat/` **не импортируют** `electron`, `backend/app/` и `frontend/`. Шифрование ключей передаётся через абстрактный интерфейс `KeyEncryption`, что позволяет запускать `ConnectorCore` и `UnifiedApiServer` в чистом Node.js без графической оболочки.
4. **`backend/providers/`** не зависит от `backend/connector/` и `backend/chat/` — наоборот, `ConnectorCore` оркестрирует реестр провайдеров, каталог моделей, хранилище ключей и адаптеры запросов.
5. **`frontend/`** собирается через Vite, импортирует из `shared/` только контракты, типы и чистые утилиты, а с Electron взаимодействует исключительно через типизированный мост `preload` (`src/frontend/api/`).

---

## 3. Ключевые архитектурные механизмы

### 3.1. Адресация моделей и псевдонимы (`Model Aliases`)

- Каждая реальная модель адресуется однозначным идентификатором `<providerId>:<apiModel>` (с обратной совместимостью для встроенных идентификаторов при необходимости).
- Пользовательские логические псевдонимы вида `bava/<alias>` (например, `bava/coder`, `bava/fast`, `bava/local`, `bava/vision`) разрешаются внутри `ConnectorCore` в целевой `<providerId>:<apiModel>` до вызова адаптера провайдера и публикуются в `GET /v1/models` наряду с разрешёнными моделями витрины.

### 3.2. Unified API Server (`node:http`)

- Работает на встроенном `node:http` без тяжёлых веб-фреймворков.
- По умолчанию слушает только loopback `127.0.0.1:11435` (порт и интерфейс настраиваются пользователем).
- Поддерживаемые маршруты:
  - `GET /health` — статус сервера, версия, аптайм, число активных провайдеров и доступных моделей.
  - `GET /v1/models` — OpenAI-совместимый список моделей с учётом пользовательской витрины (`Curation`), `Paid Lock` и активных `Model Aliases`.
  - `POST /v1/chat/completions` — проксирование запросов в режиме `stream: true` (SSE) и `stream: false` (JSON) с поддержкой `tools` / `tool_choice`, параметров генерации и отмены по `AbortSignal`.
  - `POST /v1/embeddings` — проксирование запросов векторных эмбеддингов к совместимым локальным (Ollama и др.) и облачным провайдерам.

### 3.3. Live Connections Monitor и приватность

- Каждое входящее обращение к `UnifiedApiServer` (а также вызов из встроенного `Test Chat`) регистрируется в `ConnectionMonitor` с собственным `AbortController`.
- В UI в реальном времени транслируются **только метаданные соединения**: `connectionId`, имя клиентского профиля (`Client Profile` или `User-Agent`), маршрут, провайдер, модель (и исходный алиас, если использовался), фаза (`connecting`, `streaming`, `completed`, `error`, `aborted`, `retrying`), HTTP-код, `TTFT`, длительность и счётчики токенов.
- Тексты промптов, системных инструкций и ответов моделей в мониторе соединений **не сохраняются и не логируются**.

### 3.4. Изоляция данных и безопасность

- Профиль приложения изолирован от AI Bava Coder:
  - `appId`: `com.bavastudio.aibavaconnector`
  - Каталог данных: `%APPDATA%\AI-Bava-Connector`
- Все файлы состояния (`connector-settings.json`, `providers.json`, `provider-models.json`, `model-aliases.json`, `client-profiles.json`, `usage-stats.json`) записываются атомарно через временный файл `*.tmp` + `rename`.
- Ключи провайдеров хранятся в отдельных зашифрованных бинарных файлах DPAPI (`provider-<id>-key.bin`); локальные провайдеры могут работать без файла ключа.

---

## 4. Правила декомпозиции и цикл сборки

- **Размер модулей:** ориентир — до **300–400 строк** на файл; при разрастании модуля выполняется декомпозиция по ответственности.
- **Сборка:**
  - `backend` и `shared` компилируются через `tsc` в `dist/backend` и `dist/shared`.
  - `frontend` собирается через Vite в `dist/frontend` и отдаётся в окне Electron через защищённый протокол `app://` со строгим CSP (в режиме разработки допускается подключение к локальному Vite dev-серверу).
- **Проверки между шагами:** `npm run check` (проверка типов backend + frontend), `npm run build` и целевые тесты изменённых модулей (`node --test`), включая тест архитектурных границ.
- **Дистрибуция (только на релизном рубеже):** сборка Windows x64 Installer (NSIS) и Portable EXE через `electron-builder`.
