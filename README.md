# К столу

[![Static checks](https://github.com/kulev2525/k-stolu/actions/workflows/quality.yml/badge.svg)](https://github.com/kulev2525/k-stolu/actions/workflows/quality.yml)

Веб-помощник для одновременного приготовления 2–3 блюд. Общий план учитывает занятость человека, конфорок, духовки и посуды и помогает подать блюда примерно одновременно.

## Состояние проекта

Выберите 2–3 блюда из каталога или добавьте своё, настройте профиль кухни и нажмите «Составить план». Экран «Сейчас» показывает текущие шаги и таймеры. Кнопки «Готово», «+2 мин» и «+5 мин» обновляют оставшийся план. Ход готовки сохраняется в браузере. Каталог содержит 10 рецептов с поиском по названию.

Целевой срок подготовки прототипа — 3 декабря 2026 года. Следующий этап — тестирование прототипа.

## Технологии

- интерфейс: React, TypeScript, Vite;
- сервер: Python 3.12, FastAPI;
- каталог: PostgreSQL в Supabase, YAML для локального запуска без базы;
- проверки: Ruff, ESLint, Prettier; далее pytest, Hypothesis, Vitest и Playwright.

## Структура

```text
backend/           Сервер и независимое ядро планировщика
frontend/          Выбор блюд, настройки кухни, план и выполнение готовки
recipes/           Каталог рецептов для запуска без базы
supabase/          Схема PostgreSQL и загрузка начального каталога
docs/              Требования, архитектура и проверки качества
.github/           Автоматические проверки и шаблоны задач
```

## Команда

| Участник       | Роль                |
| -------------- | ------------------- |
| Кулев Андрей   | Главный тестировщик |
| Крюков Арсений | Продакт-менеджер    |
| Смирнов Максим | Архитектор ПО       |

## Документация

[Требования](docs/requirements.md) · [Архитектура](docs/architecture.md) · [Проверки качества](docs/quality.md)

## Локальный запуск

Выполните команды из корня репозитория с Python 3.12.

```sh
python -m pip install -r backend/requirements.txt
python -m uvicorn backend.main:app
```

Если порт 8000 уже занят и [каталог API](http://127.0.0.1:8000/api/recipes) открывается, используйте работающий сервер.

Во втором терминале из корня репозитория запустите интерфейс. Используйте Node.js 22.13+ из ветки 22 или Node.js 24 и новее.

```sh
npm --prefix frontend ci
npm --prefix frontend run dev -- --host 127.0.0.1
```

Если Windows PowerShell блокирует `npm.ps1`, замените `npm` на `npm.cmd` в обеих командах.

Откройте адрес, указанный Vite в строке `Local`. По умолчанию это [«К столу»](http://127.0.0.1:5173). Интерфейс обращается к серверу на порту 8000. По умолчанию сервер читает `recipes/catalog.yaml`. Контракты каталога и планировщика доступны в [документации API](http://127.0.0.1:8000/docs).

### Каталог из Supabase

Для локальной базы запустите `npx --yes supabase@3.2.0 start` из корня репозитория при работающем Docker. При первом запуске миграции создадут схему и загрузят 10 рецептов. Для облачного проекта те же миграции применяются командой `supabase db push --remote` после привязки проекта. [Миграции Supabase](https://supabase.com/docs/guides/local-development/database-migrations)

Перед запуском FastAPI задайте адрес проекта и публикуемый ключ в том же терминале. Для локальной базы возьмите их из вывода `npx --yes supabase@3.2.0 status`, для облачной — из панели проекта. [Ключи Supabase](https://supabase.com/docs/guides/getting-started/api-keys)

```powershell
$env:SUPABASE_URL = 'http://127.0.0.1:54321'
$env:SUPABASE_PUBLISHABLE_KEY = '<publishable key>'
python -m uvicorn backend.main:app
```

Проверьте [поиск по каталогу](http://127.0.0.1:8000/api/recipes?q=кабач). Если настроенный Supabase недоступен, API вернёт `503`, и интерфейс предложит повторить запрос.

## Проверки репозитория

GitHub Actions запускает тесты сервера через pytest, проверяет оформление файлов через Prettier, ошибки пробелов Git, Python-файлы через Ruff и интерфейс через ESLint и сборку с проверкой типов TypeScript.

```sh
python -m pip install -r backend/requirements-dev.txt
python -m ruff check backend
python -m ruff format --check backend
python -m pytest backend/tests
npm --prefix frontend run lint
npm --prefix frontend run build
npx --yes prettier@3.6.2 --check .
```

Исходные интервью, личные данные, ключи и локальные базы в этот репозиторий не включаются.
