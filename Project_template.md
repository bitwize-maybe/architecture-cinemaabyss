# КиноБездна: результаты проекта

## 1. Целевая архитектура

[Диаграмма контейнеров C4](docs/diagrams/containers/abyss_container.puml): клиенты обращаются к доменным сервисам через API Gateway; TV BFF собирает ответы для Smart TV. Синхронные запросы передаются по HTTP, команды и события — через Kafka.

## 2. Strangler Fig и Kafka

- [Прокси](src/microservices/proxy/server.js) сохраняет адрес `/api/movies`. При `GRADUAL_MIGRATION=true` долю запросов к Movies задаёт `MOVIES_MIGRATION_PERCENT`; при `false` все запросы фильмов идут в Movies.
- Проверка в [Docker Compose](docker-compose.yml): при настройках 0%, 50% и 100% сервис Movies получил соответственно 0, 23 и 40 запросов из 40. Маршрут определялся по заголовку `X-CinemaAbyss-Upstream`.
- [Events](src/microservices/events/server.js) принимает `POST /api/events/{movie,user,payment}` по [спецификации API](api-specification.yaml). После подтверждения записи в Kafka возвращает `201`, партицию и смещение. Consumer пишет в лог ID события, топик, партицию и смещение.
- [Коллекция Postman](tests/postman/CinemaAbyss.postman_collection.json) · [Kafka UI в Compose](http://localhost:8090).

## 3. CI/CD и Kubernetes

- [Пайплайн](.github/workflows/docker-build-push.yml) публикует образы Monolith, Movies, Events и Proxy в GHCR после [API-тестов](.github/workflows/api-tests.yml). [Запуски для ветки cinema](https://github.com/bitwize-maybe/architecture-cinemaabyss/actions/workflows/docker-build-push.yml?query=branch%3Acinema).
- [Ingress](src/kubernetes/ingress.yaml) направляет запросы в [Proxy](src/kubernetes/proxy-service.yaml), в том числе `/api/events` — далее в [Events](src/kubernetes/events-service.yaml). Процент миграции задаётся в [ConfigMap](src/kubernetes/configmap.yaml).
- В `cinema-manual` готовы 7 из 7 подов. `GET https://cinemaabyss.example.com/api/movies` вернул `200` и пять фильмов; `X-CinemaAbyss-Upstream: movies`. Топик `movie-events` создан вручную. Прогон Newman через Ingress и проверка логов потребителя не выполнены.

## 4. Helm

- [Чарт](src/kubernetes/helm/Chart.yaml) · [Параметры](src/kubernetes/helm/values.yaml) · [Шаблон Proxy](src/kubernetes/helm/templates/services/proxy-service.yaml) · [Шаблон Events](src/kubernetes/helm/templates/services/events-service.yaml).
- В `cinema-helm` релиз `cinemaabyss` развёрнут (ревизия 2), готовы 7 из 7 подов. После ограничения NGINX одним рабочим процессом запрос `GET https://cinemaabyss.example.com/api/movies` через Ingress вернул `200` и пять фильмов из Movies.
