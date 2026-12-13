<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

## LETO eSIM: start here

Перед работой прочитай [docs/CODEX_HANDOFF.md](docs/CODEX_HANDOFF.md). Там описаны текущий статус, порядок разработки, источники дизайна, проверки и публикация.

- Для актуальных UI-правок используй `LETO-eSIM-itogovye-pravki.docx`, `docs/design-sources/` и `docs/CUSTOMER_FINAL_CORRECTIONS.md`. Сравнивай отрисованную страницу с исходным макетом при одинаковой ширине; успешная сборка не доказывает совпадение дизайна.
- При правках только интерфейса сохраняй бизнес-логику. Не подставляй отсутствующие цены, характеристики, статусы и другие коммерческие данные из макетов.
- Не запускай полные интеграционные/E2E-наборы для косметических правок. Выбирай проверки по изменению; для визуала нужен просмотр в браузере.
- Платежи — Ozon Pay для бизнеса. ЮKassa — прежний тестовый адаптер. Платежи, автоматические закупки и маркетплейсы на рабочем стенде выключены; не включай их в рамках UI-задач.
- TSim проверяется с разрешённой ВМ, поскольку доступ ограничен IP. Sandbox больше не использовать. eSIM не устанавливать и не активировать. Прошлое разрешение на отдельный тестовый заказ не означает разрешения на произвольные новые расходы.
- Пункты плана 9, 10, 11 и 13 возвращены в работу. Актуальный объём указан в [REMAINING_TZ.md](REMAINING_TZ.md). Калькулятор и госреестр исключены.
- Не добавляй в Git секреты, `.env.local`, SSH-ключи, дампы, персональные данные и содержимое `.local/` целиком. Не выводи приватные файлы или развёрнутую конфигурацию с секретами в лог.
- Не сбрасывай чужие изменения. Перед изменениями проверь Git; перед публикацией — фактический текущий образ и флаги сервера. Исторические разделы документации могут описывать старые состояния.
