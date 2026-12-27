# TeamUp — тест-кейсы

Кейсы по каждому функционалу приложения. **UI** — проверка в браузере, **API** — запрос к серверу (curl, Postman и т. п.).

## Подготовка

1. Остановить сервер, удалить `teamup.db`, запустить `node server.js`.
2. Открыть http://localhost:3000.
3. После старта в базе 8 демо-турниров. Даты считаются от дня создания базы. Пароль всех демо-аккаунтов `teamup123`: `organizer@teamup.sport`, `player@teamup.sport`, `alina@teamup.sport`.

| Турнир | Вид спорта | Дата | Команды | Состояние |
|---|---|---|---|---|
| Campus Basketball Cup | Basketball | сегодня | 7 / 8 | остался финал North Stars – Falcons (In progress) |
| Almaty Amateur League | Football | +5 дней | 8 / 8 | Full |
| Weekend Volleyball Open | Volleyball | +9 дней | 6 / 16 | Open |
| Doubles Tennis Day | Tennis | +16 дней | 2 / 4 | Open |
| Streetball Night, Autumn Volleyball Cup, City Futsal Cup, Campus Esports Night | разные | прошедшие | 4 / 4 | Finished |

Для API-запросов с авторизацией: заголовок `Authorization: Bearer <token>`, токен приходит в ответе `/api/register` или `/api/login`.

Последний полный ручной прогон: **02.12.2026**, до появления команд и наград. После этого изменения проверены скриптом (API и Chrome) **25.12.2026**.

---

## 1. Регистрация

| ID | Тип | Сценарий | Шаги / данные | Ожидаемый результат |
|---|---|---|---|---|
| REG-01 | API | Успешная регистрация | `POST /api/register` `{name, email, password: "password1"}` | 201, в ответе `token` и `user` |
| REG-02 | API | Короткий пароль | пароль `1234` | 400, `Password must be at least 8 characters` |
| REG-03 | API | Пароль ровно 8 символов | пароль `12345678` | 201 |
| REG-04 | API | Email уже занят | повторить REG-01 с тем же email | 409, `Email already registered` |
| REG-05 | API | Неверный email | `not-an-email` | 400, `Email is not valid` |
| REG-06 | API | Пустое имя | имя из пробелов | 400, `Name, email and password are required` |
| REG-07 | UI | Короткий пароль в форме | Sign up → ввести пароль `1234` → Create account | Форма не отправляется, браузер подсвечивает поле (minlength 8) |
| REG-08 | UI | Успешная регистрация в форме | заполнить имя, email, пароль 8+ → Create account | Переход на список турниров, в шапке имя пользователя, тост `Logged in as …` |

## 2. Вход, выход, сессия

| ID | Тип | Сценарий | Шаги / данные | Ожидаемый результат |
|---|---|---|---|---|
| AUTH-01 | API | Вход организатора | `POST /api/login` organizer@teamup.sport / teamup123 | 200, `user.name = "Demo Organizer"` |
| AUTH-02 | API | Неверный пароль | верный email, пароль `wrongpass` | 401, `Invalid email or password` |
| AUTH-03 | API | Несуществующий email | `nobody@t.io` | 401, тот же текст ошибки (не раскрывает, есть ли аккаунт) |
| AUTH-04 | API | Текущий пользователь | `GET /api/me` с токеном | 200, данные пользователя, **без** поля `password` |
| AUTH-05 | API | Без токена | `GET /api/me` без заголовка | 401 |
| AUTH-06 | API | Выход | `POST /api/logout`, затем `GET /api/me` с тем же токеном | 401 |
| AUTH-07 | API | Сессия истекает через 24 ч | токен старше 24 часов → `GET /api/me` | 401, сессия удалена |
| AUTH-08 | API | Битый JSON | `POST /api/login` с телом `{broken json` | 401, сервер не падает |
| AUTH-09 | UI | Выход из профиля | Profile → Log out | Переход на главную, в шапке Log in / Sign up, токен удалён из localStorage |
| AUTH-10 | UI | Неверный пароль в форме | Log in с паролем `nope` | Тост `Invalid email or password`, остаёмся на форме |
| AUTH-11 | UI | Успешный вход | organizer@teamup.sport / teamup123 | В шапке `Demo Organizer` |
| AUTH-12 | UI | Сессия после перезагрузки | после входа нажать F5 | Пользователь остаётся залогиненным |
| AUTH-13 | API | Подбор пароля | 11 неверных входов за минуту | С 11-го 429, `Too many attempts, try again in a minute` |
| AUTH-14 | API | Регистр email | войти как `ORGANIZER@teamup.sport` | 200 |

## 3. Список турниров и фильтры

| ID | Тип | Сценарий | Шаги / данные | Ожидаемый результат |
|---|---|---|---|---|
| CAT-01 | API/UI | Все турниры | `GET /api/events` / страница Tournaments | 8 турниров |
| CAT-02 | UI | Сортировка | открыть Tournaments | Сначала 4 предстоящих по дате, затем прошедшие, новые выше |
| CAT-03 | UI | Поиск по названию/месту | ввести `almaty` | 2 строки (Almaty Amateur League, Campus Basketball Cup — Almaty Sports Arena) |
| CAT-04 | UI | Поиск без учёта регистра | ввести `ARENA` | 1 строка |
| CAT-05 | UI | Фильтр по спорту | Sport = Tennis | 1 строка |
| CAT-13 | UI | Начался без сетки | турнир, время начала которого прошло, без сетки | Статус Closed, регистрации нет |
| CAT-06 | UI | Статус Full | Status = Full | только Almaty Amateur League |
| CAT-07 | UI | Статус In progress | Status = In progress | только Campus Basketball Cup |
| CAT-08 | UI | Статус Open | Status = Open | 2 строки |
| CAT-09 | UI | Ничего не найдено | Status = Open + Sport = Esports | Текст `No tournaments match these filters.` |
| CAT-10 | UI | Переход в турнир | кликнуть по строке | Открывается страница турнира |
| CAT-11 | UI | Статус Finished | Status = Finished | 4 строки, после RES-15 — 5 |
| CAT-12 | UI | Плитки видов спорта | на главной кликнуть плитку Football | Список турниров с выбранным фильтром Football |

## 4. Страница турнира

| ID | Тип | Сценарий | Шаги / данные | Ожидаемый результат |
|---|---|---|---|---|
| TRN-01 | API | Один турнир | `GET /api/events/:id` | 200, турнир с `teams` и `bracket` |
| TRN-02 | API/UI | Несуществующий турнир | `GET /api/events/99999` / `#/tournament/99999` | 404 / страница `Nothing here` |
| TRN-03 | UI | Турнир с сеткой (гость) | открыть Campus Basketball Cup | Статус In progress, `7 of 8 teams`, `Registration closed` |
| TRN-04 | UI | Гость не вводит счёт | там же | 7 команд в списке, полей для счёта нет |
| TRN-05 | UI | Открытая регистрация, гость | открыть Weekend Volleyball Open | Текст `Log in to sign up your team`, кнопки Log in / Sign up, формы нет |

## 5. Создание турнира

| ID | Тип | Сценарий | Шаги / данные | Ожидаемый результат |
|---|---|---|---|---|
| CRT-01 | API | Успешное создание | `POST /api/events` с токеном, валидные поля | 201, турнир без команд |
| CRT-02 | API | Без авторизации | тот же запрос без токена | 401 |
| CRT-03 | API | Дата сегодня | `date` = сегодня, `time` позже текущего | 201 |
| CRT-04 | API | Отрицательный лимит | `max: -5` | 400, `Max teams must be a whole number from 2 to 64` |
| CRT-05 | API | Лимит 1 | `max: 1` | 400, то же сообщение |
| CRT-06 | API | Лимит 65 | `max: 65` | 400, то же сообщение |
| CRT-07 | API | Дробный лимит | `max: 3.5` | 400, то же сообщение |
| CRT-08 | API | Прошедшая дата | вчера | 400, `The start cannot be in the past` |
| CRT-09 | API | Неверная дата | `2027-13-45`, `2027-02-31` | 400, `Date is not valid` |
| CRT-10 | API | Неизвестный спорт | `Chess` | 400, `Unknown sport` |
| CRT-11 | API | Длинное название | 51 символ | 400, `Name is too long (max 50 characters)` |
| CRT-12 | API | Пустое место | `location` из пробелов | 400, `Fill in all fields` |
| CRT-13 | API | Граничные лимиты | `max: 2` и `max: 64` | 201 |
| CRT-14 | UI | Гость открывает форму | `#/create` без входа | Экран `Log in first` |
| CRT-15 | UI | Минимальная дата в форме | открыть New tournament | В календаре нельзя выбрать дату раньше сегодня |
| CRT-16 | UI | Создание через форму | заполнить форму → Publish | Переход на страницу турнира, `0 of 4 teams`, тост `Tournament published` |

## 6. Регистрация команды

| ID | Тип | Сценарий | Шаги / данные | Ожидаемый результат |
|---|---|---|---|---|
| JOIN-01 | API | Успешная регистрация | `POST /api/events/:id/join` `{team: "  Lions  "}` | 201, команда `Lions` (пробелы обрезаны) |
| JOIN-02 | API | Без авторизации | без токена | 401 |
| JOIN-03 | API | Вторая команда от того же пользователя | тот же токен, другое имя | 409, `You are already registered` |
| JOIN-04 | API | Имя занято (другой регистр) | `LIONS` от другого пользователя | 409, `Team name already taken` |
| JOIN-05 | API | Пустое имя | `"   "` | 400, `Team name is required` |
| JOIN-06 | API | Длинное имя | 31 символ | 400, `Team name is too long (max 30 characters)` |
| JOIN-07 | API | Турнир заполнен | 5-я команда в турнир на 4 | 400, `Event is full` |
| JOIN-08 | API | Спецсимволы в имени | `<img src=x onerror=alert(1)>` | Сохраняется как обычный текст |
| JOIN-09 | API | Регистрация после жеребьёвки | 3/4 команд, сетка сгенерирована, 4-я команда | 400, `Registration is closed, the bracket is already generated` |
| JOIN-10 | UI | Регистрация через форму | войти → открытый турнир → ввести имя → Register team | Блок `You're in`, счётчик команд +1 |

## 7. Сетка: генерация и сброс (только организатор)

| ID | Тип | Сценарий | Шаги / данные | Ожидаемый результат |
|---|---|---|---|---|
| BR-01 | API | Генерация, 4 команды | `POST /api/events/:id/bracket` | 201, полуфиналы 1–4 и 2–3 (посев по порядку регистрации) |
| BR-02 | API | Меньше 2 команд | турнир без команд | 400, `Need at least 2 teams` |
| BR-03 | API | Не организатор | токен участника | 403, `Only the organizer can manage the bracket` |
| BR-04 | API | Без авторизации | без токена | 401 |
| BR-05 | API | Повторная генерация | ещё раз POST | 409, `Bracket already exists` |
| BR-06 | API | Свободные проходы (bye) | 6 команд в сетке на 8 | Bye у 1-го и 2-го посева, они сразу во втором раунде; два bye не встречаются |
| BR-07 | API | Сброс | `DELETE /api/events/:id/bracket` | 200, `bracket: null`, команды остаются |
| BR-08 | API | Сброс не организатором | токен участника | 403 |
| BR-09 | UI | Сброс сетки | Almaty Amateur League → Generate bracket → Reset bracket → подтвердить | Кнопка Generate bracket снова видна |
| BR-10 | UI | Генерация через кнопку | Almaty Amateur League → Generate bracket | Тост `Bracket generated`, 4 матча с полями для счёта |
| BR-11 | UI | Кнопка неактивна без команд | новый турнир без команд | Generate bracket неактивна |

## 8. Ввод результатов (только организатор)

| ID | Тип | Сценарий | Шаги / данные | Ожидаемый результат |
|---|---|---|---|---|
| RES-01 | API | Сохранение счёта | `POST /api/events/:id/result` `{r:0, i:0, sa:3, sb:1}` | 200, победитель записан и перешёл в следующий раунд |
| RES-02 | API | Ничья | `sa:2, sb:2` | 400, `No draws in knockout` |
| RES-03 | API | Пустой счёт | `sa:""` | 400, `Enter both scores` |
| RES-04 | API | Отрицательный счёт | `sa:-1` | 400, `Enter both scores` |
| RES-05 | API | Матч ещё не готов | финал до полуфиналов | 400, `This match cannot be played now` |
| RES-06 | API | Несуществующий матч | `r:5` | 400, `Match not found` |
| RES-07 | API | Не организатор | токен участника | 403 |
| RES-08 | API | Перезапись сыгранного матча | повторно отправить счёт в RES-01 | 400, `This match cannot be played now` |
| RES-09 | API | Финал | сыграть оба полуфинала и финал | Победитель финала = чемпион |
| RES-10 | API | Счёт без сетки | после сброса сетки | 400, `Generate the bracket first` |
| RES-11 | UI | Организатор видит управление | войти организатором → Campus Cup | 1 матч (финал) с полями, кнопки Reset bracket и Delete tournament |
| RES-12 | UI | Ничья в форме | ввести 50:50 → Save result | Тост `No draws in knockout` |
| RES-13 | UI | Пустой счёт в форме | одно поле пустое | Тост `Enter both scores` |
| RES-14 | UI | Победитель проходит дальше | Almaty Amateur League, сохранить счёт первого матча | Победитель появляется в полуфинале, введённые счета других матчей не стираются |
| RES-15 | UI | Чемпион | Campus Cup: North Stars 70 : 66 Falcons | Статус Finished, в блоке Champion имя победителя, тост `… win the tournament` |

## 9. Удаление турнира

| ID | Тип | Сценарий | Шаги / данные | Ожидаемый результат |
|---|---|---|---|---|
| DEL-01 | API | Удаление организатором | `DELETE /api/events/:id` | 200, затем `GET` → 404 |
| DEL-02 | API | Не организатор | токен участника | 403, `Only the organizer can delete this tournament` |
| DEL-03 | API | Без авторизации | без токена | 401 |
| DEL-04 | UI | Удаление через кнопку | свой турнир → Delete tournament → подтвердить | Переход в список, турнира в нём нет |
| DEL-05 | API | Завершённый турнир | `DELETE` турнира с чемпионом | 400, `A finished tournament cannot be deleted…` |

## 10. Профиль

| ID | Тип | Сценарий | Шаги / данные | Ожидаемый результат |
|---|---|---|---|---|
| PRF-01 | API | Сохранение профиля | `PUT /api/profile` `{sport, level, availability, role, listed: true}` | 200, данные обновлены |
| PRF-02 | API | Скрыться из поиска | `listed: false` | Пользователя нет в `GET /api/players` |
| PRF-03 | API | Неверный спорт | `sport: "Chess"` | 400, `Choose sport, level and availability` |
| PRF-04 | API | Длинная позиция | `role` 60 символов | Сохраняется первые 40 символов |
| PRF-05 | API | Без авторизации | без токена | 401 |
| PRF-06 | UI | Гость открывает профиль | `#/profile` | Экран `Log in first` |
| PRF-07 | UI | Сохранение в форме | Edit profile → выбрать поля, отметить «Show me in player search» → Save | Тост `Profile saved` |
| PRF-08 | UI | Мои турниры | создать турнир → Profile | Турнир в таблице «My tournaments» |
| PRF-09 | UI | Смена имени | Profile → Account → новое имя → Save account | Тост `Account saved`, имя обновилось в шапке |
| PRF-10 | API | Смена почты без текущего пароля | `PUT /api/account` с новым email | 403, данные не изменились |
| PRF-11 | API | Смена пароля | `PUT /api/account` `{new_password, password}` | 200, вход только с новым паролем, другие сессии закрыты |
| PRF-12 | UI | Выбор аватарки | Profile → нажать на картинку → выбрать готовую | Тост `Picture saved`, аватарка обновилась в профиле и шапке |
| PRF-13 | UI | Своё фото | Profile → картинка → Upload your photo | Фото обрезано до квадрата и сохранено |
| PRF-14 | API | Неверная аватарка | `PUT /api/avatar` с `javascript:` или чужой ссылкой | 400 |

## 11. Поиск игроков и команд

| ID | Тип | Сценарий | Шаги / данные | Ожидаемый результат |
|---|---|---|---|---|
| SRCH-01 | UI | Новый пользователь сразу виден в поиске | до регистрации — 11 результатов, после — 12 | `12 results` |
| SRCH-02 | UI | Пометка «(you)» | там же | Своя карточка подписана `(you)` |
| SRCH-03 | UI | Только команды | Type = Team | `4 results` |
| SRCH-04 | API | Список игроков | `GET /api/players` | Только `listed = true`, без email |
| SRCH-05 | UI | Несколько фильтров | Football + Beginner + Evenings | `2 results` (свой профиль + FC Steppe) |
| SRCH-06 | UI | Пусто | поиск `zzz` | `Nobody matches these filters.` |
| SRCH-07 | UI | Приглашение игрока | капитаном выбрать турнир и нажать Invite to tournament | Кнопка `Invited` и неактивна, игроку приходит уведомление |
| SRCH-08 | UI | Запрос от гостя | без входа нажать кнопку на карточке | Переход на Log in |

## 12. Навигация и общее

| ID | Тип | Сценарий | Шаги / данные | Ожидаемый результат |
|---|---|---|---|---|
| NAV-01 | UI | Главная | открыть `/` | Блок «Coming up» с 4 турнирами, плитки видов спорта, сетка Campus Cup |
| NAV-02 | UI | Неизвестная страница | `#/nope` | 404 |
| NAV-03 | UI | Служебное имя в адресе | `#/constructor` | 404, страница не ломается |
| NAV-04 | UI | Мобильная ширина | ширина 390 px, все страницы | Нет горизонтальной прокрутки |
| NAV-05 | API | Стили | `GET /teamup.css` | 200, `text/css` |
| NAV-06 | API | Неизвестный API-путь | `GET /api/nothing` | 404 |

## 13. Безопасность

| ID | Тип | Сценарий | Шаги / данные | Ожидаемый результат |
|---|---|---|---|---|
| SEC-01 | UI | XSS через имя команды | зарегистрировать команду `<img src=x onerror=__x=1>` | Имя показано как текст, скрипт не выполняется |
| SEC-02 | API | Пароли не хранятся открыто | посмотреть `users.password` в `teamup.db` | Хеш `salt:scrypt`, не исходный пароль |
| SEC-03 | API | Чужие действия | BR-03, BR-08, RES-07, DEL-02 | Везде 403 |

## 14. Управление турниром и командой

| ID | Тип | Сценарий | Шаги / данные | Ожидаемый результат |
|---|---|---|---|---|
| TEAM-01 | UI | Состав команды | открыть турнир → нажать на команду | Список игроков, капитан подписан |
| TEAM-02 | UI | Вступление по приглашению | player приглашает alina в Weekend Volleyball Open → alina: Notifications → Accept invite | alina в составе Spikers |
| TEAM-03 | API | Вступление без приглашения | `POST /api/invites/accept` без `code` | 403, `This invite is no longer valid` |
| TEAM-04 | UI | Капитан убирает игрока | Remove рядом с игроком | Игрока нет в составе, ему приходит уведомление, старая ссылка не работает |
| TEAM-05 | UI | Игрок выходит | Leave team | Игрока нет в составе |
| TEAM-06 | UI | Капитан снимает команду | Withdraw team | Команды нет в списке |
| TEAM-07 | API | Меньше 5 часов до начала | снять команду или убрать игрока | 400, `Teams can only be changed until 5 hours before the start` |
| TEAM-08 | API | Снять команду после жеребьёвки | сетка создана | 400, `The bracket is already generated` |
| TEAM-09 | UI | Организатор убирает команду | раскрыть команду → Remove team | Команды нет, капитану приходит уведомление |
| TEAM-10 | UI | Редактирование турнира | Edit → изменить время → Save changes | Время обновлено, игрокам приходит уведомление |
| TEAM-11 | API | Лимит меньше числа команд | `PUT` с `max` меньше записанных | 400 |
| TEAM-12 | UI | Смена логотипа команды | капитан → Change team logo → выбрать картинку | Тост `Logo saved`, логотип обновился в списке команд и в сетке |
| TEAM-13 | API | Логотип меняет не капитан | `PUT /api/events/3/teams/:teamId` от другого игрока | 403 |

## 15. Награды

| ID | Тип | Сценарий | Шаги / данные | Ожидаемый результат |
|---|---|---|---|---|
| AWD-01 | UI | Награды игрока | player → Awards | 4 сыграно, 1 победа, открыты Regular и First cup, 4 сертификата |
| AWD-02 | UI | Новый бейдж | RES-15, затем player → Awards | Открыт Veteran, 5 сертификатов, пришло уведомление |
| AWD-03 | UI | Сертификат | открыть сертификат → Print or save as PDF | Одна страница A4 без шапки и подвала |
| AWD-04 | UI | Чужой сертификат | `#/certificate/:id` турнира, где не играл | `Nothing here` |

## 16. Live, прогнозы, MVP и карточка игрока

| ID | Тип | Что проверяем | Шаги | Ожидаемый результат |
|---|---|---|---|---|
| FUN-01 | UI | Живая сетка | открыть турнир на двух устройствах, организатор сохраняет счёт | На втором устройстве счёт появился без перезагрузки |
| FUN-02 | UI | Экран чемпиона | сохранить счёт финала | Конфетти и название команды у всех, кто открыл турнир |
| FUN-03 | UI | Прогноз | игрок выбирает команду в Predictions | Выбор подсвечен, проценты обновились |
| FUN-04 | API | Прогноз организатора | `POST /api/events/1/predict` от организатора | 403 |
| FUN-05 | API | Прогноз на сыгранный матч | `predict` для матча с результатом | 400 |
| FUN-06 | UI | Голос за MVP | после финала выбрать игрока → Vote | Тост `Vote saved`, голос в списке |
| FUN-07 | API | Голос за себя | `POST /api/events/1/mvp` со своим id | 400 |
| FUN-08 | UI | Карточка игрока | Profile → Player card → Download card | Скачался `teamup-card.png` |
| FUN-09 | API | Карточка скрытого игрока | `GET /api/users/:id/card`, игрок скрыт из поиска | 404 для других, 200 для него самого |
