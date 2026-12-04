## Изучите [README-правка.md](README-правка.md) файл и структуру проекта.

# Задание 1

1. Спроектируйте to be архитектуру КиноБездны, разделив всю систему на отдельные домены и организовав интеграционное взаимодействие и единую точку вызова сервисов.
Результат представьте в виде контейнерной диаграммы в нотации С4.
Добавьте ссылку на файл в этот шаблон
[Контейнерная диаграмма C4: целевая архитектура](docs/diagrams/containers/abyss_container.puml)

Диаграмма показывает целевое состояние, а не текущую реализацию. Базы данных обозначают логические границы владения, а не обязательно отдельные серверы СУБД. Catalog получает изменения метаданных и доступности через Kafka, поэтому его представление может временно отставать от источников; восстановление и сверка требуют отдельного проектирования. Оплата инициируется асинхронно и остается ожидающей до получения результата.

# Задание 2. Прокси и Kafka

[Прокси](src/microservices/proxy/server.js) оставляет адреса API неизменными. `/api/events` обслуживает events; остальные домены, кроме movies, остаются в монолите. При `GRADUAL_MIGRATION=true` каждый запрос movies выбирает новый сервис с вероятностью `MOVIES_MIGRATION_PERCENT` процентов. При `false` весь трафик movies идет в новый сервис. Заголовок `X-CinemaAbyss-Upstream` показывает фактический маршрут.

[Events](src/microservices/events/server.js) принимает `POST /api/events/{movie,user,payment}`. После подтверждения записи Kafka возвращает HTTP 201, событие, партицию и смещение. Consumer группы `cinemaabyss-events` читает топики `movie-events`, `user-events`, `payment-events` и пишет идентификатор обработанного события в лог.

```bash
docker compose up -d --build
(cd tests/postman && npm ci && npm run test:local -- --reporters cli,junit)
for percent in 0 50 100; do
  MOVIES_MIGRATION_PERCENT=$percent docker compose up -d --no-deps proxy-service
  for i in $(seq 1 20); do curl -fsS -D - -o /dev/null http://localhost:8000/api/movies | grep -i x-cinemaabyss-upstream; done
done
docker compose logs events-service
```

Локально проверена маршрутизация при 0%, 50%, 100% и при отключенном флаге на тестовых HTTP-бэкендах. Для сдачи требуется приложить фактический результат полного прогона Postman и скриншот Kafka UI (`http://localhost:8090`).

# Задание 3. CI/CD и Kubernetes

[API Tests](.github/workflows/api-tests.yml) поднимает Compose, ожидает HTTP-готовности четырех сервисов и запускает коллекцию Newman. [Docker Build and Push](.github/workflows/docker-build-push.yml) публикует четыре образа в GHCR только после прохождения API-тестов. Манифесты используют тег `cinema` сборки одноименной ветки. Перед развертыванием убедитесь, что сборка завершена и образы доступны кластеру. Для закрытых образов создайте секрет `dockerconfigjson` в namespace через менеджер секретов; не записывайте токен в Git. Поставляемый манифест секрета не содержит учетных данных.

Для учебного кластера Minikube с ingress-контроллером:

```bash
kubectl apply -f src/kubernetes/namespace.yaml
kubectl apply -f src/kubernetes/configmap.yaml -f src/kubernetes/secret.yaml -f src/kubernetes/postgres-init-configmap.yaml
kubectl apply -f src/kubernetes/dockerconfigsecret.yaml # только для публичных образов
kubectl apply -f src/kubernetes/postgres.yaml -f src/kubernetes/kafka/kafka.yaml
kubectl apply -f src/kubernetes/monolith.yaml -f src/kubernetes/movies-service.yaml
kubectl apply -f src/kubernetes/events-service.yaml -f src/kubernetes/proxy-service.yaml
kubectl apply -f src/kubernetes/ingress.yaml
kubectl -n cinemaabyss get pods
```

Ingress направляет `/` на прокси, включая `/api/events`. Направьте `cinemaabyss.example.com` на адрес ingress. После изменения процента в ConfigMap перезапустите Deployment прокси, чтобы обновить переменные окружения.

```bash
curl -k -i https://cinemaabyss.example.com/api/movies
(cd tests/postman && npm run test:kubernetes -- --reporters cli,junit)
kubectl -n cinemaabyss logs deployment/events-service
```

`-k` допустим для проверки учебного ingress с самоподписанным сертификатом. Для сдачи нужны зеленый CI, скриншот ответа movies и логи реальной обработки событий.

# Задание 4. Helm

[Чарт](src/kubernetes/helm/Chart.yaml) настраивает образы, порты, ресурсы и число реплик через [values.yaml](src/kubernetes/helm/values.yaml). По умолчанию образы публичные; для закрытого registry укажите имя заранее созданного секрета в `imagePullSecrets`. Устанавливайте чарт в чистом учебном кластере или после удаления предыдущей ручной установки: ресурсы с теми же именами не принадлежат Helm.

```bash
helm upgrade --install cinemaabyss ./src/kubernetes/helm --namespace cinemaabyss --create-namespace --wait --timeout 10m
helm status cinemaabyss -n cinemaabyss
kubectl get pods -n cinemaabyss
curl -k -i https://cinemaabyss.example.com/api/movies
```

Для сдачи остаются скриншоты установленного релиза и ответа movies после установки через Helm.
