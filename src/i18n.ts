export type AppLanguage = 'en' | 'ru';

const key = 'app-language';
function savedLanguage(): AppLanguage {
  try {
    const saved = localStorage.getItem(key);
    if (saved === 'en' || saved === 'ru') return saved;
  } catch { /* use the browser language */ }
  return navigator.language.toLowerCase().startsWith('ru') ? 'ru' : 'en';
}

export const language = savedLanguage();
export function changeLanguage(value: AppLanguage) {
  try { localStorage.setItem(key, value); }
  catch { return; }
  location.reload();
}

const translations = new Map(
  `Update available|Доступно обновление
New version|Новая версия
Installed version|Установленная версия
Download and install|Скачать и установить
Downloading…|Загрузка…
Downloading and verifying the installer…|Загрузка и проверка установщика…
Wait for your current task to finish, then try again.|Дождитесь окончания текущей операции и повторите попытку.
Update failed. Check your connection or download the installer from GitHub.|Не удалось обновить приложение. Проверьте соединение или скачайте установщик с GitHub.
Save your work first. TarmacWT will close after verification, replace this version and reopen.|Сначала сохраните изменения. После проверки TarmacWT закроется, обновится и снова откроется.
TarmacWT updates and a New Year greeting|Обновления TarmacWT и новогоднее поздравление
When a new version is available, choose the update in the title bar to review it and install it from GitHub.|Когда появится новая версия, нажмите на уведомление в заголовке окна, чтобы прочитать описание и установить обновление с GitHub.
Open About and choose Preview New Year to replay the 2027 greeting.|Чтобы снова увидеть поздравление с 2027 годом, откройте «О программе» и нажмите «Показать поздравление».
Preview New Year|Показать поздравление
Happy New Year!|С Новым годом!
Every time you put a photo in a cockpit, you make a little corner of the game your own. Thanks for letting me be part of that. I hope 2027 brings you good friends, clear skies and plenty of time to fly.|Каждый раз, когда вы ставите фото в кабину, маленький уголок игры становится вашим. Спасибо, что позволили мне стать частью этого. Желаю вам в 2027 году верных друзей, ясного неба и побольше времени для полётов!
Back to the hangar|Вернуться в ангар
Clear filters|Сбросить фильтры
Final release|Последняя версия
Open 3D preview in Browse or Installed to inspect a skin on a supported aircraft. Rotate the model or jump to the underside view.|Откройте «3D-просмотр» в обзоре или установленных камуфляжах. Вращайте модель самолёта или выберите вид снизу.
Upload up to four cockpit photos, one at a time. Use the × beside any filename to remove just that photo, even before placing it.|Добавьте в кабину до четырёх фотографий по одной. Нажмите × рядом с именем файла, чтобы убрать фотографию ещё до размещения.
Compare two WT Live galleries side by side. Filter installed skins by vehicle or source and sort by size.|Сравнивайте две галереи WT Live рядом. Фильтруйте установленные камуфляжи по технике или источнику и сортируйте по размеру.
This is my last release of WT Skin Studio. Thank you to everyone who shared a skin, reported a bug or took the time to try it.|Это моя последняя версия WT Skin Studio. Спасибо всем, кто делился камуфляжами, сообщал об ошибках или просто попробовал программу.
Full aircraft previews|Предпросмотр самолёта целиком
Choose 3D preview in Browse or Installed to see exterior paint on the aircraft. Drag to rotate and scroll to zoom.|Выберите «3D-просмотр» в обзоре или установленных камуфляжах. Вращайте самолёт мышью и меняйте масштаб колесом.
Review folders and file sizes before removal. If the hangar is connected but empty, open localhost:8111 or check again.|Перед удалением проверьте папки и размеры файлов. Если в ангаре нет техники, откройте localhost:8111 или повторите проверку.
New sounds for downloads, success and errors. Try them in Settings.|Новые звуки загрузки, успеха и ошибки можно прослушать в настройках.
Browse and compare|Обзор и сравнение
Compare two galleries side by side and filter installed skins by vehicle, source or size.|Сравнивайте две галереи рядом, фильтруйте камуфляжи по технике и источнику и сортируйте по размеру.
Compare|Сравнить
Compare skins|Сравнить камуфляжи
Choose one more skin.|Выберите ещё один камуфляж.
Select two skins to compare.|Выберите два камуфляжа для сравнения.
View skin|Открыть камуфляж
Show image|Показать изображение
Enlarge preview|Увеличить изображение
Image unavailable.|Изображение недоступно.
Following your hangar when War Thunder connects.|При подключении игры будет выбрана техника из ангара.
Downloads|Загрузок
Likes|Отметок «Нравится»
Search favorites|Поиск в избранном
No matching favorites.|В избранном ничего не найдено.
Search installed skins|Поиск установленных камуфляжей
Search skin, folder or vehicle|Камуфляж, папка или техника
Filter installed skins|Фильтр установленных камуфляжей
All skins|Все камуфляжи
Current vehicle|Текущая техника
Cockpit skins|Камуфляжи кабины
From WT Live|С WT Live
Local skins|Локальные
Sort installed skins|Сортировка установленных камуфляжей
Recently changed|Недавно изменённые
Largest first|Сначала большие
Oldest first|Сначала старые
Select shown|Выбрать видимые
on disk|на диске
No skins match these filters.|По этим фильтрам ничего не найдено.
Remove skin?|Удалить камуфляж?
Remove selected skins?|Удалить выбранные камуфляжи?
Permanently delete these files from|Безвозвратно удалить эти файлы из версии
The selection changed. Rescan and try again.|Список изменился. Обновите его и повторите попытку.
Retry|Повторить
Connected, but no vehicle detected|Игра подключена, но техника не определена
Check localhost:8111 for the vehicle name. If it’s missing, restart War Thunder and return to the hangar.|Проверьте название техники на localhost:8111. Если его нет, перезапустите War Thunder и вернитесь в ангар.
War Thunder reports a vehicle that TarmacWT could not match. Refresh the catalog in Settings or choose a vehicle manually.|Игра передаёт неизвестный ID. Обновите каталог в настройках или выберите технику вручную.
No vehicle ID was found. If localhost:8111 also shows no vehicle, restart War Thunder and return to the hangar.|ID техники не найден. Если и на localhost:8111 нет техники, перезапустите War Thunder и вернитесь в ангар.
Check again|Проверить ещё раз
Could not open localhost:8111|Не удалось открыть localhost:8111
These files will be permanently deleted.|Эти файлы будут удалены без возможности восстановления.
3D preview|3D-просмотр
Loading aircraft|Загрузка самолёта
Drag to orbit · Scroll to zoom · Right-drag to pan|Вращение левой кнопкой · Масштаб колёсиком · Сдвиг правой кнопкой
Front|Спереди
Side|Сбоку
Top|Сверху
Bottom|Снизу
Reset view|Сбросить вид
Choose a skin to preview|Выберите камуфляж для просмотра
Preview installed skin|Показать установленный камуфляж
Download for preview only|Загрузить для просмотра
Downloading for preview only…|Загрузка для просмотра…
Reading skin files…|Чтение файлов…
Preparing aircraft…|Подготовка самолёта…
Applying exterior paint…|Наложение камуфляжа…
Stock colours only — skin textures unavailable|Только стандартная окраска — текстуры камуфляжа недоступны
Some textures use stock colours|Некоторые текстуры используют стандартную окраску
Preview lighting|Освещение студии
No matching aircraft model in this installation.|В этой версии игры нет подходящей модели самолёта.
This skin has no matching exterior paint for this aircraft.|Этот камуфляж не содержит подходящей внешней окраски самолёта.
This aircraft model could not be decoded.|Не удалось прочитать модель самолёта.
No aircraft skin found in this folder.|В папке нет камуфляжа самолёта.
Previous skin|Предыдущий камуфляж
Next skin|Следующий камуфляж
More|Ещё
More actions|Другие действия
Select|Выбрать
Remove skin|Удалить камуфляж
Open skin folder|Открыть папку камуфляжа
Last changed:|Изменено:
Could not remove skins|Не удалось удалить камуфляжи
Could not list installed skins|Не удалось получить список камуфляжей
No matches on this page. Load more or change the filters.|Нет совпадений. Загрузите ещё или измените фильтры.
Could not load WT Live. Use Refresh to try again.|Не удалось загрузить WT Live. Попробуйте ещё раз.
Could not load more skins. Try again.|Не удалось загрузить ещё камуфляжи. Повторите попытку.
Edit cockpit|Редактировать кабину
Choose cockpit to edit|Выберите кабину для редактирования
This download contains more than one aircraft or skin.|В загрузке несколько самолётов или камуфляжей.
Opening cockpit…|Открытие кабины…
Downloading for cockpit editor…|Загрузка для редактора кабины…
Open this skin in the Live cockpit editor|Открыть этот камуфляж в редакторе кабины основной игры
Cockpit origin|Источник камуфляжа кабины
All origins|Все источники
Self-made|Свои
Downloaded via TarmacWT|Скачано через TarmacWT
Other local skins|Другие локальные камуфляжи
Stock templates|Стандартные шаблоны
Stock template|Стандартный шаблон
Other local|Другие локальные
No cockpit skins match these filters.|Нет камуфляжей кабины, подходящих под эти фильтры.
TarmacWT sounds|Звуки TarmacWT
Play sounds for downloads, installs, cockpit exports and merges.|Звуки для загрузок, установки, экспорта и объединения камуфляжей.
Success|Успешно
Selected:|Выбрано:
Search cockpit skins|Поиск камуфляжей кабины
Search aircraft or skin|Поиск самолёта или камуфляжа
Search exterior skins|Поиск внешних камуфляжей
Has a matching exterior|Есть подходящий внешний камуфляж
Same aircraft only|Только для того же самолёта
Pick a cockpit to see its matching exteriors.|Выберите кабину, чтобы увидеть подходящие внешние камуфляжи.
No skins match your search.|Ничего не найдено.
Select a skin to preview it.|Выберите камуфляж для предпросмотра.
Skin preview|Вид камуфляжа
Cockpit preview|Вид кабины
Aircraft image|Фото самолёта
matching exterior|подходящий внешний камуфляж
matching exteriors|подходящих внешних камуфляжей
Merge|Объединить
Merge skins|Объединение камуфляжей
Combine a cockpit and exterior for the same aircraft.|Объедините камуфляж кабины и внешний камуфляж для одного самолёта.
Cockpit skin|Камуфляж кабины
Exterior skin|Внешний камуфляж
Use a cockpit export from TarmacWT.|Выберите камуфляж кабины, экспортированный из TarmacWT.
Only skins for the same aircraft are listed.|Показаны только камуфляжи для того же самолёта.
Saves a new skin in War Thunder Live. The originals stay unchanged.|Новый камуфляж появится в папке UserSkins основной игры. Оригиналы не изменятся.
Open Live UserSkins|Открыть UserSkins основной игры
Create skin|Создать объединённый камуфляж
Combining skins…|Объединение камуфляжей…
No exterior skins found for this aircraft.|У этого самолёта нет установленных внешних камуфляжей.
Select a cockpit first|Сначала выберите кабину
Select an exterior skin|Выберите внешний камуфляж
No matching exterior|Нет подходящего внешнего камуфляжа
Reading Live UserSkins…|Чтение папки UserSkins…
Select a cockpit skin|Выберите камуфляж кабины
No cockpit skins found|Камуфляжи кабины не найдены
Export a cockpit skin from the 3D editor, then rescan.|Экспортируйте камуфляж кабины из 3D-редактора и повторите поиск.
Install an exterior skin for one of these aircraft, then rescan.|Установите внешний камуфляж для одного из этих самолётов и повторите поиск.
Could not load skins|Не удалось загрузить список камуфляжей
Copying textures and combining skin rules…|Копирование текстур и объединение настроек…
Created in Live UserSkins:|Создано в папке UserSkins:
Browse|Обзор
Installed|Установлено
Favorites|Избранное
Settings|Настройки
About|О программе
Workspace|Разделы
App|Приложение
Window controls|Управление окном
Minimize|Свернуть
Maximize|Развернуть
Restore window|Восстановить окно
Close window|Закрыть окно
Community skins|Камуфляжи сообщества
Refresh|Обновить
Grid view|Плитки
List view|Список
Search skins|Поиск камуфляжей
Search skin names, tags…|Название или тег…
Sort|Сортировка
Most downloaded|По загрузкам
Newest|Сначала новые
Most liked|По отметкам «Нравится»
Most discussed|По комментариям
Experimental|Экспериментально
Style filters use titles and captions, so they may miss some skins.|Фильтры используют названия и описания. Некоторые камуфляжи могут быть пропущены или распознаны неверно.
Camouflage style|Стиль камуфляжа
All styles|Все стили
Hide anime|Скрыть аниме
Historical first|Исторические сначала
Historical only|Только исторические
Anime only|Только аниме
Based on titles, tags and descriptions. Unclear skins stay unclassified.|По названию, тегам и описанию. Неясные камуфляжи остаются без категории.
No matches in the skins checked so far. Load more or change the filters.|Пока нет совпадений. Загрузите ещё или измените фильтры.
PBR only|Только PBR
Load more|Показать ещё
Loading…|Загрузка…
Hangar|Ангар
Vehicle filter|Фильтр техники
Connecting…|Подключение…
Game connected|Игра подключена
Connected · no vehicle ID|Игра подключена, ID техники нет
War Thunder is sending flight data but no vehicle ID. Pick your vehicle manually for now.|War Thunder передаёт данные полёта, но не ID техники. Пока выберите технику вручную.
Game not connected|Игра не подключена
Cockpit template|Шаблон кабины
Export the stock cockpit colour DDS to UserSkins|Экспорт исходной текстуры кабины DDS в UserSkins
Exporting cockpit…|Экспорт кабины…
Cockpit template created|Шаблон кабины создан
Could not export cockpit|Не удалось экспортировать кабину
Choose vehicle|Выбрать технику
Use hangar|Машина из ангара
All vehicles|Вся техника
Pin vehicle|Закрепить машину
Pinned & recent|Закреплённые и недавние
Installed skins|Установленные камуфляжи
Open UserSkins|Открыть UserSkins
Rescan|Обновить список
Select all|Выбрать все
Remove selected|Удалить выбранные
Skins you saved while browsing WT Live.|Камуфляжи, сохранённые из WT Live.
Install skins to|Устанавливать скины в
Downloads, imports and installed skins use this game folder.|Загрузки, импорт и установленные скины используют эту папку игры.
Live game|Основная версия
Dev Server|Тестовый сервер
Downloading to Dev Server|Загрузка для тестового сервера
Downloading to Live game|Загрузка для основной версии
Installing to Dev Server|Установка на тестовый сервер
Installing to Live game|Установка в основную версию
Could not change installation target|Не удалось изменить папку установки
Live and Dev skins|Камуфляжи Live и Dev
Checking for a Dev installation.|Поиск тестового клиента Dev.
Check folders|Проверить папки
Also install in the other build|Также устанавливать в другой клиент
Copy new downloads and imports to both builds. Existing folders are never overwritten.|Копировать загрузки и импорт в оба клиента. Существующие папки не перезаписываются.
Copy installed skins|Копирование установленных камуфляжей
Copy skin folders without moving them. Folders with the same name are skipped.|Копировать папки, не перемещая их. Папки с тем же именем пропускаются.
Live to Dev|Из Live в Dev
Dev to Live|Из Dev в Live
Dev Server not detected. Select Dev Server under Install skins to, then choose its game folder.|Клиент Dev не найден. Выберите Dev как цель установки и укажите папку игры.
Dev Server detected. Choose the Live game folder to use both builds.|Клиент Dev найден. Укажите папку Live для работы с обоими клиентами.
Dev Server and Live game detected.|Клиенты Dev и Live найдены.
Copied|Скопировано
Skipped|Пропущено
Copying from Live to Dev…|Копирование из Live в Dev…
Copying from Dev to Live…|Копирование из Dev в Live…
Loose configurations skipped|Отдельные конфигурации пропущены
Other build: some skins were not copied|Некоторые камуфляжи не скопированы в другой клиент
Some skins could not be copied|Не удалось скопировать некоторые камуфляжи
Could not copy skins|Не удалось скопировать камуфляжи
Could not save mirroring setting|Не удалось сохранить настройку копирования
Could not check game folders|Не удалось проверить папки игры
Game folders|Папки игры
No game folder selected.|Папка игры не выбрана.
Find automatically|Найти автоматически
Choose folder|Выбрать папку
Open folder|Открыть папку
Sound|Звук
Download sounds|Звуки загрузки
Play a sound when a download starts, finishes, or fails.|Звуки начала, завершения и ошибки загрузки.
Preview sounds|Прослушать звуки
Start|Начало
Complete|Завершение
Failed|Ошибка
Language|Язык
App language|Язык приложения
Troubleshooting|Диагностика
Check connections|Проверить подключение
Refresh vehicle catalog|Обновить каталог техники
Session log|Журнал сеанса
Install target|Целевая версия игры
Copy selected to Live|Копировать выбранное в основную версию
Copy selected to Dev|Копировать выбранное на Dev Server
Both Live and Dev game folders must be detected.|Нужны папки основной версии и Dev Server.
Select camouflage folders to copy.|Выберите папки камуфляжей для копирования.
Existing camouflage folders will not be overwritten.|Существующие папки камуфляжей не будут перезаписаны.
Version 4.0.10|Версия 4.0.10
Skins & Cockpits for War Thunder|Камуфляжи и кабины для War Thunder
TarmacWT is based on WT Skin Studio by Chirooon. War Thunder and WT Live are operated by Gaijin Entertainment.|TarmacWT создан на основе WT Skin Studio от Chirooon. War Thunder и WT Live принадлежат Gaijin Entertainment.
Starting the app…|Запуск приложения…
Import a skin|Импорт камуфляжа
Import folder|Импорт папки
or drop a folder|или перетащите папку
Close|Закрыть
Search vehicles|Поиск техники
Search by vehicle name or ID|Название или ID техники
Filter by nation|Фильтр по стране
All nations|Все страны
All types|Все типы
Aircraft|Самолёты
Helicopters|Вертолёты
Ground|Наземная техника
Naval|Флот
USA|США
Germany|Германия
USSR|СССР
Great Britain|Великобритания
Japan|Япония
China|Китай
Italy|Италия
France|Франция
Sweden|Швеция
Israel|Израиль
Sort vehicles|Сортировка техники
Best match|По соответствию
BR · Low to high|БР по возрастанию
BR · High to low|БР по убыванию
Most skins|По числу камуфляжей
Name · A–Z|По названию
Filter by Realistic Battles rating|Фильтр по БР в РБ
Any RB rating|Любой БР в РБ
Has skins|Есть камуфляжи
Remove all installed skins?|Удалить все установленные камуфляжи?
Cancel|Отмена
Remove all|Удалить все
Skin image preview|Просмотр изображения
Scroll to zoom|Прокрутите для увеличения
Reset zoom|Сбросить масштаб
Rotate 90° clockwise|Повернуть на 90° по часовой стрелке
Rotate 90°|Повернуть на 90°
Image canvas. Scroll or press plus and minus to zoom.|Изображение. Прокрутите или нажмите плюс и минус для изменения масштаба.
Close image|Закрыть изображение
Choose your War Thunder installation in Settings|Укажите папку War Thunder в настройках
Choose your War Thunder folder first.|Сначала укажите папку War Thunder.
Choose your War Thunder folder in Settings.|Укажите папку War Thunder в настройках.
Choose your vehicle from the catalog.|Выберите технику из каталога.
Select a vehicle in War Thunder or choose one here.|Выберите технику в War Thunder или здесь.
Choose a vehicle to see its skins.|Выберите технику, чтобы посмотреть камуфляжи.
Browse WT Live without a vehicle filter.|Камуфляжи WT Live для всей техники.
Unknown nation|Неизвестная страна
Vehicle unknown|Не удалось определить технику
Pinned|Закреплённые
Recent|Недавние
Results|Результаты
Loading vehicle catalog…|Загрузка каталога техники…
WT Live catalog unavailable. Saved vehicles are still shown.|Каталог WT Live недоступен. Сохранённая техника показана ниже.
Retry catalog|Повторить
No vehicles found.|Техника не найдена.
Search by name or use the filters to find a vehicle.|Введите название или воспользуйтесь фильтрами.
Show more vehicles|Показать ещё
Choose the vehicle from the catalog or refresh the hangar.|Выберите технику из каталога или обновите ангар.
War Thunder hasn’t reported a vehicle. Choose one from the Hangar panel.|Выберите технику в разделе «Ангар».
Choose a vehicle or select All vehicles to browse WT Live.|Выберите машину или нажмите «Вся техника», чтобы открыть каталог WT Live.
Loading more skins|Загрузка следующей страницы
Loading skins|Загрузка камуфляжей
No preview|Нет изображения
WT Live camouflages|Камуфляжи WT Live
No PBR skins in this page. Load more or clear the filter.|На этой странице нет PBR-камуфляжей. Загрузите ещё или сбросьте фильтр.
No skins match the current filters.|Подходящие камуфляжи не найдены.
Star a skin to save it here.|Нажмите звезду рядом с камуфляжем, чтобы сохранить его.
Saved WT Live post|Сохранённая публикация WT Live
Open post|Открыть публикацию
Remove|Удалить
Image unavailable.|Изображение недоступно.
Previous image|Предыдущее изображение
Next image|Следующее изображение
Re-download skin|Скачать заново
Download & install|Скачать и установить
Download and install|Скачать и установить
Re-download and install|Скачать и установить заново
Delete installed copy|Удалить установленную копию
Save favorite|В избранное
Add favorite|В избранное
Remove favorite|Убрать из избранного
Open on WT Live|Открыть в WT Live
Open WT Live post|Открыть публикацию WT Live
No skins installed. Choose one from WT Live or import an unpacked skin folder.|Камуфляжей пока нет. Выберите камуфляж из WT Live или импортируйте распакованную папку.
Skin removed|Камуфляж удалён
Importing skin|Импорт камуфляжа
Checking folder…|Проверка папки…
Skin installed|Камуфляж установлен
Connecting to WT Live|Подключение к WT Live
Downloading|Загрузка
Installing|Установка
Download cancelled|Загрузка отменена
No skin was installed.|Камуфляж не установлен.
Download or install failed|Ошибка загрузки или установки
Running checks…|Проверка подключения…
Catalog refreshed|Каталог обновлён
Game folder required|Нужна папка игры
Choose the War Thunder installation first.|Сначала укажите папку War Thunder.
Choose the unpacked skin folder|Выберите папку распакованного камуфляжа
Choose the War Thunder installation|Выберите папку War Thunder
Unpack the ZIP first, then import the folder.|Распакуйте ZIP-архив и импортируйте папку.
This permanently deletes your only installed skin.|Единственный установленный камуфляж будет удалён навсегда.`
    .split('\n').map(line => line.split('|') as [string, string])
);
const dynamic: [RegExp, string][] = [
  [/^Loaded (.+) skins from WT Live$/, 'Загружено камуфляжей с WT Live: $1'],
  [/^(\d+) selected$/, 'Выбрано: $1'],
  [/^(\d+) shown · (.+)$/, 'Показано: $1 · $2'],
  [/^([\d.,\s]+) skins?$/, 'Камуфляжей: $1'],
  [/^([\d.,\s]+) vehicles?$/, 'Машин: $1'],
  [/^(\d+) more$/, 'Ещё $1'],
  [/^(\d+) skins removed$/, 'Удалено камуфляжей: $1'],
  [/^This permanently deletes all (\d+) installed skins\.$/, 'Все установленные камуфляжи ($1) будут удалены навсегда.'],
];

export function tr(value: string) {
  if (language === 'en') return value;
  const exact = translations.get(value);
  if (exact) return exact;
  for (const [pattern, translation] of dynamic) {
    if (pattern.test(value)) return value.replace(pattern, translation);
  }
  return value;
}

export function localizeMarkup() {
  document.documentElement.lang = language;
  if (language === 'en') return;
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    const node = walker.currentNode;
    const value = node.textContent ?? '';
    if (value.trim()) node.textContent = value.replace(value.trim(), tr(value.trim()));
  }
  for (const element of document.querySelectorAll('[title],[aria-label],[placeholder]')) {
    for (const attribute of ['title','aria-label','placeholder']) {
      const value = element.getAttribute(attribute);
      if (value) element.setAttribute(attribute, tr(value));
    }
  }
}
