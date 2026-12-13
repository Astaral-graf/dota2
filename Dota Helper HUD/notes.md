<!-- lang:ru -->

Помощник прямо в HUD матча. Меню в стиле чит-меню открывают **Insert**, зажатые **Ctrl+Alt** или кнопка **«Меню»** на экране. Разделы слева, подсказка к каждой настройке при наведении.

- Тайминги патча 7.42 встроены: руны, святилища мудрости, отвод, стак, лотосы (в Турбо каждые 1,5 минуты), Торментор, Рошан (каждое следующее убийство на минуту быстрее), Турбо определяется сам (по классу HUD или по двойному пассивному золоту).
- Руны: карточка за 10 с, большой отсчёт 3-2-1, вспышка по краям (яркость настраивается). Отвод и стак только у своей линии или в своём лесу.
- Окно «Враги»: уровень каждого врага, таймер возрождения, где и сколько секунд назад ты его видел. Выключается крестиком в заголовке или во вкладке «Враги». Карточки «Перевес: 5 на 3», «У врага 6 уровень».
- «Добей»: красная метка над видимым врагом с малым HP (порог в % и в HP).
- Звуки убийства, смерти и возрождения: любой звук в любом списке, есть свои звуки мода (WAV в папке `sounds`, Minify собирает их как звуки игры).
- Твой ТП: кольцо с отсчётом на миникарте и на земле там, куда ты телепортируешься.
- Полоски над героями: ТП, BKB, руны и другие эффекты видимых героев, а у Eul крупный таймер посередине смерча. Только там, где игра даёт данные юнитов (кастомки); в обычном матче и Турбо их нет.
- Последнее место врагов на миникарте: серая иконка и секундомер. Только то, что ты уже видел. В обычном матче игра не говорит моду, видно ли врага: мод узнаёт это по значкам героев, которые Dota показывает, пока зажат **Alt**.
- Свой герой: малый HP, ульта, предметы с откатом, Мидас, нет ТП, очко навыка, смерть и байбек, цель по ластхитам. В обычном матче всё это читается с нижней панели HUD.
- Окна таймеров, врагов, оповещений и водяной знак можно перетаскивать: меню → «Расположение».
- 10 трейлов мыши (лента, радуга, пружинка, кольцо, пыльца фей, пузыри, снег и другие), круги при клике, серии убийств, уровень.
- Понимает стадию игры, паузу, новый матч, режим (All Pick, Single Draft, Турбо), ботов, кастомки, режим зрителя.
- Настройки из меню навсегда: в игре меню → «Конфиг» → «Скопировать код», вставь код в поле «Код настроек» этого мода и пропатчи. Без кода изменения живут до перезапуска Dota.
- Обновление одной кнопкой: «Обновить мод.bat» в папке мода скачает новую версию с GitHub, потом нажми «Пропатчить».
- Авто-принятие матча с отсчётом и кнопкой «Отмена».

Настройки по умолчанию: шестерёнка этого мода. Ничего не нажимает за тебя, кроме «Принять» (если включено).

Скрипты мода (`script_after_decompile.py`, `script_after_recompile.py`) делают две вещи. Для галочки «к главному HUD» на время компиляции подставляют прозрачные заглушки вместо видео игры, которых не видит компилятор Minify, и удаляют их до упаковки. И собирают свои звуки мода из папки `sounds` под именами старых звуков игры, которые она больше не играет (крафт предметов, старый экран versus); если звук не собрался, Minify пишет предупреждение, а мод ставится как обычно.

<!-- lang:en -->

In-match helper drawn by the Dota HUD itself. **Insert**, holding **Ctrl+Alt** or the on-screen **Menu** button opens a cheat-style menu: sections on the left, a hint for every setting on hover.

- Patch 7.42 timings built in: runes, wisdom shrines, pull, stack, lotus (every 90 s in Turbo), Tormentor, Roshan (each later kill respawns a minute sooner); Turbo is detected (HUD class or doubled passive gold).
- Runes: card 10 s ahead, big 3-2-1 countdown, screen-edge flash (adjustable brightness). Pull and stack only near your safe lane or jungle.
- Enemies window: each enemy's level, respawn timer, where and how long ago you saw them. Close it with the × in its header or in the Enemies tab. Cards for "5 vs 3" and an enemy reaching level 6.
- "Finish him": a red mark over a visible enemy with low HP (threshold in % and in HP).
- Kill, death and respawn sounds: any sound in any list, including the mod's own sounds (WAV files in `sounds`, built by Minify as game sounds).
- Your TP: a ring with a countdown on the minimap and on the ground where you are teleporting.
- Bars above heroes: TP, BKB, runes and other effects on visible heroes, and a large Eul timer in the middle of the cyclone. Only where the game gives unit data (custom games); not in regular matches or Turbo.
- Enemy last-seen positions on the minimap: faded icon with a timer. Only what you have already seen. In regular matches the game does not tell the mod whether an enemy is visible: the mod reads the hero icons Dota shows while **Alt** is held.
- Your hero: low HP, ultimate, long-cooldown items, idle Midas, missing TP, unspent skill point, death and buyback, last-hit goal. In regular matches this is read from the bottom HUD panel.
- Timers, enemies, notifications and the watermark are draggable: menu → Layout.
- 10 mouse trails (ribbon, rainbow, spring, ring, fairy dust, bubbles, snow and more), click ripples, kill streaks, level up.
- Understands game stage, pause, new match, mode (All Pick, Single Draft, Turbo), bots, custom maps, spectator mode.
- Keep menu settings for good: in game, menu → Config → copy the settings code, paste it into this mod's «Код настроек» field and patch. Without the code, changes last until Dota restarts.
- One-click update: run "Обновить мод.bat" in the mod folder, then press Patch in Minify.
- Auto-accept with countdown and Cancel button.

Defaults: this mod's gear icon. Never acts for you, except pressing Accept if enabled.

The mod's scripts (`script_after_decompile.py`, `script_after_recompile.py`) do two things. For the main HUD checkbox, while compiling they stand in transparent placeholders for game videos Minify's compiler cannot see, and remove them before packing. And they build the mod's own sounds from `sounds` under the names of old game sounds the game no longer plays (item crafting, the old versus screen); if a sound fails to build, Minify shows a warning and the mod installs as usual.
