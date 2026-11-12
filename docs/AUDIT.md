# Аудит EffectsFinder (ядро) — 2026-11-12

Полный аудит кода на ошибки, неудачные реализации и архитектурные решения.
Код не менялся; документ — фиксация состояния на дату аудита.

**Объём (ядро, ~7 500 строк):**

| Контур | Файлы | Строк |
|---|---|---|
| Панель/окно (JS/HTML/CSS) | `com.effectsfinder/js/*.js`, `panel.html`, `index.html`, `launcher/`, `css/style.css` | ~2 900 |
| Хост-ядро | `com.effectsfinder/jsx/ppro.jsx` (перечисление/применение эффектов, prefs, кэш, runCommand) | ~1 200 |
| Нативное и инструментарий | `hotkey/EffectsFinderShell.cs`, `scripts/CommandsInstaller.cs`, `scripts/*.ps1`, `tools/*.js` | ~3 400 |

Аудит семи команд (`com.effectsfinder/commands/*.jsx`: Auto/Smart Bins,
Smart Nest, Unnest, Close Gaps, Remove Effects/Transitions, ~2 700 строк) —
в отдельном файле **`docs/AUDIT-COMMANDS.md`**.

**Методика:** три независимых прохода (панель / хост / нативное), сплошное
чтение файлов, целевые grep-проверки (ES3-нарушения, C#5-синтаксис, BOM).
Критичные находки (P0) перепроверены повторным чтением указанных строк
исходника.

**Легенда:** P0 — реальный баг с последствиями для данных/функциональности;
P1 — серьёзный дефект или архитектурный запах; P2 — мелочь/полировка.

**Итог: ядро — 9 × P0, ~14 × P1, ~20 × P2; команды — 9 × P0, ~8 × P1,
~6 × P2 и ~550–650 строк дублирования (см. AUDIT-COMMANDS.md).** Тесты
(12 сьютов, ~560 ассертов) — настоящие assertion-сьюты, не smoke-прогоны.

---

## 1. Архитектура — главные выводы (ядро)

1. **Нет версионного контроля.** Каталог не git-репозиторий; вместо этого
   `backups/*.zip` — ручное версионирование архивами. Нет истории, diff и
   отката отдельного файла. Процессный P0.
2. **Транспортный стек скопирован между окном и панелью.** `t()`,
   `parseHostResult`, `hostCall`, `mockCall`, `ensureHostLoaded` существуют и в
   `js/main.js:92–175`, и в `panel.html:155–209`, уже с дрейфом (панель
   возвращает сырой ответ там, где окно оборачивает в `t('badResponse', …)`).
   `bridge.js` подключён в panel.html:132, но не используется — панель зовёт
   `CSInterface` напрямую, окно — `EFBridge`: две идиомы одной операции.
3. **`js/CSInterface.js` — не библиотека Adobe.** Это 42-строчный локальный
   стаб, хотя HANDOFF §4 описывает его как third-party «do not edit».
   Документация неверно описывает происхождение кода; его путь-нормализация
   дублирует `sysPath` в `launcher/index.html:29–32`; `getExtensionID`/
   `getHostEnvironment` (25–32) не вызываются.
4. **Режимное состояние окна — 5 булевых флагов** (`favMode`, `recentMode`,
   `cmdMode`, `cmdFavMode`, `cmdRecentMode`), 5 почти одинаковых
   `toggle*`-функций с взаимным исключением вручную, `render()` —
   7-ветвельный диспетчер, блок «ничего не найдено» скопирован 7 раз
   (main.js:512–648). Ничего структурно не мешает невалидной комбинации
   флагов.
5. **Несколько источников правды:** тема (inline-токены `panel.html:8–27` vs
   `css/style.css:9–34`, значения совпадают только сегодня), тексты кнопок
   (захардкоженный EN в разметке + перезапись из strings.js), placeholder
   (index.html:25 + `syncPlaceholder()`), версия (CSXS manifest,
   `AppVersion="1.8.5"` в EffectsFinderShell.cs:37, fallback `'1.8.4'` в
   panel.html:446, `'1.8.5'` в build-zxp.ps1:7) — последнее нарушает правило
   «версий нигде нет» (см. также §4, P2).
6. **Структура ppro.jsx:** `apply` — 158 строк, ~7 уровней вложенности
   (1028–1185); `EF_applyTransitionAtCut` 68 (605–672),
   `EF_prefsTransitionFramesRead` 63 (369–431), `EF_applyAtEdit` 61
   (680–740), `runCommand` 53 (965–1017). Цикл наложения переходов с его
   bookkeeping (`applied/failed/verified/durationMatched*/firstReason`) и
   дословными строками ошибок дублирован между selection-режимом (1097–1123)
   и `EF_applyAtEdit` (708–739); 4-сторонний `getXXXByName`-диспатч
   (1072–1077) дублирует `EF_transitionByName` (592–595), fx-name quirk-чек
   (684–690) дублирует 1081–1087. Верификация асимметрична: переходы поллят
   до 1.2 с (645–654), эффекты проверяются одним мгновенным перечитом
   (1144–1154) — асинхронно прицепившийся эффект засчитается как отказ.
7. Дублирование и архитектурные проблемы самих команд (форк Auto↔Smart Bins,
   ~600 строк общих хелперов, несогласованный контракт `ok`, отсутствие
   undo-группировки) — в **AUDIT-COMMANDS.md §1, §4**.

---

## 2. P0 — критические баги (ядро)

### 2.1. Логика хоста

- **ppro.jsx:802–838 — один глобальный штамп `db-app.txt` на четыре
  независимых кэша `db-<kind>.json`.** После смены версии Premiere первый же
  `listKind('vfx')` заново перечисляет и **немедленно переписывает штамп** на
  новую версию (833–838); последующие `listKind('vtr'/'afx'/'atr')` проходят
  проверку на :802 и возвращают кэш **прошлой версии** как `cached:true`.
  Достижимо: путь stale-rebuild панели зовёт все четыре вида подряд без
  `resetCache` (js/main.js:13, 1054–1060). Итог: после каждого апгрейда 3 из
  4 видов держат старый список эффектов до ручного Refresh. Дополнительно:
  штамп пишется даже когда запись kind-файла не удалась (`writer.open("w")`
  на :829 и блок штампа независимы) — старый файл закрепляется как свежий.
- **ppro.jsx:244–259 — `EF_qeClipAt` возвращает первый клип в допуске 20 мс.**
  На таймлайнах ≥50 fps кадр короче 20 мс: flash-кадр (1–2 кадра) перед
  целью попадает в допуск — эффект/переход применяется к **предыдущему**
  клипу. Корректный допуск — меньше полукадра (`EF_frameSeconds(seq)/2`,
  уже используется для cut-ов). Копии того же паттерна унаследованы командами:
  `reQeClipAt` (Remove Effects.jsx:50–66) и `SN_START_TOL` (Smart
  Nest.jsx:55/385/599) — см. AUDIT-COMMANDS.md §2.2.

### 2.2. Транспорт и prefs

- **js/bridge.js:58–63 — страховочный таймаут 25 с короче реальных операций.**
  Холодный QE ~60 с, потолок shell — 180 с (задокументировано в HANDOFF §2.13;
  shell: EffectsFinderShell.cs:889–896). Опоздавший настоящий результат
  **выбрасывается** (`delete pending[id]`), вызывающий получает синтетический
  «EvalScript error.». Первая загрузка БД (`loadDatabase`, 4 последовательных
  `listKind`, main.js:1031–1036) на холодном кэше теряет виды 3–4. Заодно нет
  `clearTimeout` — каждый вызов оставляет мёртвый 25-секундный таймер.
- **panel.html:213–223 — `savePrefsPatch` стартует с `{}` и затирает prefs.**
  Если `loadPrefs` не удался или prefs.json битый (но хост жив и `savePrefs`
  пройдёт), `prefs = {}`, патч мержится в пустоту, файл теряет
  `favs`/`recents`/`cmdFavs`/`cmdRecents`/`kinds`.
- **js/main.js:298–307 + panel.html:215–221 — неатомарный
  read-modify-write prefs по двум транспортам.** Окно делает
  load→merge→save через файловый mailbox, панель — через evalScript; между
  load и save одной стороны другая успевает сохранить свои изменения —
  запись одной из сторон теряется. Мерж «только своих ключей» (фикс
  «settings don't stick» из HANDOFF §2.5/2.7) сам гоняем.
- **tools/mcp-server.js:112 — req-файл пишется неатомарно.** Shell в том же
  протоколе пишет `temp + File.Move` (EffectsFinderShell.cs:338–343), MCP —
  напрямую `writeFileSync`. Поллинг лаунчера (50 мс) может поймать файл между
  create и flush; `handleRequest` при ошибке JSON **удаляет** его
  (launcher.js:134–140) → молчаливая потеря запроса, 30–180 с таймаута с
  вводящей в заблуждение диагностикой.
- **launcher.js:92–98 — res-файл тоже пишется неатомарно** (`fs.writeFile`).
  Shell: Exists→ReadAllText→Delete (EffectsFinderShell.cs:879–883) — частичное
  чтение даёт `text = null`, файл всё равно удаляется, страница получает `""`.
  Результат уничтожен. То же окно у mcp-server.js:120–133.

### 2.3. Нативное и сборка

- **scripts/build-commands-installer.ps1 — rebuild не убивает запущенный
  инсталлятор.** Задокументированная грабля CS0016 (stale exe-lock; неудачная
  сборка оставляет старый exe, тесты проходят против него) не автоматизирована
  — в скрипте нет Stop-Process; csc пишет прямо в `dist\…exe` (:125–130).
  build-hotkey.ps1 — то же для `com.effectsfinder\hotkey\EffectsFinderShell.exe`.
  Асимметрия: uninstall.ps1:18–22 и uninstall-complete.ps1:83–91 процессы
  убивают.
- **scripts/CommandsInstaller.cs:498, 967, 978 — `new Font` на каждый OnPaint
  без dispose.** `Ds.Sans()` аллоцирует Font (:396–404); TitleBar.OnPaint и
  DsCheckList.OnPaint зовут его инлайн в цикле отрисовки. Каждый hover/scroll
  множит недиспознутые GDI-объекты. `EnsureLayout` (:779) и
  InstallerForm.OnPaint (:1268–1270) делают правильно (`using`) — паттерн
  применён непоследовательно.

---

## 3. P1 — серьёзные дефекты (ядро)

- **EffectsFinderShell.cs:757 — `ZoomFactor` читается с disposed WebView.**
  `webView.Dispose()` на :750, затем
  `fresh.ZoomFactor = webView != null ? webView.ZoomFactor : 1.0` — чтение с
  мёртвого контрола, а null-check — мёртвый код (webView присваивается в
  ctor). Если геттер бросит, внешний catch (:765) прервёт восстановление
  посередине: свежий контрол не добавлен в Controls, webView остаётся
  disposed — лечение «серого квадрата» ломается насовсем. Значение нужно
  capture'ить до Dispose.
- **EffectsFinderShell.cs:679–705 — нет навигационного allowlist.** Ни
  `NavigationStarting`, ни `SourceChanged`, ни `NewWindowRequested`;
  `AreDevToolsEnabled = true` (:682). `OnWebMessage` (:771–794) принимает
  `{"type":"eval", script}` с любой загруженной страницы и форвардит его
  в ExtendScript Premiere. Один XSS в лаунчере (или случайная навигация) =
  произвольный ExtendScript. Нужны: отмена навигаций вне
  `file:///<extPath>/`, обработка NewWindowRequested, DevTools off в release.
- **launcher.js:206 — стартовый sweep mailbox без age-gate.** `start()` зовёт
  `sweepStale(now, false)` безусловно и без проверки `launcher-alive.txt`:
  вторая копия Premiere при старте удаляет **живые** req/res первой сессии;
  её pending-колбэки умирают на 25-с таймауте.
- **js/main.js:695–738, 1001–1029 — невосстанавливаемые состояния.** `busy`
  (applyEntry/runCommand), `commandsLoading`, `remaining` в `loadParts`
  сбрасываются только внутри колбэков. Страховка есть только в shell-режиме;
  на CEP-пути таймаута нет вовсе — один потерянный callback оставляет apply
  навсегда заблокированным (busy=true) или вечный «loading».
- **js/main.js:492, 498 — негардованный `EFCommands`.** `renderCommands`
  использует `EFCommands.restOfQuery`/`isShowAllQuery` без проверки, хотя все
  другие call-сайты гардируют (`window.EFCommands &&` на :341, 563, 585).
  `cmdMode` достижим по Backquote (1136–1142), не зависящему от EFCommands —
  при незагруженном commands.js нажатие «`» бросает TypeError в render().
- **ppro.jsx:1124–1155 — effects-путь не проверяет `isLocked()`**, в отличие
  от transition-путей (`cut.locked` → `skippedLocked`): возвращаемый
  `skippedLocked` для эффектов всегда 0, отказ на залоченном треке виден как
  generic «possible causes: a locked track…».
- **scripts/build-zxp.ps1:8, 23–28, 45 — безопасность сборки.** Пароль
  подписи `$CertPassword = '[REDACTED]'` лежит в репо рядом с путём к
  p12; ZXPSignCmd скачивается (raw.githubusercontent.com, HTTPS, версия в
  пути) **без hash-пиннинга** и кэшируется в %TEMP% навсегда;
  `& $tool -verify $out` игнорирует `$LASTEXITCODE` — провал верификации
  всё равно печатает «Done».
- **tools/mcp-server.js:447–451 — `protocolVersion` эхом.** Сервер возвращает
  любую запрошенную версию; по спецификации MCP должен отвечать поддерживаемой
  им версией — клиент может решить, что есть возможности, которых нет.
- **Производительность (хост):**
  - ppro.jsx:46–56 + 785 — вся БД эффектов (4 списка, 100+ КБ)
    ре-эскейпится **посимвольно** (`charAt`+`charCodeAt`+`+=`) на каждое
    открытие панели и каждый кэш-хит `listKind`; один regex-replace свернул
    бы это в проход.
  - Effects-путь `apply` без кэша QE-треков: `EF_qeClipAt` линейно сканирует
    трек на каждый таргет + `getVideoTrackAt/AudioTrackAt` перезабирается на
    каждый клип (1130–1132), хотя transition-путь кэширует (`qeTrackCache`,
    611–621). O(M×N×3 host-вызова).
  - ppro.jsx:645–654 — poll 20 × `$.sleep(60)` на каждый cut заново сканирует
    все переходы трека: выборка из N клипов = N+1 cut → до ~1.2 с блокировки
    главного потока Premiere на cut при полностью failing-выборке.
- **Производительность (окно):** main.js:1107–1132 — на каждое нажатие клавиши
  полный конвейер: `EFSearch.search` со сквозной `normalizeWithMap` на айтем,
  полный ребилд `list.innerHTML` до 200 строк, затем `applyWindowSize` →
  forced reflow (getComputedStyle + 2× getBoundingClientRect, 360–370) и
  postMessage-ресайз. Без debounce.

---

## 4. P2 — мелочи (ядро)

- **Мёртвый код:** `EFBridge.resize()`/`setHotkey()` (bridge.js:93–95,
  108–110) не вызываются нигде; пустая ветка `'hello'` (main.js:1239–1240);
  `state.dbError` write-only (main.js:64, 942, 1266); недостижимая
  CEP-ветка без shell/mock (main.js:1258–1262 — index.html не грузится ни
  одним manifest-планом; вместе с ней мёртв non-shell, non-mock CEP-режим
  main.js целиком — vestigial от эпохи, когда окно было панелью);
  `applyStaticTexts()` — passthrough (351–353); `appName`, `notSetHotkey` в
  strings.js не используются; `desc`/`source` айтемов (main.js:525)
  запрашиваются у хоста и никогда не рендерятся.
- **Жёсткие пути:** ppro.jsx:128–129 — кандидаты расширения только
  `C:/Program Files (x86)/...` (нет macOS-пути, нет `Folder.commonFiles`;
  при неудаче встроенные команды молча пропадают из listCommands);
  uninstall-complete.ps1:46–47 — абсолютные пути вместо
  `GetFolderPath('CommonProgramFiles…')` (CommandsInstaller.cs:221–224
  делает правильно); mcp-server.js:24 — machine-специфичный путь node.exe.
- **Версии (нарушение правила «нигде нет версий»):** `AppVersion = "1.8.5"`
  EffectsFinderShell.cs:37 (используется для `?v=` — main.js его
  игнорирует); fallback `'1.8.4'` panel.html:446; версионное имя
  `EffectsFinder-<Version>.zxp` build-zxp.ps1:7; устаревший usage-комментарий
  `EffectsFinder-Commands-<ver>.exe` CommandsInstaller.cs:25.
- **panel.html:436 — синхронный XHR** (блокирует инициализацию) для чтения
  manifest.
- **main.js:1197–1217 — stale `leadDown`:** mousedown на lead-иконке, отпуск
  в другом месте → click не приходит, флаг живёт; позднейший mousedown+move
  с постороннего жеста зовёт `EFBridge.drag()`. Нет сброса по mouseup/blur.
- **main.js:934–969 — `applyDb` vs `applyPartial`** — почти дубли; мок-путь
  тестирует `applyDb`, прод всегда идёт через `applyPartial` — мок не
  проверяет реальную форму данных.
- **main.js:556–561 — провал `listCommands` кэширует `[]`** до следующего
  показа окна.
- **search.js:329–336 — компаратор сортировки ре-нормализует имена**
  (O(n log n) нормализаций на запрос поверх O(n) в матче);
  main.js:181–187 + 423 — проверка isFav линейным сканом на строку на каждый
  render, хотя favSet уже построен в EFSearch.
- **ppro.jsx:197–210 — `listCommands` читает файлы команд целиком** (~126 КБ
  встроенных) ради первой строки комментария; `readln()` хватило бы.
- **ppro.jsx:271–296 — полный скан треков×клипов на каждый apply/command**
  вместо `seq.getSelection()` (с `parentTrackIndex`/`mediaType`, уже
  используемыми в проекте).
- **ppro.jsx:404 — `function`-декларация внутри `try`-блока** — единственная
  не-top-level в кодовой базе, placement вне ES3-спеки (ExtendScript
  принимает); 11-строчный комментарий ppro:339–349 оторван от функции,
  которую описывал; `atStart` параметр `apply` принимается и игнорируется;
  несогласованные формы возврата `EF_applyTransitionAtCut` (622/633 без
  `durationMatched`); магические константы 60 мс × 20 (647–648), 0.02 c
  (257), `0.5/fps + 0.001` (660), длина имени 100 (968).
- **EffectsFinderShell.cs:1426–1445 — `Process.GetProcessesByName` внутри
  LL-клавиатурного хука** (обновление кэша раз в 5 с): энумерация процессов
  десятки мс; превышение `LowLevelHooksTimeout` молча снимает хук Windows.
  :1529 — результат `GetProcessesByName` не диспозится (брат-вызов :1434–1438
  диспозит правильно). :215, 956 — пробные регионы `CreateRectRgn` не
  удаляются после `GetWindowRgn`/`GetRegionData`.
- **EffectsFinderShell.cs:346–350 — fallback `Bridge.WriteRequest`** при
  неудаче Move пишет целевой файл напрямую — возвращает ту же гонку, от
  которой tmp+Move защищает.
- **CommandsInstaller.cs:62 vs 74 — `Console.Error.WriteLine` до
  `AttachConsole`** — теряется для winexe; весь stdout `--install` невидим в
  пайпе (задокументировано; судить по коду выхода + состоянию файлов).
- **uninstall-complete.ps1:190–193 — XML-«fail loudly» не enforced:**
  `[void]([System.Xml.XmlDocument]$clean)` — statement-terminating, но при
  `$ErrorActionPreference='Continue'` (:34) выполнение продолжается и битый
  layout пишется; `-replace` требует `\r?\n` в конце — запись таба у EOF
  выживает.
- **tools/mock-host.js:192–195, 201** — удаляет req до JSON-валидации и
  пишет res неатомарно: запекает те же mailbox-гонки в ручные тесты shell.
- **tools/mcp-server.js:81 — guard `System.callSystem` advisory-only:**
  `System['call'+'System']`/`eval`/`app.doScript` обходят; стоит честно
  закомментировать. :480–516 — head-of-line blocking: один холодный
  `ef_effects` (до 180 с) блокирует очередь, включая дешёвый `ef_state`.
- **launcher.js:67 — лимит 5 попыток spawn на время жизни процесса:** если
  exe был залочен AV-сканом на старте и появился позже — shell не запустится
  никогда.
- **launcher mailbox — точка исполнения без аутентификации** (launcher.js:
  131–158): любой процесс того же пользователя кладёт `req-*.json` и получает
  исполнение. В same-user модели риска мало, но это execution endpoint на
  диске (MCP фильтрует `System.callSystem`, лаунчер — нет).
- **bridge.js:16–18 — `?shell=1` без WebView2** форсит shell-режим: `post()`
  молчит, каждый eval ждёт полные 25 с до ошибки.
- **main.js:131–138 / panel.html:169–175 — ES3-hostile построение скрипта:**
  аргументы встраиваются через `JSON.stringify` в строку скрипта; JSON
  разрешает U+2028/U+2029 в строках, ES3-литералы — нет: имя
  эффекта/команды с ними даст malformed-script («EvalScript error.»).
  Патологика, но хост — ES3.
- **Тесты:** harness `ok()/eq()` скопирован в 12 файлов; моки клипов
  дублированы с дрейфом форм (`MockClip/MockTrack/MockSeq` в
  test-close-gaps.js:49–87 и test-remove-effects.js:53–90;
  `MockProjectItem/mkCollection/TimeObj/TPS` в test-unnest.js:55–113 и
  test-smart-nest.js — последние ближе к командному контуру, см.
  AUDIT-COMMANDS.md). Общий `tools/test-lib.js` убрал бы несколько сотен
  строк (tradeoff: сейчас каждый файл самодокументирует конкретные прожитые
  факты API).

---

## 5. Что сделано хорошо (ядро)

1. **XSS-дисциплина:** каждая хостовая строка в `innerHTML` идёт через
   `EFSearch.highlight`/`escapeHtml` (search.js:343–366; rowHtml
   main.js:413–429); статусы — `textContent`; заголовки групп экранируют даже
   переводы. Ни одной сырой интерполяции хостовых данных как markup.
2. **ES3-гигиена ppro.jsx:** собственный сериализатор с корректным
   экранированием `"`,`\`,control chars (43–58), `hasOwnProperty`-гарды
   (39–41, 205), regex-trim, BOM-strip (185), URI-декод `File.name` (204) —
   ноль ES3-нарушений по всем grep-проверкам.
3. **Тесты:** 12 сьютов с настоящими ассертами значений и сообщений
   (smart-bins 120, smart-nest 64, mcp-server 53, search 70, auto-bins 47,
   close-gaps 35, commands 35, launcher 34, remove-effects 33,
   ppro-listkind 21, unnest 13, strings 6); прод-код грузится в Node против
   моков, документирующих прожитые факты API; реальный %APPDATA% не мутируется.
4. **Mailbox на стороне shell продуман:** атомарный tmp+Move, non-atomic
   fallback (EffectsFinderShell.cs:336–351), delete-before-execute —
   повторного исполнения не бывает (launcher.js:134–136), age-gated sweeps с
   обеих сторон, потолок 180 с на запрос, идемпотентный replay-кэш и
   `expectSequence`-гард в MCP (mcp-server.js:298–327, 394–433) — таймаут+retry
   не задублирует мутирующую команду.
5. **Инсталлятор безопасен по конструкции:** HKCU-only PlayerDebugMode,
   никаких Run-ключей/Startup; бэкапы с byte-compare перед перезаписью;
   uninstall удаляет только файлы пака; C#5-чист, UTF-8 BOM, фиксированное
   имя `dist\EffectsFinder-Commands.exe`, центрирование окна on load,
   one-line status — правила проекта соблюдены.
6. **`mcp-server.js` аккуратен для zero-dependency stdio-сервера:**
   line-delimited JSON (корректно для MCP stdio, не LSP Content-Length),
   сериализованная очередь без unbounded concurrency, `sendCommand` никогда
   не reject'ит и не виснет, heartbeat-проверка до диспетчеризации.

---

## 6. Рекомендуемый порядок исправления (если решат чинить)

1. **Разрушительные баги Unnest/Smart Nest** — AUDIT-COMMANDS.md §2.1
   (данные пользователя).
2. **Кэш-штамп ppro.jsx:802 + 20-мс матчер §2.1** — правильность данных после
   апгрейда и на ≥50 fps таймлайнах; копии матчера в командах — вместе
   (AUDIT-COMMANDS.md §2.2).
3. **Транспорт:** 25-с таймаут bridge.js, неатомарные req/res (MCP +
   launcher), prefs-гонки (§2.2).
4. **Сборка/нативное:** kill-процесса в build-скриптах, Font-leak,
   RecreateWebView.
5. **Затем P1** (allowlist WebView2, wedged-состояния, производительность) и
   рефакторинг дублирования — в командах по таблице AUDIT-COMMANDS.md §4,
   в ядре — транспорт окна/панели (§1.2) — только под прикрытием
   существующих тестов.
6. **Процесс:** инициализировать git-репозиторий (§1.1) до любых правок.
