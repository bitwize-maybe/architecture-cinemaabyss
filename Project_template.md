# КиноБездна: результаты проекта

## 1. Целевая архитектура

[Диаграмма контейнеров C4](docs/diagrams/containers/abyss_container.puml): клиенты обращаются к доменным сервисам через API Gateway; TV BFF собирает ответы для Smart TV. Синхронные запросы передаются по HTTP, команды и события — через Kafka.

## 2. Strangler Fig и Kafka

- [Прокси](src/microservices/proxy/server.js) сохраняет адрес `/api/movies`. При `GRADUAL_MIGRATION=true` долю запросов к Movies задаёт `MOVIES_MIGRATION_PERCENT`; при `false` все запросы фильмов идут в Movies.
- Проверка в [Docker Compose](docker-compose.yml): при настройках 0%, 50% и 100% сервис Movies получил соответственно 0, 23 и 40 запросов из 40. Маршрут определялся по заголовку `X-CinemaAbyss-Upstream`.
- [Events](src/microservices/events/server.js) принимает `POST /api/events/{movie,user,payment}` по [спецификации API](api-specification.yaml). После подтверждения записи в Kafka возвращает `201`, партицию и смещение. Consumer пишет в лог ID события, топик, партицию и смещение.
- Проверка в Compose: [Newman — 22 запроса, 42 проверки, 0 ошибок](docs/evidence/newman.png). Для каждого из трёх HTTP 201 сохранены [ID события, партиция и смещение](docs/evidence/local-events.txt). Во всех трёх топиках группа `cinemaabyss-events` подтвердила следующее смещение; [Kafka UI: lag = 0](docs/evidence/kafka-ui.png).

## 3. CI/CD и Kubernetes

- [Пайплайн](.github/workflows/docker-build-push.yml) публикует образы Monolith, Movies, Events и Proxy в GHCR после [API-тестов](.github/workflows/api-tests.yml). [Запуски для ветки cinema](https://github.com/bitwize-maybe/architecture-cinemaabyss/actions/workflows/docker-build-push.yml?query=branch%3Acinema).
- [Ingress](src/kubernetes/ingress.yaml) направляет запросы в [Proxy](src/kubernetes/proxy-service.yaml), в том числе `/api/events` — далее в [Events](src/kubernetes/events-service.yaml). Процент миграции задаётся в [ConfigMap](src/kubernetes/configmap.yaml).
- В `cinema-manual` готовы 7 из 7 подов. Запрос списка фильмов через Ingress вернул `200` и пять фильмов из Movies. Топик `movie-events` при ручном развёртывании создан вручную.
- Сквозная проверка в `cinema-helm`: [коллекция Newman](tests/postman/CinemaAbyss.postman_collection.json) отправлена по HTTPS через port-forward **контроллера Ingress** с `Host: cinemaabyss.example.com` (22 запроса, 42 проверки, 0 ошибок). Для `movie`, `user` и `payment` ID, партиция и смещение из HTTP 201 совпали с записями `kubectl logs deployment/events-service`: [результат](docs/evidence/ingress-events.png) · [текст](docs/evidence/ingress-events.txt).

## 4. Helm

- [Чарт](src/kubernetes/helm/Chart.yaml) · [Параметры](src/kubernetes/helm/values.yaml) · [Шаблон Proxy](src/kubernetes/helm/templates/services/proxy-service.yaml) · [Шаблон Events](src/kubernetes/helm/templates/services/events-service.yaml).
- В `cinema-helm` релиз `cinemaabyss` имеет статус `deployed` (ревизия 2), готовы 7 из 7 подов: [Helm, поды и Ingress](docs/evidence/helm-release.png) · [вывод команд](docs/evidence/helm-release.txt).
- `GET https://cinemaabyss.example.com/api/movies` через NGINX Ingress вернул `200`, `X-CinemaAbyss-Upstream: movies` и пять фильмов: [ответ](docs/evidence/ingress-movies.png) · [заголовки и JSON](docs/evidence/ingress-movies.txt).
