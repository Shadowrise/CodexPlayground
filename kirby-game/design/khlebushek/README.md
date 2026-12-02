# Хлебушек — эскизы персонажа

Дата: 2026-11-29. Поисковые эскизы для выбора облика нового доброго и забавного
персонажа общей поляны. Лист: `concept-sheet-v1.png`.

За основу взяты цвета и контур игрового хлеба с мельницы:
светлый мякиш, золотистая корочка и мягкая верхушка с двумя округлыми долями.
Референсы просмотрены локально: `../bread/textured/bread_slice-preview.png`,
`../mill-bakery/bread-reward.png` и `../pigeon/concept.png`.

- **Мякиш** — хлебный дух с мягким цельным телом и корочкой-капюшоном;
  небольшой бирюзовый платок перекликается с посудой мельницы.
- **Ломтик** — наиболее близкий к игровому хлебу вариант с короткими лапками
  и забавной неуклюжей походкой.
- **Пухляш** — круглый булочный приятель с маленьким рабочим фартуком.

На листе у каждого варианта основной ракурс и две дополнительные позы.
Пользователь выбрал Мякиша. [Эскизы по три кадра на движение](animations/README.md).

## Модель и анимации

[Модель Blender](model/myakish-animations.blend) содержит все 34 действия
с эскизов. Для каждого отмечены три ключевые позы. Файл открывается на Idle
с диапазоном 1–72. При выборе действия в Action Editor встроенный скрипт
выставляет диапазон клипа. У цикла замыкающий ключ совпадает с первым,
а диапазон просмотра заканчивается кадром раньше.

При открытии в новом сеансе Blender выберите File → Open и отметьте Trusted Source
для этого файла. Это запускает встроенный скрипт. Если файл уже открыт без
этой отметки, в Text Editor можно выбрать myakish_auto_frame_range.py и нажать
Run Script. Исходник встроенного скрипта лежит рядом с моделью.

У рта анимируются ширина, раскрытие и изгиб уголков. В Eat улыбка сначала
сужается, затем округляется и раскрывается на вдохе. При глотке рот постепенно
закрывается, после чего возвращается улыбка. Веки и брови тоже меняются
плавно. Лицо рисуется на материале корпуса, как и в предыдущей модели.
[Замедленное видео Eat](model/eat-preview.mp4) · [Видео движения](model/movement-preview.mp4).

### Ключевые позы в Blender

- [Движение](model/library-previews/01-ground-movement.jpg)
- [Повороты и воздух](model/library-previews/02-turns-and-air.jpg)
- [Активные действия](model/library-previews/03-actions.jpg)
- [Эмоции](model/library-previews/04-emotions.jpg)
- [Отдых](model/library-previews/05-rest.jpg)
- [Домик на дереве](model/library-previews/06-treehouse.jpg)
- [Аттракционы](model/library-previews/07-rides.jpg)
- [Батут, еда и архивные действия](model/library-previews/08-jump-eat-and-archive.jpg)
- [Наложения поз](model/library-previews/09-overlays.jpg)

### Персонаж в игре

[Игровой GLB](../../public/models/khlebushek-animated.glb) содержит один скелет, три материала
и 34 именованных клипа. [Каталог клипов](model/clip-library.json) хранит
режим воспроизведения, длительность, ключевые кадры, игровые сигналы
и имена точек крепления. В каталоге 30 игровых клипов, 2 наложения поз
и 2 архивных клипа. В GLB вперёд направлена ось +Z, в Blender −Y.

- Контроллер игры ведёт персонажа по траектории прыжка, рывка, поворота
  и аттракциона. Клипы задают локальные позы для этих движений. Для ходьбы
  и бега `strideDistance` помогает согласовать скорость клипа с фактическим
  перемещением. `Sleep`, `Wake` и `Roll` уже содержат наклон или переворот.
- [Контроллер](../../src/controller.ts) использует авторские `Fly`, `Swim`,
  `Push`, `Dash`, `Sleep`, `Wake` и `Roll`. Для батута фазы клипа
  согласованы со сжатием полотна, полётом и приземлением.
- Переноска использует дорожки лапки из `CarryBread.overlayBoneNames`.
  Хлеб, мешочек, мука и тесто следуют за точкой крепления правой лапки.
  Фрукт летит к `Myakish_mouth`, а мимика Eat накладывается на текущую
  анимацию движения. Для дуэли есть наложение `DuelDazed`.
- [Материал лица](../../src/khlebushek-face.ts) считывает параметры рта,
  бровей и век после смешивания клипов. Экземпляры разделяют текстуру
  и шейдерную программу с независимыми значениями мимики.
- Для лодки, вагонетки, качелей, лавочки, кровати, корзины шара и светлячка
  используются точки посадки, подогнанные под геометрию модели. Временный
  размер модели на аттракционе сохраняет игровой размер персонажа.
- На кровати одеяло поднимается до груди после того, как Хлебушек
  улёгся. При пробуждении он отводит одеяло к ногам и в сторону, затем
  поднимается и сходит с матраса. Высоты ткани и опоры для подъёма
  рассчитаны по скелетным позам `Sleep` и `Wake`.

После правки исходной модели откройте
[myakish-animations.blend](model/myakish-animations.blend) в Blender и
запустите [скрипт экспорта](model/export-myakish.py) в фоновом режиме Blender.
Он обновит GLB в `public/models` и каталог клипов. При изменении Sleep или
Wake запустите [скрипт расчёта профиля кровати](model/bake-bed-profile.py).

Экспорт проверен в Chrome через GLTFLoader, AnimationMixer и WebGLRenderer.
В сцене предпросмотра персонаж занимает три вызова отрисовки и 16 256
треугольников. [Отчёт геометрических проверок](model/clip-validation.json).

## Генерация

Использован встроенный инструмент `image_gen.imagegen`, непрозрачный фон.
Изображения-референсы не передавались в генерацию; наблюдения включены в текст.
Ниже — полный фактически использованный промпт.

```text
Use case: stylized-concept
Asset type: one landscape character exploration sketch sheet for a cozy 3D multiplayer meadow game.
Primary request: design a new original character named "Хлебушек". Funny, very kind, cuddly, a small friendly creature that subtly resembles the bread baked at the game's windmill. Offer THREE clearly different visual directions on ONE beautiful concept sheet.
Project context: the existing bread reward is a thick, square-ish white bread slice with a rounded double-lobed top, pale ivory crumb, and a thin golden-orange crust all around. Existing game characters have simple rounded bodies, short limbs, large readable eyes and an endearingly goofy personality.
Scene/backdrop: warm off-white sketchbook paper, no landscape or scene, very light soft grounding shadows. Landscape 3:2 composition with three airy equally sized columns. Each column contains one large full-body three-quarter design in its upper half plus two smaller expressive full-body gesture sketches of the SAME design below. Nine sketches total. All characters visible in full, generous whitespace, visually clear silhouettes. Avoid panel borders.
Direction 1, left column, label "1. Мякиш": a plump soft little bread spirit, creature first and bread second. One continuous rounded pear-shaped head-and-body, warm ivory face and belly framed by a gently toasted honey-brown bread-crust cap flowing over the back like a natural hood, soft two-lobed bread-top silhouette, tiny doughy mitten arms and large soft little toasted feet attached directly to the body. Short wide oval dark expressive eyes with bright highlights, tiny eyebrows, peach cheeks, wide gentle smile. Tiny muted turquoise neckerchief referencing the windmill's turquoise baking bowl. No animal ears or tail, no human anatomy. Main pose: open friendly greeting, one foot lifted with comic imbalance. Small poses: shy happy squish with hands together, and seated belly laughter.
Direction 2, center column, label "2. Ломтик": closest to the actual game bread: a thick pillowy rounded square bread-shaped creature with the familiar two gentle lobes at the top, creamy face, warm fine golden crust edge and soft bread texture indicated with only a few subtle dots. Short stubby arms growing from the sides, two oversize small rounded feet, asymmetrical relaxed eyebrows, friendly slightly goofy open smile, tiny rosy cheeks. No clothing or accessories. Main pose: waving enthusiastically while taking an awkward little step. Small poses: side view showing chunky soft thickness, and a delighted little hop.
Direction 3, right column, label "3. Пухляш": a squat round-bellied bun-like woodland friend with a cream face blending into honey-gold shoulders and back, two shallow baked bread scoring marks on the crown, tiny soft hands and short broad feet, a small ivory flour-dusted work apron with a very simple turquoise waist tie. Main pose: standing proudly with both hands on belly and a sweet silly grin. Small poses: curiously leaning forward, and sitting sleepy with closed smiling eyes. Its flour dust is a subtle surface detail, no floating cloud.
Style/medium: charming professional game character pencil-and-gouache exploration, lively confident graphite contours with a few construction strokes, warm softly painted colors, tactile matte volumes that clearly translate to simple 3D meshes. Hand-drawn sketches, not a photorealistic bread ad, not shiny plastic toy renders.
Mood: gentle humor, warmth, trust, a friend a child would immediately want to hug.
Color palette: ivory crumb, honey and caramel crust, restrained peach cheeks, small muted turquoise accents only.
Text (verbatim): small tasteful handwritten Russian title at top "ХЛЕБУШЕК"; small column labels "1. Мякиш", "2. Ломтик", "3. Пухляш". No other text.
Constraints: all three designs original, distinct silhouettes yet fitting the same game; friendly faces readable from gameplay distance; simple rounded modeling-friendly forms. Bread resemblance should be soft and charming. Keep the whole body/head unified, not a human in a bread costume.
Avoid: sharp teeth, threatening or mischievously evil face, bite marks, exposed cut flesh, hyperrealistic pores, lanky limbs, fingers, human nose, bread accessories held in hands, chef hats, weapons, copied existing franchise characters, logos, watermarks, elaborate backgrounds.
```
