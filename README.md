# К столу

[![Quality checks](https://github.com/kulev2525/k-stolu/actions/workflows/quality.yml/badge.svg)](https://github.com/kulev2525/k-stolu/actions/workflows/quality.yml)

Веб-помощник для одновременного приготовления 2–3 блюд. Общий план учитывает занятость человека, конфорок, духовки и посуды и помогает подать блюда примерно одновременно.

## Состояние проекта

Выберите 2–3 блюда из каталога или добавьте своё, настройте профиль кухни и нажмите «Составить план». Экран «Сейчас» показывает текущие шаги и таймеры. Кнопки «Готово», «+2 мин» и «+5 мин» обновляют оставшийся план. Ход готовки сохраняется в браузере. Каталог содержит 11 рецептов с поиском по названию.

Целевой срок подготовки прототипа — 3 декабря 2026 года. Следующий этап — тестирование прототипа.

## Технологии

- интерфейс: React, TypeScript, Vite;
- сервер: Python 3.12, FastAPI;
- каталог: файл YAML, база данных для прототипа не нужна;
- проверки: Ruff, ESLint, Prettier, pytest, Vitest и pip-audit; далее Hypothesis и Playwright.

## Структура

```text
backend/           Сервер и независимое ядро планировщика
frontend/          Выбор блюд, настройки кухни, план и выполнение готовки
recipes/           Каталог рецептов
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

[Требования](docs/requirements.md) · [Архитектура](docs/architecture.md) · [Проверки качества](docs/quality.md) · [Статическое тестирование](docs/static-testing.md)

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

Откройте адрес, указанный Vite в строке `Local`. По умолчанию это [«К столу»](http://127.0.0.1:5173). Интерфейс обращается к серверу на порту 8000. Сервер читает рецепты из `recipes/catalog.yaml`. Контракты каталога и планировщика доступны в [документации API](http://127.0.0.1:8000/docs).

## Запуск для демонстрации без Node.js

Если папка `frontend/dist` уже собрана командой `npm --prefix frontend run build`, сервер на Python сам показывает интерфейс. На компьютере для показа нужен только Python 3.12; интернет нужен один раз для установки зависимостей.

```sh
python -m pip install -r backend/requirements.txt
python -m uvicorn backend.main:app
```

Откройте [«К столу»](http://127.0.0.1:8000). На macOS и Linux вместо `python` может понадобиться `python3`. Ход готовки хранится в браузере того компьютера, на котором открыт интерфейс.

## Проверки репозитория

GitHub Actions запускает тесты сервера через pytest и интерфейса через Vitest, проверяет Python-зависимости через pip-audit, оформление файлов через Prettier, ошибки пробелов Git, Python-файлы через Ruff и интерфейс через ESLint и сборку с проверкой типов TypeScript.

```sh
python -m pip install -r backend/requirements-dev.txt
python -m ruff check backend
python -m ruff format --check backend
python -m pytest backend/tests
python -m pip_audit -r backend/requirements-dev.txt
npm --prefix frontend run lint
npm --prefix frontend test
npm --prefix frontend run build
npx --yes prettier@3.6.2 --check .
```

Исходные интервью, личные данные, ключи и локальные базы в этот репозиторий не включаются.
