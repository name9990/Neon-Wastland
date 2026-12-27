# surviv.io — звуки (полный ассет-пак)

## Что извлечено
- **422 mp3-файла** (9.3 МБ) скопированы в `sounds/` — полный набор звуков surviv.io:
  - `sounds/guns/` — 191 (выстрелы, перезарядка, смена оружия)
  - `sounds/sfx/` — 120 (шаги, двери, взрывы, разрушение ящиков, куры и т.д.)
  - `sounds/ui/` — 57 (пикап предметов, кнопки, интерфейс)
  - `sounds/hits/` — 39 (попадания по игрокам/объектам)
  - `sounds/ambient/` — 13 (музыка меню, клуб, ветер, волны)
  - `sounds/reverb/` — 2 (реверберация: cathedral, cave)
- **Манифест звуков** — прямо из реального бандла игры (`app.e35f7ad3.js`, модуль `0d807371`): 396 звуков с именами, путями, громкостью и лимитом экземпляров.

## Файлы данных
| Файл | Содержимое |
|---|---|
| `data/sounds_manifest.json` | имя звука → {группа, путь к mp3, volume, maxInstances, preload} |
| `data/sounds_groups.json` | группы вариаций (шаги по поверхностям и т.п.), каналы (громкость/дальность), ревербация |
| `data/sounds_usage.json` | поле-действие → список имён звуков (по всему бандлу) |
| `data/sounds_items.json` | предмет/объект → его звуки (из игровых дефов: оружие, ближний бой, лут, гранаты) |
| `data/sounds_check.json` | сверка манифеста с файлами (missing/extra) |

## Как что звучит (примеры из дефов игры)
| Объект | Звуки |
|---|---|
| MP5 | shoot: `mp5_01`, reload: `mp5_reload_01`, deploy: `mp5_switch_01`, empty: `empty_fire_01`, pickup: `gun_pickup_01` |
| AK-47 | shoot: `ak47_01`, reload: `ak47_reload_01`, deploy: `ak47_switch_01` |
| Fists | swing: `punch_swing_01`, hit: `punch_hit_01`, deploy: `stow_weapon_01` |
| Bandage | use: `bandage_use_01`, pickup: `bandage_pickup_01` |
| Frag Grenade | pullPin: `frag_pin_01`, throw: `frag_throw_01`, deploy: `frag_deploy_01` |

## Карта использования (по полям в бандле)
| Действие | Кол-во звуков | Примеры |
|---|---|---|
| `shoot` (выстрел) | 56 | ak47_01, an94_01, awc_01… |
| `reload` (перезарядка) | 60 | ak47_reload_01… |
| `deploy` (смена/доставание) | 57 | ak47_switch_01… |
| `explode` (взрывы объектов) | 22 | barrel_break_01, explosion_01… |
| `pickup` (подбор) | 20 | ammo_pickup_01, gun_pickup_01… |
| `cycle`/`pull` (затвор/взвод) | 9+9 | awc_cycle_01, hawk12g_pull_01… |
| `use` (применение) | 4 | bandage_use_01, healthkit_use_01, pills_use_01… |
| `swing`/`playerHit` (ближний бой) | 4+8 | knife_swing_01, axe_hit_01… |
| двери (open/close/error) | 3+3+1 | door_open_02, door_close_02… |
| `pullPin`/`throwing` (гранаты) | 2+1 | frag_pin_01, frag_throw_01… |
| `empty` (пустой магазин) | 2 | empty_fire_01/02 |
| `shootLast` (последний патрон) | 1 | garand_02 (щелчок Гаранда!) |

## Шаги — 44 группы вариаций (Groups)
Разные поверхности со своими наборами: `footstep_grass` (2 варианта), `footstep_sand`, `footstep_water`, `footstep_house` (дерево), `footstep_warehouse` (металл), `footstep_tile`, `footstep_asphalt`, `footstep_stone`, `footstep_bunker` и т.д. — при каждом шаге случайный звук из группы.

## Каналы (громкость/дальность, из бандла)
| Канал | Громкость | Дальность | Тип |
|---|---|---|---|
| activePlayer / otherPlayers | 0.5 | 48 | sound |
| hits | 0.4 | 48 | sound |
| sfx | 1.0 | 48 | sound |
| ui | 0.75 | 48 | sound |
| ambient | 1.0 | 1 | sound |
| music | 1.0 | 1 | music |

## Сверка полноты (data/sounds_check.json)
- **396 звуков** в манифесте игры, **422 файла** на диске (в ассет-паке ремейка survev).
- **2 звука из манифеста без файлов** (лежат только на серверах живой игры, скачать из песочницы нельзя):
  - `pkm_01` → `audio/guns/pkm_02.mp3` (выстрел PKM)
  - `hawk12g_01` → `audio/guns/hawk12g_02.mp3` (выстрел Hawk 12G)
- **35 файлов сверх манифеста** — звуки более новых/событийных оружий ремейка (ash12, barrett, imbel, spas16, sw500, potato_lmg) и ивентов (egg/tomato/coconut), плюс вторая музыка меню. Они не используются в этой версии клиента surviv.io, но лежат в `sounds/`.

## Как получить звуки снова
```
node tools/extract_sounds.mjs
```
Скрипт читает бандл `downloads/SURVIV.IO-PRO-HACK/default/app.e35f7ad3.js`, строит манифесты в `data/` и копирует mp3 в `sounds/`.
